import { describe, it, expect } from 'vitest'
import { applyPenaltyRates, getPenaltyMultiplier, type PayrollLineItem } from './payroll'
import { AU_AWARD_RATES } from './award-rates'

// FIX-MONEY-1 P2 — payroll.ts hard-coded Sunday 2.0 / Saturday 1.25 / PH 2.25 / evening 1.15 and its
// own holiday rules, while the award table said Sunday 1.50 (retail) / 1.75 (hospitality). It now
// reads award-rates.ts by award + state, and the venue's timezone decides the day.

const line = (over: Partial<PayrollLineItem> = {}): PayrollLineItem => ({
  staff_member_id: 'sam', staff_name: 'Sam', position: 'Barista', employment_type: 'casual', pay_frequency: 'weekly',
  hours_worked: 8, hourly_rate_cents: 2500, gross_pay_cents: 20000, tax_withheld_cents: 0, superannuation_rate: 11.5,
  super_cents: 2300, net_pay_cents: 20000, allowances_cents: 0, timesheet_ids: ['t1'], ytd_gross_cents: 20000,
  bank_bsb: null, bank_account: null, bank_account_name: null, tax_free_threshold: true, ...over,
})
const ts = (clock_in: string, pay = 20000) => ({ clock_in, clock_out: null, staff_member_id: 'sam', total_pay_cents: pay })

describe('payroll penalties read the award table', () => {
  it('Sunday = the award table, not 2.0', () => {
    expect(getPenaltyMultiplier('2027-01-10', 9, { award: 'retail', state: 'VIC' })).toBe(AU_AWARD_RATES.retail.multipliers.sunday)
    expect(getPenaltyMultiplier('2027-01-10', 9, { award: 'hospitality', state: 'VIC' })).toBe(AU_AWARD_RATES.hospitality.multipliers.sunday)
    expect(getPenaltyMultiplier('2027-01-10', 9)).not.toBe(2.0)
  })

  it('Easter and King\'s Birthday are holidays now (the old month/day rules had neither)', () => {
    expect(getPenaltyMultiplier('2027-03-26', 9, { award: 'retail', state: 'VIC' })).toBe(AU_AWARD_RATES.retail.multipliers.public_holiday)
    expect(getPenaltyMultiplier('2027-06-14', 9, { award: 'retail', state: 'VIC' })).toBe(AU_AWARD_RATES.retail.multipliers.public_holiday)
    // Melbourne Cup is VIC only — the old rule paid it in every state.
    expect(getPenaltyMultiplier('2027-11-02', 9, { award: 'retail', state: 'NSW' })).toBe(1.0)
  })

  it('evening loading comes from the table and applies to weekdays only', () => {
    expect(getPenaltyMultiplier('2027-01-06', 19, { award: 'retail', state: 'VIC' })).toBe(AU_AWARD_RATES.retail.multipliers.evening)
    expect(getPenaltyMultiplier('2027-01-10', 19, { award: 'retail', state: 'VIC' })).toBe(AU_AWARD_RATES.retail.multipliers.sunday)
  })

  it('a Melbourne Sunday-morning shift (Saturday in UTC) gets the Sunday penalty', () => {
    // 2027-01-10 09:00 AEDT = 2027-01-09T22:00Z (a Saturday in UTC).
    const [l] = applyPenaltyRates([line()], [ts('2027-01-09T22:00:00Z')], { ctx: { award: 'retail', state: 'VIC' }, timezone: 'Australia/Melbourne' })
    expect(l.penalty_extra_cents).toBe(Math.round(20000 * (AU_AWARD_RATES.retail.multipliers.sunday - 1)))
  })

  it('a shift past the holiday table is flagged, never silently ordinary', () => {
    const [l] = applyPenaltyRates([line()], [ts('2028-12-25T00:00:00Z')], { ctx: { award: 'retail', state: 'NSW' }, timezone: 'Australia/Sydney' })
    expect(l.holiday_unknown_dates).toEqual(['2028-12-25'])
    const [k] = applyPenaltyRates([line()], [ts('2027-12-24T23:00:00Z')], { ctx: { award: 'retail', state: 'NSW' }, timezone: 'Australia/Sydney' })
    expect(k.holiday_unknown_dates).toBeUndefined()
  })
})
