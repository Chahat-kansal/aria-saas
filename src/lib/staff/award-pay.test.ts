import { describe, it, expect } from 'vitest'
import { awardCandidatesFor, priceShiftPay, VERIFIED_AWARDS, UNKNOWN_CELL_FLOOR_MULTIPLIER, type PayEmployment, type VerifiedAwardKind } from './award-pay'
import { isAuPublicHoliday } from '@/lib/au-public-holidays'

// FIX-MONEY-1 P8 — "code never pays below the verified award rate".
//
// THE PROPERTY: for any shift, rate, employment type and award, the engine's pay is at least, hour by
// hour, the table's own minimum for that employment type: min_hourly × the % for that day/time
// (+ any flat $/h). Where the employment type is unknown it must clear BOTH columns. The oracle below
// reads the table directly and works the day/band out itself — it shares no code with the engine.
//
// MUTATION CHECKS (each turns this file red): pay `relative` instead of max(relative, floor) in
// priceOne; drop the `employment_type_unknown` second column; make an unknown cell pay 1.0× instead
// of UNKNOWN_CELL_FLOOR_MULTIPLIER.

const AWARDS: VerifiedAwardKind[] = ['retail', 'hospitality', 'restaurant', 'fast_food']

function oracleFloorCents(award: VerifiedAwardKind, col: PayEmployment, startWall: string, endWall: string): number {
  const a = VERIFIED_AWARDS[award][col]
  const min = VERIFIED_AWARDS[award].min_hourly * 100
  let t = Date.parse(startWall + ':00Z')
  const end = Date.parse(endWall + ':00Z')
  let total = 0
  while (t < end) {
    const next = Math.min(end, t - (t % 3600000) + 3600000)
    const iso = new Date(t).toISOString()
    const date = iso.slice(0, 10), hour = Number(iso.slice(11, 13))
    const dow = new Date(date + 'T12:00:00Z').getUTCDay()
    const ph = isAuPublicHoliday(date, 'VIC') !== false // unknown counts as a public holiday (the higher)
    let pct: number | null, flat = 0
    if (ph) pct = a.public_holiday
    else if (dow === 0) pct = a.sunday
    else if (dow === 6) pct = a.saturday
    else {
      const band = a.weekday_bands.find(b => hour >= b.from && hour < b.to)
      pct = band ? band.pct : a.ordinary; flat = band ? band.flat_cents : 0
    }
    const perHour = pct == null ? min * a.ordinary * 2.0 : min * pct + flat // literal 2.0: the old payroll floor
    total += perHour * ((next - t) / 3600000)
    t = next
  }
  return total
}

// Deterministic pseudo-random cases: every award × employment type × a spread of days, hours, rates.
function* cases() {
  let seed = 7
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648 }
  const days = ['2027-01-04', '2027-01-06', '2027-01-09', '2027-01-10', '2027-03-26', '2027-06-14', '2027-12-25', '2029-01-01']
  for (const award of AWARDS) for (const emp of ['full_time', 'casual', null] as const) for (let i = 0; i < 40; i++) {
    const day = days[Math.floor(rnd() * days.length)]
    const startH = Math.floor(rnd() * 20)
    // FIX-MONEY-1 P10 — up to 12h: past 8h the engine pays overtime, which must never fall below the
    // hour's own penalty floor either (the oracle checks the penalty floor for every hour).
    const len = 2 + Math.floor(rnd() * 11)
    const end = new Date(Date.parse(day + 'T' + String(startH).padStart(2, '0') + ':00:00Z') + len * 3600000).toISOString().slice(0, 16)
    const rate = [1500, 2200, 2781, 3000, 4200][Math.floor(rnd() * 5)]
    yield { award, emp, start: day + 'T' + String(startH).padStart(2, '0') + ':00', end, rate }
  }
}

describe('award-pay — never below the verified award', () => {
  it('every computed shift >= the table rate for its employment type (both columns when unknown)', () => {
    const under: string[] = []
    let n = 0
    for (const c of cases()) {
      const pay = priceShiftPay({ start: c.start, end: c.end, rateCents: c.rate, employmentType: c.emp, awards: [c.award], state: 'VIC' })
      // Literal columns — NOT employmentColumns(), or a mutation there would be compared with itself.
      const cols: PayEmployment[] = c.emp === 'full_time' ? ['ft_pt'] : c.emp === 'casual' ? ['casual'] : ['ft_pt', 'casual']
      for (const col of cols) {
        const floor = oracleFloorCents(c.award, col, c.start, c.end)
        if (pay.cents + 1 < floor) under.push(`${c.award}/${c.emp}/${col} ${c.start}–${c.end} @${c.rate}: paid ${pay.cents} < ${Math.round(floor)}`)
      }
      n++
    }
    expect(n).toBe(4 * 3 * 40)
    expect(under).toEqual([])
  })

  it('a stored rate above the award is honoured (the floor never lowers anyone)', () => {
    const p = priceShiftPay({ start: '2027-01-05T09:00', end: '2027-01-05T17:00', rateCents: 4000, employmentType: 'full_time', awards: ['retail'], state: 'VIC' })
    expect(p.cents).toBe(8 * 4000)
    expect(p.flags).not.toContain('award_floor_applied')
  })

  it('an unreadable cell is flagged and never below 2.0× (hospitality casual overtime is unknown)', () => {
    const p = priceShiftPay({ start: '2027-01-05T08:00', end: '2027-01-05T18:00', rateCents: 3500, employmentType: 'casual', awards: ['hospitality'], state: 'VIC' })
    expect(p.flags).toContain('cell_unknown')
    expect(p.cents).toBeGreaterThanOrEqual(8 * 3500 + 2 * 3500 * 2.0) // literal: never below the old 2.0×
    expect(UNKNOWN_CELL_FLOOR_MULTIPLIER).toBeGreaterThanOrEqual(2.0)
  })

  it('award not confirmed → the highest candidate, flagged (café = restaurant or hospitality)', () => {
    expect(awardCandidatesFor('cafe')).toEqual(['restaurant', 'hospitality'])
    expect(awardCandidatesFor('liquor')).toEqual(['retail'])
    expect(awardCandidatesFor(null)).toHaveLength(4)
    const one = (k: VerifiedAwardKind) => priceShiftPay({ start: '2027-01-06T19:00', end: '2027-01-06T23:00', rateCents: 3000, employmentType: 'full_time', awards: [k], state: 'VIC' }).cents
    const both = priceShiftPay({ start: '2027-01-06T19:00', end: '2027-01-06T23:00', rateCents: 3000, employmentType: 'full_time', awards: awardCandidatesFor('cafe'), state: 'VIC' })
    expect(both.cents).toBe(Math.max(one('restaurant'), one('hospitality')))
    expect(both.flags).toContain('award_not_confirmed')
  })

  it('every award carries its source URL, as-at date and read date', () => {
    for (const k of AWARDS) {
      const a = VERIFIED_AWARDS[k]
      expect(a.source_url).toMatch(/^https:\/\/library\.fairwork\.gov\.au\/award\/\?krn=MA0000\d\d|^https:\/\/library\.fairwork\.gov\.au\/award\/\?krn=MA000\d{3}/)
      expect(a.current_to).toMatch(/^2026-/)
      expect(a.read_on).toBe('2026-12-20')
      expect(a.min_hourly).toBeGreaterThan(25)
    }
  })
})
