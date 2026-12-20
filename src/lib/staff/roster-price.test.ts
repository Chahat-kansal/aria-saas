import { describe, it, expect } from 'vitest'
import { priceRoster as priceRosterAny, priceShift as priceShiftAny, forecastMape, MIN_HISTORY_DAYS, type DraftShift, type ForecastHourRow } from './roster-price'
import type { AwardContext } from './roster'

// FIX-MONEY-1 P8 — these MB1 tests are about the card's arithmetic, not about which award applies.
// Pricing is now the verified-award engine, which pays the HIGHER candidate when the award or the
// employment type is unknown; so the fixture pins them: a VIC retail business, every staff member
// full-time. Fixture rates stay at or above the retail Level 1 minimum ($27.81) except where a test
// is about the award floor.
const RETAIL: AwardContext = { award: 'retail', state: 'VIC', awards: ['retail'] }
const ALL_FT = new Proxy({} as Record<string, string | null>, { get: () => 'full_time' })
const priceRoster = (d: DraftShift[], f: ForecastHourRow[], r: Record<string, number | null>, h: Parameters<typeof priceRosterAny>[3] = []) =>
  priceRosterAny(d, f, r, h, RETAIL, ALL_FT)
const priceShift = (s: DraftShift, rate: number | null) => priceShiftAny(s, rate, RETAIL, 'full_time')

// MB1 P1 — fixture week of Mon 4 Jan 2027 (no public holidays in roster.ts's list that week).
// Naive local timestamps, as the roster grid writes them, so day-of-week is the same in any TZ.
const shift = (id: string, staff: string, date: string, start: string, end: string, brk = 0): DraftShift => ({
  id, staff_member_id: staff, staff_name: staff.toUpperCase(),
  start_time: date + 'T' + start + ':00', end_time: date + 'T' + end + ':00', break_minutes: brk,
})

const hours = (date: string, revenuePerHour: number, idealPerHour: number, from = 7, to = 17): ForecastHourRow[] =>
  Array.from({ length: to - from }, (_, i) => ({
    forecast_date: date, hour_of_day: from + i,
    adjusted_predicted_revenue: revenuePerHour, optimal_labour_cost: idealPerHour,
  }))

describe('MB1 P1 priceRoster', () => {
  const draft: DraftShift[] = [
    shift('a', 'ann', '2027-01-07', '06:00', '16:00'),        // Thu, 10h → 2h overtime
    shift('b', 'ben', '2027-01-07', '09:00', '15:00', 30),    // Thu, 5.5h
    // FIX-MONEY-1 P2 — was "6h at 2.00x": roster.ts carried its own Sunday 2.00 (copied from
    // payroll.ts) while award-rates.ts said 1.50 (retail). Both now read award-rates.ts; with no
    // award context passed the default is retail, so Sunday is 1.50 and the totals below moved.
    shift('c', 'cat', '2027-01-10', '08:00', '14:00'),        // Sun, 6h at 1.50x (retail award table)
  ]
  const rates = { a: 3000, b: 2800, c: 2800 } // FIX-MONEY-1 P8: b was 2500, below the $27.81 retail minimum

  it('charges the overtime shift at the canonical overtime multiplier', () => {
    const p = priceRoster(draft, [], rates)
    const a = p.shifts.find(s => s.id === 'a')!
    expect(a.hours).toBe(10)
    expect(a.overtime_hours).toBe(2)
    // 8h × $30 + 2h × $30 × 1.5 = $330
    expect(a.cost_cents).toBe(33000)
    expect(p.totals.overtime_hours).toBe(2)
  })

  it('prices Sunday with the Sunday multiplier and no overtime', () => {
    const c = priceRoster(draft, [], rates).shifts.find(s => s.id === 'c')!
    expect(c.day_type).toBe('sunday')
    expect(c.cost_cents).toBe(6 * 2800 * 1.5)
    expect(c.overtime_hours).toBe(0)
  })

  it('totals, costliest 3 and labour % against the forecast', () => {
    const forecast = [...hours('2027-01-07', 150, 30), ...hours('2027-01-10', 100, 20)]
    const p = priceRoster(draft, forecast, rates)
    expect(p.totals.cost_cents).toBe(33000 + 15400 + 25200)
    expect(p.costliest.map(s => s.id)).toEqual(['a', 'c', 'b'])
    const thu = p.days.find(d => d.date === '2027-01-07')!
    expect(thu.forecast_sales).toBe(1500)
    expect(thu.labour_pct).toBe(+((484 / 1500) * 100).toFixed(1))
    expect(thu.ideal_cost_cents).toBe(30000)
    expect(p.totals.ideal_cost_cents).toBe(30000 + 20000)
    expect(p.totals.delta_vs_ideal_cents).toBe(73600 - 50000)
  })

  it('unknown rate is unknown — never $0 — and poisons the totals it is part of', () => {
    const p = priceRoster(draft, [], { a: 3000, b: null, c: 0 })
    const b = p.shifts.find(s => s.id === 'b')!
    expect(b.cost_cents).toBeNull()
    expect(b.base_rate_cents).toBeNull()
    expect(p.shifts.find(s => s.id === 'c')!.cost_cents).toBeNull() // 0 from the resolver = not on file
    expect(p.totals.cost_cents).toBeNull()
    expect(p.totals.known_cost_cents).toBe(33000)
    expect(p.totals.unknown_rate_shifts).toBe(2)
    expect(p.days.find(d => d.date === '2027-01-07')!.cost_cents).toBeNull()
    expect(p.costliest.map(s => s.id)).toEqual(['a'])
  })

  it('no forecast → labour % unknown, never 0 %', () => {
    const p = priceRoster(draft, [], rates)
    expect(p.totals.forecast_sales).toBeNull()
    expect(p.totals.labour_pct).toBeNull()
    expect(p.totals.delta_vs_ideal_cents).toBeNull()
    expect(p.days.every(d => d.labour_pct === null)).toBe(true)
  })

  it('a partial-week forecast does not produce a week labour %', () => {
    const p = priceRoster(draft, hours('2027-01-07', 150, 30), rates)
    expect(p.days.find(d => d.date === '2027-01-07')!.labour_pct).not.toBeNull()
    expect(p.totals.labour_pct).toBeNull()
    expect(p.totals.forecast_days).toBe(1)
  })

  it('confidence band appears only with enough forecast history', () => {
    const hist = (n: number) => Array.from({ length: n }, (_, i) => ({
      forecast_date: '2026-12-' + String(i + 1).padStart(2, '0'), adjusted_predicted_revenue: 1000, actual_revenue: i % 2 ? 1100 : 900,
    }))
    expect(forecastMape(hist(MIN_HISTORY_DAYS - 1)).mape).toBeNull()
    const m = forecastMape(hist(MIN_HISTORY_DAYS))
    expect(m.mape).toBe(0.1)
    const forecast = [...hours('2027-01-07', 150, 30), ...hours('2027-01-10', 100, 20)]
    const p = priceRoster(draft, forecast, rates, hist(10))
    const lp = p.totals.labour_pct as number
    expect(p.totals.labour_pct_band).not.toBeNull()
    expect(p.totals.labour_pct_band!.low).toBeLessThan(lp)
    expect(p.totals.labour_pct_band!.high).toBeGreaterThan(lp)
    expect(priceRoster(draft, forecast, rates, hist(3)).totals.labour_pct_band).toBeNull()
  })

  it('priceShift on a weekday under 8h has no overtime', () => {
    const s = priceShift(shift('x', 'x', '2027-01-05', '09:00', '17:00'), 3000)
    expect(s.overtime_hours).toBe(0)
    expect(s.cost_cents).toBe(24000)
  })

  it('FIX-MONEY-1 P8 — a stored rate below the award minimum is raised to it, and flagged', () => {
    // Was: $20/h × 8h = $160. The retail Level 1 minimum is $27.81 — the roster never prices below it.
    const s = priceShift(shift('x', 'x', '2027-01-05', '09:00', '17:00'), 2000)
    expect(s.cost_cents).toBe(8 * 2781)
    expect(s.pay_flags).toContain('award_floor_applied')
  })
})

