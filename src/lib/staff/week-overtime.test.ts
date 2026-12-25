import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * TEAM-7 (bar 24) — overtime because of the WEEK. Hours and tiers are checked against the clauses quoted on each award
 * (award-pay.ts weekly_clause, overtime_clause). Dollars are only ever compared with the engine's own rates: engine
 * self-consistency, not Fair Work figures.
 *
 * MUTATION CHECKS (each run, each went red; the list is in the TEAM-7 money report 4):
 *   W1 no weekly limit · W2 hours already overtime for their day also counted to the 38 · W3 first tier not cut at 38 (rounded up to
 *   the hour) · W4 tier restarts on the second shift of a day · W5 part-timer's agreed hours ignored · W6 the same used where the award
 *   does not say it · W7 the "unverified" line dropped · W8 the averaging words dropped · W9 the pay run forgets hours another run paid
 *   · W10 the timesheet check reads only the days asked for · W11 the correction prices one day · W12 weeks run together
 */
vi.mock('@/lib/supabase-admin', async () => ({ supabaseAdmin: (await import('./team3-fake-db')).fakeDb }))
vi.mock('@/lib/supabase-server', async () => { const { fakeDb } = await import('./team3-fake-db'); return { createServerSupabaseClient: () => fakeDb } })
vi.mock('@/lib/auth/get-bid', () => ({ getBid: async () => 'b1' }))
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Melbourne' }))

import { reset, rowsOf } from './team3-fake-db'
import { priceShiftPay, type PayLine, type VerifiedAwardKind } from './award-pay'
import { weekSoFar, type WeekSoFar } from './week-hours'
import { buildPayrollRun } from './payroll'
import { loadCheckedDays } from './timesheet-check-load'
import { closePeriod } from './payroll-periods'
import { makeCorrection } from './payroll-corrections'

// Monday 7 to Sunday 13 December 2026: no public holiday in Victoria.
const day = (d: number) => `2026-12-${String(d).padStart(2, '0')}`
const done = (...h: Array<[number, number]>): WeekSoFar['before'] => h.map(([d, hours]) => ({ day: day(d), hours }))
const shift = (d: number, from: string, to: string, week: WeekSoFar | null, over: Partial<Parameters<typeof priceShiftPay>[0]> = {}) =>
  priceShiftPay({ start: `${day(d)}T${from}`, end: `${day(d)}T${to}`, rateCents: 3000, employmentType: 'full_time', awards: ['retail'], state: 'VIC', week, ...over })
const wk = (before: WeekSoFar['before'], over: Partial<WeekSoFar> = {}): WeekSoFar => ({ before, agreed: null, part_time: false, ...over })
const ot = (l: PayLine[]) => l.filter(x => x.type === 'overtime')
const hrs = (l: PayLine[]) => +l.reduce((t, x) => t + x.hours, 0).toFixed(4)
const five76 = done([7, 7.6], [8, 7.6], [9, 7.6], [10, 7.6], [11, 7.6])

