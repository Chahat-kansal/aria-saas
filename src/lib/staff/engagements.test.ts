import { describe, it, expect } from 'vitest'
import { visits } from './engagements'
import { payFor } from './timesheet-check'
import { applyPenaltyRates, type PayrollLineItem } from './payroll'

const T = (hm: string) => `2026-12-22T${hm}:00+11:00`
const rec = (who: string, a: string, b: string, hours_worked: number | null = null) => ({ staff_member_id: who, clock_in: new Date(T(a)).toISOString(), clock_out: new Date(T(b)).toISOString(), hours_worked, pay_rate_cents: 3500, break_minutes: 0, break_type: null, total_pay_cents: 0 })
const ctx = { awards: ['retail' as const], state: 'VIC' as const, timezone: 'Australia/Melbourne' }
const total = (rows: ReturnType<typeof rec>[]) => { const v = visits(rows); return rows.reduce((t, r) => t + (payFor(r, 'casual', ctx, null, null, v.get(r)).cents ?? 0), 0) }

describe('CLOCK-MIN-1 the shortest shift is paid once for each time someone comes in', () => {
  it('trying the clock costs what the clock says, not a shift each', () => {
    const taps = [rec('a', '09:08', '09:10', 0.03), rec('a', '09:37', '09:38', 0.02), rec('b', '09:38', '09:42', 0.06)]
    expect(total(taps)).toBeLessThan(700)
    expect(taps.reduce((t, r) => t + (payFor(r, 'casual', ctx).cents ?? 0), 0)).toBeGreaterThan(20000) // what it used to say
  })
  it('a real short shift still gets its minimum, once, when it was clocked in two parts', () => {
    const one = total([rec('a', '09:00', '10:00', 1)])
    expect(one).toBeGreaterThanOrEqual(3 * 3500)
    expect(total([rec('a', '09:00', '09:30', 0.5), rec('a', '09:40', '10:10', 0.5)])).toBe(one)
  })
  it('two separate shifts in a day are each owed the minimum', () => {
    expect(total([rec('a', '09:00', '10:00', 1), rec('a', '14:00', '15:00', 1)])).toBe(2 * total([rec('a', '09:00', '10:00', 1)]))
  })
  it('the pay run pays the same', () => {
    const line = { staff_member_id: 'a', employment_type: 'casual', hourly_rate_cents: 3500, gross_pay_cents: 0, superannuation_rate: 12, pay_frequency: 'weekly', tax_free_threshold: true } as unknown as PayrollLineItem
    const run = (rows: ReturnType<typeof rec>[]) => applyPenaltyRates([line], rows, { ctx: { awards: ['retail'], state: 'VIC' } as never, timezone: 'Australia/Melbourne' })[0].gross_pay_cents
    expect(run([rec('a', '09:08', '09:10', 0.03), rec('a', '09:37', '09:38', 0.02)])).toBeLessThan(400)
    expect(run([rec('a', '09:00', '10:00', 1)])).toBeGreaterThanOrEqual(3 * 3500)
  })
})
