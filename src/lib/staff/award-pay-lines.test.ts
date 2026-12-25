import { describe, it, expect } from 'vitest'
import { priceShiftPay, VERIFIED_AWARDS, UNKNOWN_CELL_FLOOR_MULTIPLIER, PAY_LINE_LABEL, type PayLine, type ShiftPayInput, type VerifiedAwardKind } from './award-pay'
import { AU_HOLIDAY_COVERAGE } from '@/lib/au-public-holidays'

/**
 * TEAM-7 (bar 24) — a shift's pay split by type: ordinary, evening, early morning, Saturday, Sunday, public holiday,
 * overtime, minimum-shift top-up, missed meal break.
 *
 * WHAT THIS FILE PROVES, AND WHAT IT DOES NOT.
 *   It proves ENGINE SELF-CONSISTENCY ONLY: the lines add up to the cent to the total the engine already returned, the
 *   hours on the lines add up to the paid hours, each line is its own hours times its own rate (within a cent), and each
 *   line's percentage is the one in the engine's own table (VERIFIED_AWARDS) for that day and employment type.
 *   It does NOT prove any dollar figure is what Fair Work's pay calculator gives. No expected dollar amount in this file
 *   was taken from Fair Work, and none is typed in by hand: every expected figure is read from the engine's table or from
 *   the engine's own total. Checking against Fair Work's calculator is a separate proof (the plan's "pay truth") and has
 *   not been done here.
 *
 * MUTATION CHECKS (each run, each went red; counts in the TEAM-7 money report):
 *   L1 hand the left-over cents to nobody (drop the two `left` loops)          → "the lines add up to the total, to the cent"
 *   L2 leave the overtime segment out of the lines                             → "…add up…", "hours add up", "overtime is its own line"
 *   L3 give overtime lines the time-of-day type instead of 'overtime'          → "overtime is its own line…"
 *   L4 call every weekday band 'ordinary'                                      → "evening and early morning…"
 *   L5 report a known percentage where the table has none (null → 2)           → "an award rate nobody could verify says unknown"
 *   L6 take the lines from the first candidate priced, not the one paid        → "…add up…", "the award and column on the lines…"
 *   L7 drop the missed-meal line                                               → "…add up…", "a missed meal break is its own line"
 *   L8 casual loading worked out on overtime lines too                         → "casual loading…"
 */
const AWARDS: VerifiedAwardKind[] = ['retail', 'hospitality', 'restaurant', 'fast_food']
const EMPLOYMENT = ['full_time', 'casual'] as const

// Week of Mon 7 Dec 2026 (no public holiday in Victoria that week); Fri 25 Dec 2026 is Christmas Day.
const SHAPES: Array<{ name: string; start: string; end: string; breakMinutes?: number }> = [
  { name: 'weekday day', start: '2026-12-08T09:00', end: '2026-12-08T17:00', breakMinutes: 30 },
  { name: 'weekday into the evening', start: '2026-12-08T15:00', end: '2026-12-08T23:30', breakMinutes: 30 },
  { name: 'weekday early morning', start: '2026-12-09T04:00', end: '2026-12-09T10:00' },
  { name: 'Saturday', start: '2026-12-12T08:00', end: '2026-12-12T16:00', breakMinutes: 30 },
  { name: 'Sunday', start: '2026-12-13T10:00', end: '2026-12-13T18:00', breakMinutes: 30 },
  { name: 'public holiday', start: '2026-12-25T09:00', end: '2026-12-25T15:00' },
  { name: 'weekday with overtime', start: '2026-12-10T07:00', end: '2026-12-10T20:00', breakMinutes: 30 },
  { name: 'Saturday with long overtime', start: '2026-12-12T06:00', end: '2026-12-12T19:30' },
  { name: 'Friday night into Saturday', start: '2026-12-11T20:00', end: '2026-12-12T04:00' },
  { name: 'Sunday with overtime', start: '2026-12-13T08:00', end: '2026-12-13T19:00' },
  { name: 'odd minutes', start: '2026-12-08T09:07', end: '2026-12-08T16:43', breakMinutes: 20 },
]
const RATES: Record<string, number> = { full_time: 3210, casual: 3987 }   // made-up rates on file, above every award minimum used here