describe('hours past 38 in the week', () => {
  it('a full-timer’s sixth 7.6-hour shift is all overtime: 3 hours at the first rate, the rest at the second', () => {
    const p = shift(12, '08:00', '15:36', wk(five76))
    expect(ot(p.lines).map(l => [l.hours, l.multiplier])).toEqual([[3, 1.5], [4.6, 2]])
    expect(hrs(p.lines)).toBe(7.6)
    expect(p.lines.reduce((t, l) => t + l.cents, 0)).toBe(p.cents)
    expect(p.cents).toBeGreaterThan(shift(12, '08:00', '15:36', null).cents)
  })
  it('the cut is to the minute, in the middle of an hour', () => {
    // 34.25 hours done, so 3.75 ordinary hours are left: 08:00 to 11:45.
    const p = shift(11, '08:00', '14:00', wk(done([7, 8], [8, 8], [9, 8], [10, 8], [10, 2.25])))
    expect(p.lines.find(l => l.type === 'ordinary')!.hours).toBe(3.75)
    expect(hrs(ot(p.lines))).toBe(2.25)
  })
  it('an hour is never overtime twice: five 10-hour days are 10 for the days and 2 for the week', () => {
    const before = done([7, 10], [8, 10], [9, 10], [10, 10]), p = shift(11, '07:00', '17:00', wk(before))
    // 32 ordinary hours before Friday, so 6 are left; hours 7 and 8 are past the week and 9 and 10 are past the day.
    expect(p.lines.find(l => l.type === 'ordinary')!.hours).toBe(6)
    const by = (w: RegExp) => hrs(ot(p.lines).filter(l => w.test(l.reason)))
    expect([by(/past 38 hours in the week/), by(/past 8 hours in the shift/)]).toEqual([2, 2])
    expect(ot(p.lines).filter(l => l.multiplier === 1.5).reduce((t, l) => t + l.hours, 0)).toBeCloseTo(3, 6)
    expect(ot(p.lines).filter(l => l.multiplier === 2).reduce((t, l) => t + l.hours, 0)).toBeCloseTo(1, 6)
  })
  it('each day starts its own first tier, and a second shift the same day carries on with it', () => {
    const over = done([7, 8], [8, 8], [9, 8], [10, 8], [11, 6])                    // 38 done
    expect(ot(shift(12, '08:00', '10:00', wk([...over, { day: day(11), hours: 5 }])).lines).map(l => l.multiplier)).toEqual([1.5])
    expect(ot(shift(12, '13:00', '15:00', wk([...over, { day: day(12), hours: 2 }])).lines).map(l => [l.hours, l.multiplier])).toEqual([[1, 1.5], [1, 2]])
  })
  it('never pays less than the time’s own rate, and never less than without the week', () => {
    for (const k of ['retail', 'hospitality', 'restaurant'] as VerifiedAwardKind[]) for (const e of ['full_time', 'casual', null]) for (const d of [11, 12, 13])
      expect(shift(d, '15:00', '22:00', wk(five76), { awards: [k], employmentType: e }).cents).toBeGreaterThanOrEqual(shift(d, '15:00', '22:00', null, { awards: [k], employmentType: e }).cents)
  })
  it('casuals too, at the casual overtime rates', () => {
    expect(ot(shift(12, '08:00', '12:00', wk(five76), { employmentType: 'casual' }).lines).map(l => [l.hours, l.multiplier])).toEqual([[3, 1.75], [1, 2.25]])
  })
  it('says why, and that it was counted week by week because no roster cycle is on record', () => {
    const r = ot(shift(12, '08:00', '10:00', wk(five76)).lines)[0].reason
    expect(r).toMatch(/^Overtime on a Saturday \(past 38 hours in the week\), at the rate for the first 3 hours of overtime: 150%/)
    expect(r).toContain('Counted week by week. The award can let a shop average 38 hours over up to 4 weeks, but Aria has no roster like that on record for this shop.')
  })
  it('time paid but not worked does not push anyone past the week’s hours', () => {
    const p = shift(12, '08:00', '10:00', wk(done([7, 8], [8, 8], [9, 8], [10, 8], [11, 4])), { employmentType: 'casual', minEngagementHours: 3 })
    expect(ot(p.lines)).toEqual([])
    expect(p.lines.find(l => l.type === 'minimum_shift')).toMatchObject({ hours: 1, multiplier: 1.5 })
  })
})

describe('part-timers', () => {
  const part = wk(done([7, 8], [8, 8]), { agreed: 20, part_time: true })
  it('retail: past the hours agreed with them, and the line says how extra hours can be ordinary', () => {
    const p = shift(9, '08:00', '15:00', part, { employmentType: 'part_time' })
    expect(hrs(ot(p.lines))).toBe(3)
    expect(ot(p.lines)[0].reason).toMatch(/past the 20 hours a week agreed with them/)
    expect(ot(p.lines)[0].reason).toContain('If they agreed in writing to the extra hours before the shift ended')
  })
  it('hospitality and restaurants say 38, not the agreed hours; and with nothing agreed on file retail is 38 too', () => {
    for (const k of ['hospitality', 'restaurant'] as VerifiedAwardKind[]) expect(ot(shift(9, '08:00', '15:00', part, { employmentType: 'part_time', awards: [k] }).lines)).toEqual([])
    expect(ot(shift(9, '08:00', '15:00', { ...part, agreed: null }, { employmentType: 'part_time' }).lines)).toEqual([])
  })
})

describe('an award whose weekly clause could not be read (Fast Food)', () => {
  it('is priced exactly as before, and the hours past 38 say they are unverified', () => {
    const with_ = shift(11, '08:00', '14:00', wk(done([7, 8], [8, 8], [9, 8], [10, 8], [10, 2])), { awards: ['fast_food'] }), without = shift(11, '08:00', '14:00', null, { awards: ['fast_food'] })
    expect(with_.cents).toBe(without.cents)
    expect(ot(with_.lines)).toEqual([])
    const said = with_.lines.filter(l => /UNVERIFIED: these hours are past 38 in the week/.test(l.reason))
    expect(hrs(said)).toBe(2); expect(hrs(with_.lines)).toBe(6)
  })
})