// FIX-MONEY-1 P2 → P8 — roster and payroll price with the VERIFIED award engine (award-pay.ts).
// P2's version of these tests asserted the unverified table (retail Sunday 1.50 / hospitality 1.75 on
// any employment type, and "unknown holiday = unknown cost"). P8 replaced that: per employment type,
// never below the award, the higher candidate when unknown.
describe('FIX-MONEY-1 award context', () => {
  const sun = shift('s', 'sam', '2027-01-10', '08:00', '16:00')
  it('Sunday follows the verified table by employment type — full-time 150%, casual 175% of minimum', () => {
    const ft = priceShiftAny(sun, 3000, RETAIL, 'full_time')
    const cas = priceShiftAny(sun, 3500, RETAIL, 'casual')
    expect(ft.cost_cents).toBe(8 * 3000 * 1.5)
    // casual stored rate is the loaded ordinary rate: 3500 × 175/125 = 4900/h (above the 27.81 × 1.75 floor)
    expect(cas.cost_cents).toBe(8 * 4900)
    expect(ft.day_type).toBe('sunday')
  })
  it('employment type unknown → the higher column, flagged', () => {
    const p = priceShiftAny(sun, 2781, RETAIL, null)
    // ft: 27.81 × 1.5 = 41.715; casual read of the same stored rate: max(27.81 × 1.4, 27.81 × 1.75 floor) = 48.6675
    expect(p.cost_cents).toBe(Math.round(8 * 2781 * 1.75))
    expect(p.pay_flags).toContain('employment_type_unknown')
  })
  it("public holidays are the business's STATE's: 2027-06-14 is VIC King's Birthday, not QLD's", () => {
    const kb = shift('k', 'kim', '2027-06-14', '09:00', '13:00')
    expect(priceShiftAny(kb, 3000, RETAIL, 'full_time').day_type).toBe('public_holiday')
    expect(priceShiftAny(kb, 3000, { ...RETAIL, state: 'QLD' }, 'full_time').day_type).toBe('weekday')
    expect(priceShiftAny(kb, 3000, RETAIL, 'full_time').cost_cents).toBe(4 * 3000 * 2.25)
  })
  it('a date past the holiday table is priced at the public-holiday rate and flagged — never as an ordinary day', () => {
    const p = priceShiftAny(shift('n', 'nat', '2028-12-25', '09:00', '13:00'), 3000, { ...RETAIL, state: 'NSW' }, 'full_time')
    expect(p.holiday_unknown).toBe(true)
    expect(p.pay_flags).toContain('holiday_unknown')
    expect(p.cost_cents).toBe(4 * 3000 * 2.25)
  })
})