interface Case { name: string; input: ShiftPayInput }
const base = (award: VerifiedAwardKind, emp: string, s: { start: string; end: string; breakMinutes?: number }, over: Partial<ShiftPayInput> = {}): ShiftPayInput =>
  ({ start: s.start, end: s.end, breakMinutes: s.breakMinutes, rateCents: RATES[emp] ?? 3000, employmentType: emp, awards: [award], state: 'VIC', ...over })

const CASES: Case[] = [
  ...AWARDS.flatMap(a => EMPLOYMENT.flatMap(e => SHAPES.map(s => ({ name: `${a} · ${e} · ${s.name}`, input: base(a, e, s) })))),
  // The awkward ones.
  ...AWARDS.map(a => ({ name: `${a} · rate on file under the award`, input: base(a, 'casual', SHAPES[4], { rateCents: 2000 }) })),
  ...AWARDS.map(a => ({ name: `${a} · no rate on file`, input: base(a, 'full_time', SHAPES[1], { rateCents: null }) })),
  ...AWARDS.map(a => ({ name: `${a} · employment type not recorded`, input: base(a, 'unknown', SHAPES[3]) })),
  { name: 'award not confirmed (cafe: restaurant or hospitality)', input: base('restaurant', 'casual', SHAPES[1], { awards: ['restaurant', 'hospitality'] }) },
  { name: 'no award named at all', input: base('retail', 'full_time', SHAPES[6], { awards: [] }) },
  { name: 'short shift paid up to 3 hours', input: base('retail', 'casual', { start: '2026-12-08T17:00', end: '2026-12-08T18:30' }, { minEngagementHours: 3 }) },
  { name: 'short Sunday shift paid up to 3 hours', input: base('hospitality', 'casual', { start: '2026-12-13T12:00', end: '2026-12-13T13:15' }, { minEngagementHours: 3 }) },
  { name: 'no meal break in 7 hours', input: base('retail', 'full_time', { start: '2026-12-08T09:00', end: '2026-12-08T16:00' }, { missedMeal: { pct: 0.5, afterHours: 5 } }) },
  { name: 'no meal break, overtime, casual', input: base('fast_food', 'casual', { start: '2026-12-10T08:00', end: '2026-12-10T19:00' }, { missedMeal: { pct: 0.5, afterHours: 5 } }) },
  { name: 'junior floor', input: base('retail', 'casual', SHAPES[3], { rateCents: 1800, floor: { retail: 13.91 }, juniorWords: 'Junior rate: 50% of Retail Employee Level 1 at age 16 (made-up clause for this test).' }) },
  { name: 'date past the holiday table', input: base('retail', 'full_time', { start: '2099-06-03T09:00', end: '2099-06-03T17:00' }) },
  { name: 'zoned times in Melbourne', input: base('restaurant', 'casual', { start: '2026-12-12T11:00:00Z', end: '2026-12-12T19:00:00Z' }, { timezone: 'Australia/Melbourne' }) },
  { name: 'paid hours given, shorter than the clock', input: base('hospitality', 'full_time', SHAPES[6], { paidHours: 11.25, breakMinutes: undefined }) },
  { name: 'nothing worked', input: base('retail', 'casual', { start: '2026-12-08T09:00', end: '2026-12-08T09:00' }) },
]
const worked = (ls: PayLine[]) => ls.filter(l => l.type !== 'missed_meal')
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0)