describe('what counts as the week', () => {
  it('Monday to Sunday on the venue’s clock, one person at a time', () => {
    const r = (who: string, at: string, hours: number) => ({ staff_member_id: who, clock_in: at, clock_out: new Date(Date.parse(at) + hours * 3600000).toISOString(), hours_worked: hours })
    // 13:30 UTC on Sunday 6 December is Monday 00:30 in Melbourne.
    const rows = [r('a', '2026-12-06T12:00:00Z', 1), r('a', '2026-12-06T13:30:00Z', 5), r('b', '2026-12-07T00:00:00Z', 9), r('a', '2026-12-08T00:00:00Z', 6)]
    const m = weekSoFar(rows, 'Australia/Melbourne', () => null)
    expect(m.get(rows[1])!.before).toEqual([])
    expect(m.get(rows[3])!.before).toEqual([{ day: '2026-12-07', hours: 5 }])
  })
})

// ── through the pay run, the timesheet check and a correction ──
const MEI = '00000000-0000-4000-8000-0000000000b1', id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const sheet = (n: number, d: number, to = '15:36', hours = 7.6) => { const at = (t: string) => new Date(Date.UTC(2026, 11, d, Number(t.slice(0, 2)) - 11, Number(t.slice(3)))).toISOString()
  return { id: id(n), business_id: 'b1', staff_member_id: MEI, staff_name: 'Mei Tan', clock_in: at('08:00'), clock_out: at(to), break_minutes: 0, break_type: 'unpaid', hours_worked: hours, pay_rate_cents: 3000, total_pay_cents: hours * 3000, approved: true, status: 'approved', allowances: [], payroll_run_id: null } }
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-21T01:00:00Z'))
  reset({
    businesses: [{ id: 'b1', user_id: 'u-owner', is_active: true, name: 'Shop', abn: '1', industry: 'liquor store', business_state: 'VIC', timezone: 'Australia/Melbourne' }],
    staff_members: [{ id: MEI, business_id: 'b1', user_id: null, first_name: 'Mei', last_name: 'Tan', position: 'x', status: 'active', end_date: null, employment_type: 'full_time', pay_type: 'hourly', pay_rate_cents: 3000, pay_frequency: 'weekly', tax_free_threshold: true, superannuation_rate: 12, custom_fields: {}, ytd_gross_cents: 0, ytd_tax_cents: 0, ytd_super_cents: 0 }],
    pos_timesheets: [7, 8, 9, 10, 11, 12].map((d, i) => sheet(i + 1, d)),
  })
})
describe('the week in the places people are paid from', () => {
  const otOf = (l: Array<{ type: string; hours: number }>) => +l.filter(x => x.type === 'overtime').reduce((t, x) => t + x.hours, 0).toFixed(2)
  it('a pay run over the week pays 7.6 hours of overtime, and its lines still add up', async () => {
    const [l] = await buildPayrollRun('b1', day(7), day(13))
    expect(otOf(l.pay_lines!)).toBe(7.6)
    expect(l.pay_lines!.reduce((t, x) => t + x.cents, 0)).toBe(l.wages_cents ?? l.gross_pay_cents)
  })
  it('a run that only holds the last day still knows what was worked before it', async () => {
    expect(otOf((await buildPayrollRun('b1', day(12), day(13)))[0].pay_lines!)).toBe(7.6)
  })
  it('the timesheet check agrees with the pay run, for the week and for one day of it, and shows only the days asked for', async () => {
    const week = await loadCheckedDays('b1', day(7), day(13)), last = await loadCheckedDays('b1', day(12), day(12)), [run] = await buildPayrollRun('b1', day(7), day(13))
    expect(week.sheets.reduce((t, s) => t + s.pay_cents!, 0)).toBe(run.wages_cents ?? run.gross_pay_cents)
    expect(last.sheets.map(s => s.date)).toEqual([day(12)])
    expect(last.sheets[0].pay_cents).toBe(week.sheets.find(s => s.date === day(12))!.pay_cents)
  })
  it('a correction on Monday that makes overtime on Saturday is worth both', async () => {
    rowsOf('pos_timesheets').splice(5, 1, sheet(6, 12, '10:00', 2)); rowsOf('pos_timesheets').splice(4, 1, sheet(5, 11, '13:36', 5.6))    // 38 hours exactly
    const closed = await closePeriod('b1', day(7), 'u-owner'); expect(closed).not.toHaveProperty('refused')
    const r = await makeCorrection('b1', { staffId: MEI, day: day(7), sheetId: id(1), out: '16:00', reason: 'Stayed on', by: 'u-owner' })
    if (!('correction' in r)) throw new Error(r.refused)
    // 0.4 of an hour more on Monday at the ordinary rate, and 0.4 on Saturday moves from the Saturday rate (125%) to overtime (150%).
    expect(r.correction.new_cents - r.correction.old_cents).toBe(Math.round(0.4 * 3000 + 0.4 * 3000 * 0.25))
    expect(r.correction.old_cents).toBe(7.6 * 3000)
  })
})
