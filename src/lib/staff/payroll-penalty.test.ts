import { describe, it, expect } from 'vitest'
import { applyPenaltyRates, type PayrollLineItem } from './payroll'
import type { AwardContext } from './roster'

// FIX-MONEY-1 P2 → P8/P10 — payroll used to multiply total_pay_cents by its own hard-coded loadings
// (Sunday 2.0 …). P2 pointed it at the unverified award-rates.ts table; P8 replaced that with the
// VERIFIED engine (award-pay.ts): each worked hour priced once, by employment type, never below the
// award, the higher candidate when anything is unknown. The venue's timezone decides the day.
// (P2's assertions — "Sunday = award-rates.ts sunday multiplier" — asserted the unverified table; they
// were rewritten here, not deleted.)

const RETAIL: AwardContext = { award: 'retail', state: 'VIC', awards: ['retail'] }
const line = (over: Partial<PayrollLineItem> = {}): PayrollLineItem => ({
  staff_member_id: 'sam', staff_name: 'Sam', position: 'Barista', employment_type: 'full_time', pay_frequency: 'weekly',
  hours_worked: 8, hourly_rate_cents: 3000, gross_pay_cents: 24000, tax_withheld_cents: 0, superannuation_rate: 11.5,
  super_cents: 2760, net_pay_cents: 24000, allowances_cents: 0, timesheet_ids: ['t1'], ytd_gross_cents: 24000,
  bank_bsb: null, bank_account: null, bank_account_name: null, tax_free_threshold: true, ...over,
})
const ts = (clock_in: string, clock_out: string, hours: number, pay = hours * 3000, rate = 3000) =>
  ({ clock_in, clock_out, staff_member_id: 'sam', total_pay_cents: pay, pay_rate_cents: rate, hours_worked: hours })
const MEL = { ctx: RETAIL, timezone: 'Australia/Melbourne' }

describe('payroll pays from the verified award engine', () => {
  it('a Melbourne Sunday-morning shift (Saturday in UTC) is paid as Sunday — full-time 150%', () => {
    // 2027-01-10 09:00–17:00 AEDT = 2027-01-09T22:00Z → 2027-01-10T06:00Z
    const [l] = applyPenaltyRates([line()], [ts('2027-01-09T22:00:00Z', '2027-01-10T06:00:00Z', 8)], MEL)
    expect(l.gross_pay_cents).toBe(8 * 3000 * 1.5)
    expect(l.penalty_extra_cents).toBe(8 * 3000 * 0.5)
  })

  it('a casual on Sunday: 175/125 of their loaded rate, never below 175% of the minimum', () => {
    const [l] = applyPenaltyRates([line({ employment_type: 'casual', hourly_rate_cents: 3500, gross_pay_cents: 28000 })],
      [ts('2027-01-09T22:00:00Z', '2027-01-10T06:00:00Z', 8, 28000, 3500)], MEL)
    expect(l.gross_pay_cents).toBe(8 * 3500 * 1.4)
  })

  it('employment type unknown → the higher column, flagged', () => {
    const [l] = applyPenaltyRates([line({ employment_type: 'unknown', hourly_rate_cents: 2781 })],
      [ts('2027-01-09T22:00:00Z', '2027-01-10T06:00:00Z', 8, 8 * 2781, 2781)], MEL)
    expect(l.gross_pay_cents).toBe(Math.round(8 * 2781 * 1.75))
    expect(l.pay_flags).toContain('employment_type_unknown')
  })

  it('Easter and King\'s Birthday are public holidays; Melbourne Cup is VIC only', () => {
    // Good Friday 2027-03-26 10:00–14:00 AEDT
    const [gf] = applyPenaltyRates([line({ gross_pay_cents: 12000 })], [ts('2027-03-25T23:00:00Z', '2027-03-26T03:00:00Z', 4)], MEL)
    expect(gf.gross_pay_cents).toBe(4 * 3000 * 2.25)
    const [cupNsw] = applyPenaltyRates([line({ gross_pay_cents: 12000 })], [ts('2027-11-01T23:00:00Z', '2027-11-02T03:00:00Z', 4)],
      { ctx: { ...RETAIL, state: 'NSW' }, timezone: 'Australia/Sydney' })
    expect(cupNsw.gross_pay_cents).toBe(4 * 3000) // an ordinary Tuesday in NSW
    const [cupVic] = applyPenaltyRates([line({ gross_pay_cents: 12000 })], [ts('2027-11-01T23:00:00Z', '2027-11-02T03:00:00Z', 4)], MEL)
    expect(cupVic.gross_pay_cents).toBe(4 * 3000 * 2.25)
  })

  it('retail weekday after 6pm is 125% for full-time (the old 1.15 underpaid it)', () => {
    // Wed 2027-01-06 18:00–22:00 AEDT
    const [l] = applyPenaltyRates([line({ gross_pay_cents: 12000 })], [ts('2027-01-06T07:00:00Z', '2027-01-06T11:00:00Z', 4)], MEL)
    expect(l.gross_pay_cents).toBe(4 * 3000 * 1.25)
  })

  it('a shift past the holiday table is flagged and paid at the public-holiday rate — never as ordinary', () => {
    const [l] = applyPenaltyRates([line({ gross_pay_cents: 12000 })], [ts('2028-12-24T23:00:00Z', '2028-12-25T03:00:00Z', 4)],
      { ctx: { ...RETAIL, state: 'NSW' }, timezone: 'Australia/Sydney' })
    expect(l.holiday_unknown_dates).toEqual(['2028-12-25'])
    expect(l.pay_flags).toContain('holiday_unknown')
    expect(l.gross_pay_cents).toBe(4 * 3000 * 2.25)
  })
})

describe('FIX-MONEY-1 P10 — no double-counting of overtime and weekend loading', () => {
  it('a 10h Sunday whose timesheet already carries an old OT bump is paid once, at the higher of penalty/OT per hour', () => {
    // 10h Sunday, $30/h. Old timesheet total_pay = 10h × $30 + 2h × $30 × 0.5 bump = $330. The old
    // payroll then paid 330 × 1.5 = $495 (bump × weekend loading, stacked). Award: 8h × 150% + 2h ×
    // Sunday OT 200% = 8 × 45 + 2 × 60 = $480 — each hour once.
    const [l] = applyPenaltyRates([line({ hours_worked: 10, gross_pay_cents: 33000 })],
      [ts('2027-01-09T21:00:00Z', '2027-01-10T07:00:00Z', 10, 33000)], MEL)
    expect(l.gross_pay_cents).toBe(8 * 4500 + 2 * 6000)
    expect(l.gross_pay_cents).toBeLessThan(Math.round(33000 * 1.5)) // not stacked
  })

  it('a 10h weekday with NO bump on the timesheet still gets its overtime (the old payroll paid none)', () => {
    // Tue 2027-01-05 08:00–18:00 AEDT: 8h × $30 + 2h × 150% (retail: first 3 OT hours) = $330
    const [l] = applyPenaltyRates([line({ hours_worked: 10, gross_pay_cents: 30000 })],
      [ts('2027-01-04T21:00:00Z', '2027-01-05T07:00:00Z', 10, 30000)], MEL)
    expect(l.gross_pay_cents).toBe(8 * 3000 + 2 * 4500)
  })
})