describe(`pay lines: engine self-consistency over ${CASES.length} shifts (not Fair Work truth)`, () => {
  it('there are at least 30 shifts, across every award the engine knows', () => {
    expect(CASES.length).toBeGreaterThanOrEqual(30)
    for (const a of AWARDS) expect(CASES.filter(c => c.input.awards.includes(a)).length).toBeGreaterThanOrEqual(11)
  })

  it.each(CASES)('$name: the lines add up to the total, to the cent', ({ input }) => {
    const pay = priceShiftPay(input)
    expect(sum(pay.lines.map(l => l.cents))).toBe(pay.cents)
    for (const l of pay.lines) expect(Number.isInteger(l.cents)).toBe(true)
  })

  it.each(CASES)('$name: the hours on the lines add up to the paid hours', ({ input }) => {
    const pay = priceShiftPay(input)
    expect(sum(worked(pay.lines).map(l => l.hours))).toBeCloseTo(pay.paid_hours + (pay.topup_hours ?? 0), 1)
    for (const l of pay.lines) expect(l.hours).toBeGreaterThan(0)
  })

  it.each(CASES)('$name: every line is its hours times its rate, within a cent, and says why', ({ input }) => {
    for (const l of priceShiftPay(input).lines) {
      expect(Math.abs(l.cents - l.hours * l.rate_cents)).toBeLessThan(1.01)
      expect(l.reason.length).toBeGreaterThan(20)
      expect(l.reason).not.toMatch(/undefined|null|NaN/)
      expect(PAY_LINE_LABEL[l.type]).toBeTruthy()
    }
  })

  it.each(CASES.filter(c => c.input.awards.length === 1 && ['full_time', 'casual'].includes(String(c.input.employmentType))))('$name: each percentage is the one in the engine\u2019s own table', ({ input }) => {
    const col = VERIFIED_AWARDS[input.awards[0]][input.employmentType === 'casual' ? 'casual' : 'ft_pt']
    for (const l of priceShiftPay(input).lines) {
      if (l.type === 'missed_meal' || l.type === 'minimum_shift' || l.type === 'overtime') continue
      const want = l.type === 'ordinary' ? col.ordinary : l.type === 'saturday' ? col.saturday : l.type === 'sunday' ? col.sunday : l.type === 'public_holiday' ? col.public_holiday
        : col.weekday_bands.find(b => (l.type === 'evening' ? b.from >= 12 : b.from < 12))!.pct
      expect(l.multiplier).toBe(want)
    }
  })
})

describe('overtime tiers are cut where the award says (job 5)', () => {
  // 05:30 to 18:00 on a weekday, no break: 12.5 hours, so 4.5 of overtime, starting and changing rate part-way through a clock hour.
  const LONG = { start: '2026-12-10T05:30', end: '2026-12-10T18:00' }
  const READ: VerifiedAwardKind[] = ['retail', 'hospitality', 'restaurant']

  it('the clause is on record for the three awards that could be read, with where and when; fast food has none', () => {
    for (const a of READ) {
      const c = VERIFIED_AWARDS[a].overtime_clause!
      expect(c.url).toMatch(/^https:\/\/awards\.fairwork\.gov\.au\/MA0000?\d+\.html$/)
      expect(c.read_on).toBe('2026-12-25')
      expect(c.wording.join(' ')).toMatch(new RegExp(`first ${VERIFIED_AWARDS[a].ft_pt.overtime.first_hours} hours`))
    }
    expect(VERIFIED_AWARDS.fast_food.overtime_clause).toBeUndefined()
  })

  it.each(READ)('%s: the first rate runs for exactly the hours in the table, however the clock hours fall', award => {
    const o = VERIFIED_AWARDS[award].ft_pt.overtime
    for (const shift of [LONG, { start: '2026-12-10T07:00', end: '2026-12-10T20:00', breakMinutes: 30 }, { start: '2026-12-10T06:10', end: '2026-12-10T18:40' }]) {
      const ot = priceShiftPay(base(award, 'full_time', shift)).lines.filter(l => l.type === 'overtime')
      const first = ot.filter(l => l.multiplier === o.weekday_first), after = ot.filter(l => l.multiplier === o.weekday_after)
      expect(sum(first.map(l => l.hours))).toBeCloseTo(o.first_hours, 3)
      expect(sum(after.map(l => l.hours))).toBeCloseTo(4.5 - o.first_hours, 3)
      expect(ot.every(l => l.overtime_tier === 'verified')).toBe(true)
      expect(ot.some(l => /UNVERIFIED/.test(l.reason))).toBe(false)
    }
  })

  it('the total is the table worked by hand: 8 ordinary, the first tier, the rest (engine self-consistency, not Fair Work truth)', () => {
    // Retail, full time, $32.10 on file, no evening hours: every percentage below is read from the engine's table.
    const o = VERIFIED_AWARDS.retail.ft_pt.overtime, pay = priceShiftPay(base('retail', 'full_time', LONG))
    expect(pay.cents).toBe(Math.round(RATES.full_time * (8 + o.first_hours * o.weekday_first! + (4.5 - o.first_hours) * o.weekday_after!)))
    // Before the fix the first tier ran from 13:30 to 17:00 (3.5 hours): the rate was chosen once per clock hour.
    const before = Math.round(RATES.full_time * (8 + 3.5 * o.weekday_first! + 1.0 * o.weekday_after!))
    expect(pay.cents).toBeGreaterThan(before)
  })

  it('Saturday tiers are cut the same way (restaurant: 175% then 200%)', () => {
    const o = VERIFIED_AWARDS.restaurant.ft_pt.overtime
    const ot = priceShiftPay(base('restaurant', 'full_time', { start: '2026-12-12T06:30', end: '2026-12-12T19:00' })).lines.filter(l => l.type === 'overtime')
    expect(ot.map(l => [l.multiplier, +l.hours.toFixed(3)])).toEqual([[o.saturday_first, o.first_hours], [o.saturday_after, 4.5 - o.first_hours]])
  })

  it('a day with one overtime rate has no tier to verify', () => {
    const ot = priceShiftPay(base('retail', 'full_time', SHAPES[9])).lines.filter(l => l.type === 'overtime')
    expect(ot.length).toBeGreaterThan(0)
    expect(ot.every(l => l.overtime_tier === undefined)).toBe(true)
  })

  it('fast food: the clause could not be read, so the working is left as it was and every tiered overtime line says unverified', () => {
    const o = VERIFIED_AWARDS.fast_food.ft_pt.overtime, pay = priceShiftPay(base('fast_food', 'full_time', { start: '2026-12-10T06:30', end: '2026-12-10T19:00' }))   // clear of its early-morning hours
    const ot = pay.lines.filter(l => l.type === 'overtime')
    expect(ot.length).toBeGreaterThan(0)
    for (const l of ot) {
      expect(l.overtime_tier).toBe('unverified')
      expect(l.reason).toContain('UNVERIFIED: Aria could not read this award\u2019s overtime clause, so where the first 2 hours of overtime end has not been checked against it. Check this line.'.replace('\u2019', "'"))
    }
    // Left as it was: the tier is still chosen once per clock hour (14:30 to 17:00 at the first rate = 2.5 hours, not 2).
    expect(sum(ot.filter(l => l.multiplier === o.weekday_first).map(l => l.hours))).toBeCloseTo(2.5, 3)
    expect(pay.cents).toBe(Math.round(RATES.full_time * (8 + 2.5 * o.weekday_first! + 2.0 * o.weekday_after!)))
  })
})

describe('pay lines: the types', () => {
  const one = (award: VerifiedAwardKind, emp: string, i: number, over: Partial<ShiftPayInput> = {}) => priceShiftPay(base(award, emp, SHAPES[i], over))
  const types = (ls: PayLine[]) => ls.map(l => l.type)

  it('a plain weekday is one ordinary line; Saturday, Sunday and a public holiday are named', () => {
    expect(types(one('retail', 'full_time', 0).lines)).toEqual(['ordinary'])
    expect(types(one('retail', 'full_time', 3).lines)).toEqual(['saturday'])
    expect(types(one('retail', 'casual', 4).lines)).toEqual(['sunday'])
    expect(types(one('hospitality', 'casual', 5).lines)).toEqual(['public_holiday'])
    expect(one('retail', 'full_time', 0).lines[0]).toMatchObject({ hours: 7.5, rate_cents: 3210, multiplier: 1, flat_cents: 0, employment: 'ft_pt', award: 'retail', casual_loading_cents: null, junior: false, raised_to_award_minimum: false })
  })

  it('evening and early morning hours are split off the ordinary ones, with the hours of the band in words', () => {
    const eve = one('retail', 'full_time', 1).lines
    expect(types(eve)).toEqual(['ordinary', 'evening'])
    expect(eve[1].reason).toMatch(/^Weekday evening hours \(6 pm to midnight\): 125% of the minimum rate \(General Retail Industry Award 2020\)\.$/)
    expect(types(one('hospitality', 'full_time', 2).lines)).toEqual(['early_morning', 'ordinary'])
    // Hospitality's evening extra is dollars an hour, not a percentage: the line says both.
    const hosp = one('hospitality', 'casual', 1).lines.find(l => l.type === 'evening')!
    expect(hosp).toMatchObject({ multiplier: VERIFIED_AWARDS.hospitality.casual.weekday_bands[0].pct, flat_cents: VERIFIED_AWARDS.hospitality.casual.weekday_bands[0].flat_cents })
    expect(hosp.reason).toMatch(/plus \$2\.95 an hour, which includes the 25% casual loading/)
  })

  it('overtime is its own line, never mixed into the day\u2019s line, and says which tier', () => {
    const ls = one('retail', 'full_time', 6).lines   // 12.5 paid hours on a weekday
    expect(sum(ls.filter(l => l.type !== 'overtime').map(l => l.hours))).toBeCloseTo(8, 1)
    const ot = ls.filter(l => l.type === 'overtime')
    expect(sum(ot.map(l => l.hours))).toBeCloseTo(4.5, 1)
    expect(ot.map(l => l.multiplier)).toEqual([VERIFIED_AWARDS.retail.ft_pt.overtime.weekday_first, VERIFIED_AWARDS.retail.ft_pt.overtime.weekday_after])
    expect(ot[0].reason).toMatch(/^Overtime on a weekday \(past 8 hours in the shift\), at the rate for the first 3 hours of overtime: 150% of the minimum rate/)
    expect(ot[1].reason).toMatch(/at the rate after the first 3 hours of overtime: 200%/)
    expect(one('retail', 'full_time', 9).lines.find(l => l.type === 'overtime')!.reason).toMatch(/^Overtime on a Sunday/)
  })

  it('an award rate nobody could verify says unknown; it is never given a percentage', () => {
    // Hospitality casual overtime is null in the table.
    const ot = one('hospitality', 'casual', 6).lines.filter(l => l.type === 'overtime')
    expect(ot.length).toBeGreaterThan(0)
    for (const l of ot) {
      expect(l.multiplier).toBeNull()
      expect(l.casual_loading_cents).toBeNull()
      expect(l.reason).toMatch(/UNKNOWN \(Aria could not verify it\), so it is paid at no less than 2 times the ordinary rate\. Check it/)
      expect(l.rate_cents).toBeGreaterThanOrEqual(RATES.casual * UNKNOWN_CELL_FLOOR_MULTIPLIER)
    }
  })

  it('casual loading: said on every casual line, in dollars where the table allows, unknown on overtime', () => {
    const sun = one('retail', 'casual', 4).lines[0]
    // 25 parts in every 175 of a casual Sunday line are the loading: read from the table, not typed in.
    expect(sun.casual_loading_cents).toBe(Math.round(sun.cents * (VERIFIED_AWARDS.retail.casual.ordinary - 1) / VERIFIED_AWARDS.retail.casual.sunday!))
    expect(sun.reason).toMatch(/175% of the minimum rate, which includes the 25% casual loading/)
    expect(one('retail', 'full_time', 4).lines[0].casual_loading_cents).toBeNull()
    const ot = one('retail', 'casual', 6).lines.filter(l => l.type === 'overtime')
    expect(ot.map(l => l.casual_loading_cents)).toEqual(ot.map(() => null))
    expect(ot[0].reason).toMatch(/how much of it is casual loading is unknown/)
    // A flat evening amount carries no loading: the loading is worked out on the percentage part only.
    const eve = one('hospitality', 'casual', 1).lines.find(l => l.type === 'evening')!
    expect(eve.casual_loading_cents).toBe(Math.round(eve.cents * ((eve.rate_cents - eve.flat_cents) / eve.rate_cents) * (0.25 / eve.multiplier!)))
    expect(eve.casual_loading_cents!).toBeLessThan(eve.cents * 0.25 / 1.25)
  })

  it('a junior rate is said only when the caller says there is one', () => {
    const words = 'Junior rate: 50% of Retail Employee Level 1 at age 16 (made-up clause for this test).'
    const jr = one('retail', 'casual', 3, { rateCents: 1500, floor: { retail: 13.91 }, juniorWords: words }).lines[0]
    expect(jr).toMatchObject({ junior: true, raised_to_award_minimum: true })
    expect(jr.reason).toContain('The award minimum used for this person is a junior rate. ' + words)
    expect(one('retail', 'casual', 3, { rateCents: 1800, floor: { retail: 13.91 } }).lines[0]).toMatchObject({ junior: false })
  })

  it('what the engine could not be sure of is said on the line', () => {
    expect(one('retail', 'casual', 4, { rateCents: 2000 }).lines[0]).toMatchObject({ raised_to_award_minimum: true, reason: expect.stringContaining('The rate on file was below the award minimum for this time, so the award minimum is paid.') })
    expect(one('retail', 'full_time', 0, { rateCents: null }).lines[0]).toMatchObject({ raised_to_award_minimum: false, reason: expect.stringContaining('No pay rate is on file, so the award minimum is paid.') })
    expect(one('retail', 'unknown', 3).lines[0].reason).toMatch(/Employment type is not recorded, so the higher of the full-time\/part-time and casual rates is paid \(casual\)\. Check it\./)
    expect(one('restaurant', 'casual', 0, { awards: ['restaurant', 'hospitality'] }).lines[0].reason).toMatch(/the highest of the awards that may cover this business: check which one applies/)
    const far = priceShiftPay(base('retail', 'full_time', { start: '2099-06-03T09:00', end: '2099-06-03T17:00' }))
    expect('2099-06-03' > AU_HOLIDAY_COVERAGE.VIC.to).toBe(true)
    expect(far.lines[0]).toMatchObject({ type: 'public_holiday', reason: expect.stringContaining('Aria does not know whether 2099-06-03 is a public holiday, so the public holiday rate is paid. Check it.') })
  })

  it('the award and column on the lines are the ones that were paid', () => {
    // Unknown employment: the casual column is the higher one, and the lines must come from it, not from the first one priced.
    const pay = one('retail', 'unknown', 0)
    expect(pay.lines.every(l => l.employment === 'casual')).toBe(true)
    expect(pay.lines[0].multiplier).toBe(VERIFIED_AWARDS.retail.casual.ordinary)
    // Two awards: the lines add up to the paid total, so they are the winner's.
    const two = priceShiftPay(base('retail', 'full_time', SHAPES[1], { awards: ['retail', 'hospitality'] }))
    const alone = { retail: priceShiftPay(base('retail', 'full_time', SHAPES[1])).cents, hospitality: priceShiftPay(base('hospitality', 'full_time', SHAPES[1])).cents }
    expect(two.cents).toBe(Math.max(alone.retail, alone.hospitality))
    expect(two.lines[0].award).toBe(alone.retail >= alone.hospitality ? 'retail' : 'hospitality')
  })

  it('a short shift: the time not worked is its own line', () => {
    const pay = priceShiftPay(base('retail', 'casual', { start: '2026-12-08T17:00', end: '2026-12-08T18:30' }, { minEngagementHours: 3 }))
    expect(types(pay.lines)).toEqual(['ordinary', 'evening', 'minimum_shift'])
    expect(pay.lines[2]).toMatchObject({ hours: 1.5, reason: expect.stringMatching(/^Not worked: paid to reach the award's shortest shift of 3 hours, at the rate of the last hour worked/) })
  })

  it('a missed meal break is its own line', () => {
    const pay = priceShiftPay(base('retail', 'full_time', { start: '2026-12-08T09:00', end: '2026-12-08T16:00' }, { missedMeal: { pct: 0.5, afterHours: 5 } }))
    const meal = pay.lines.find(l => l.type === 'missed_meal')!
    expect(meal).toMatchObject({ hours: 2, cents: pay.missed_meal_cents, multiplier: 0.5 })
    expect(meal.reason).toMatch(/^No meal break was recorded: the award adds 50% of the ordinary hourly rate for each hour worked past 5 hours/)
  })

  it('nothing worked: no lines, and every field that was there before is still there', () => {
    const pay = priceShiftPay(base('retail', 'casual', { start: '2026-12-08T09:00', end: '2026-12-08T09:00' }))
    expect(pay).toMatchObject({ cents: 0, base_cents: 0, paid_hours: 0, lines: [] })
    expect(Object.keys(priceShiftPay(base('retail', 'full_time', SHAPES[0]))).sort()).toEqual(['base_cents', 'cents', 'flags', 'lines', 'paid_hours', 'start_day', 'unknown_dates'])
  })
})
