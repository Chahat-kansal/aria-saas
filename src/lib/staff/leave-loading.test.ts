import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * TEAM-8 — the award's extra payment on annual leave. The dollars here were worked out by hand from the clause (sums in reports/team8/leave.md), not
 * copied from the engine.
 *
 * MUTATION CHECKS (each run, each went red; list in reports/team8/leave.md): Y1 the penalty figure never compared · Y2 added to 17.5% instead of the
 * greater · Y3 hospitality on the award minimum · Y4 retail on their own rate when the level is known · Y5 evenings counted for fast food · Y6 fast food's Sunday
 * the same at every level · Y7 no award set still pays · Y8 two awards that differ still pay · Y9 paid on sick leave, at either of two guards · Y10 no super on it · Y11 left out of the
 * slip · Y12 a leave over two pays rounded apart · Y13 the choice made again for each pay · Y14 a salary gets it · Y15 the break taken for work.
 */
vi.mock('@/lib/supabase-admin', async () => ({ supabaseAdmin: (await import('./team3-fake-db')).fakeDb }))
vi.mock('@/lib/supabase-server', async () => { const { fakeDb } = await import('./team3-fake-db'); return { createServerSupabaseClient: () => fakeDb } })
vi.mock('@/lib/auth/get-bid', async () => { const { state } = await import('./team3-fake-db'); return { getBid: async () => (state.user?.id === 'u-owner' ? 'b1' : null) } })
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Melbourne' }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, f: unknown) => f, withBusinessContext: (_n: string, f: unknown) => f }))
vi.mock('./notices-store', () => ({ noticeNow: async () => undefined, syncNotices: async () => ({}) }))

import { countLeave, type LeaveFacts, type WorkSpan } from './leave-count'
import { leaveLoading, type LoadingInput } from './leave-loading'
import type { VerifiedAwardKind } from './award-pay'
import { stpData, summaryCsv } from './pay-files'
import { applyPayExtras } from './pay-extras'
import { buildPayrollRunChecked } from './payroll'
import { buildPayslip } from './payslip'
import { payslipPdf, payslipRows } from './payslip-pdf'
import { reset, rowsOf } from './team3-fake-db'
import { POST as makeRun } from '@/app/api/staff/payroll/route'

const day = (n: number) => `2027-02-${String(n).padStart(2, '0')}`   // 1 February 2027 is a Monday
const sh = (d: string, a: string, z: string, b: string | null, br = 30): WorkSpan => ({ start_time: `${d}T${a}:00`, end_time: `${d}T${z}:00`, break_minutes: br, break_at: b })
const facts = (roster: WorkSpan[]): LeaveFacts => ({ person: { employment_type: 'full_time', week_hours: null, day_hours: null }, roster, pattern: null, usual: null, holiday: () => false })
const days5 = (from: number, a: string, z: string, b: string) => [0, 1, 2, 3, 4].map(n => sh(day(from + n), a, z, b))
const work = (award: VerifiedAwardKind | VerifiedAwardKind[], roster: WorkSpan[], x: Partial<LoadingInput> = {}, to = 7) => {
  const c = countLeave(facts(roster), day(1), day(to)), dates = Array.from({ length: to }, (_, n) => day(n + 1))
  return leaveLoading({ awards: [award].flat(), base_cents: 3000, minimum: { retail: 27.81, fast_food: 29.45 }, fast_food_level: '2', days: c.by_day, dates, hours: c.hours!, leave_id: 'L', ...x })
}
const cents = (r: ReturnType<typeof leaveLoading>) => ('item' in r ? r.item.cents : r.why_not)
const MF = days5(1, '08:00', '16:06', '11:45'), LATE = days5(3, '13:54', '22:00', '17:39')   // LATE: Wednesday to Sunday, 7.6 hours each

describe('the clause of each award, by hand', () => {
  it('retail, Monday to Friday days: 17.5% of the minimum, 38 x 27.81 x 0.175 = $184.94, not of their own $30', () => { const r = work('retail', MF); expect(r).toMatchObject({ item: { cents: 18494, hours: 38, basis: 'percent', rate_cents: 2781 }, notes: [] }); expect((r as { item: { reason: string } }).item.reason).toContain('cl. 28.3(c)') })
  it('retail, late shifts to Sunday: the clause 22 rates are more. (3 x 3.85 x 0.25 + 7.6 x 0.25 + 7.6 x 0.5) x 27.81 = $238.82', () => expect(work('retail', LATE)).toMatchObject({ item: { cents: 23882, basis: 'penalty' } }))
  it('the greater of the two, never both', () => { expect(cents(work('retail', days5(3, '06:00', '14:06', '09:45')))).toBe(18494) })   // Saturday and Sunday mornings: 5.7 x 27.81 = $158.52, less than 17.5%
  it('hospitality and restaurant: 17.5% of the leave pay itself, 38 x $30 x 0.175 = $199.50, whatever the shifts', () => { for (const k of ['hospitality', 'restaurant'] as const) for (const x of [MF, LATE]) expect(work(k, x)).toMatchObject({ item: { cents: 19950, basis: 'percent', rate_cents: 3000 }, notes: [] }) })
  it('a café, where either award may apply, gets it because both say the same, and both are named', () => { const r = work(['restaurant', 'hospitality'], MF); expect(cents(r)).toBe(19950); expect(JSON.stringify(r)).toMatch(/cl\. 25\.3.*cl\. 30\.3/) })
  it('fast food: weekends only, and Sunday by level', () => {
    const weekend = [sh(day(6), '13:54', '22:00', '17:39'), sh(day(7), '13:54', '22:00', '17:39')]
    expect(work('fast_food', weekend)).toMatchObject({ item: { cents: 16787, basis: 'penalty' } })                                        // (7.6 x 0.25 + 7.6 x 0.5) x 29.45 = $167.87
    expect(work('fast_food', weekend, { fast_food_level: '1', minimum: { fast_food: 27.81 } })).toMatchObject({ item: { cents: 10568 } })   // 15.2 x 0.25 x 27.81 = $105.68
    expect(work('fast_food', LATE)).toMatchObject({ item: { cents: 19584, basis: 'percent' } })                                            // 5.7 x 29.45 = $167.87 is less than 38 x 29.45 x 0.175 = $195.84; evenings are not in it
  })
  it('the break is not worked, so an evening break is not an evening rate', () => { expect(cents(work('retail', [sh(day(1), '17:00', '22:00', '18:00', 60)], {}, 1))).toBe(2086) })   // 4 hours, 3 of them after 6 pm: 3 x 0.25 x 27.81 = $20.86, against $19.47
})

describe('when it cannot be worked out, or only in part', () => {
  it('no award set: nothing, and why', () => { for (const a of [[], ['retail', 'hospitality', 'restaurant', 'fast_food']] as VerifiedAwardKind[][]) expect(cents(work(a, MF))).toMatch(/does not know which award/) })
  it('two awards that differ: nothing, with both amounts', () => { expect(cents(work(['retail', 'fast_food'], MF))).toMatch(/different amounts \(General Retail Industry Award \$184\.94, Fast Food Industry Award \$195\.84\)/) })
  it('no level on record: their own rate, never below the award, and it is said', () => { const r = work('retail', MF, { minimum: {} }); expect(r).toMatchObject({ item: { cents: 19950, rate_cents: 3000 } }); expect(JSON.stringify(r)).toContain('level is not on their profile'); expect(work('retail', MF, { minimum: {}, base_cents: 2000 })).toMatchObject({ item: { rate_cents: 2781 } }) })
  it('no shift times: the 17.5% every retail worker is owed at least, and a note to check', () => { const c = countLeave(facts([]), day(1), day(7)); for (const days of [c.by_day, null]) { const r = work('retail', MF, { days }); expect(r).toMatchObject({ item: { cents: 18494 } }); expect(JSON.stringify(r)).toContain('check whether those rates come to more') } })
  it('night shifts in retail: a note that a shiftworker’s clause may give more; a late shift is not a night one', () => { expect(JSON.stringify(work('retail', [1, 2, 3].map(n => ({ ...sh(day(n), '22:00', '22:00', null), end_time: `${day(n + 1)}T04:00:00` }))))).toContain('clause 25'); expect(work('retail', LATE)).toMatchObject({ notes: [] }) })
  it('over two pays: one choice for the whole leave, and the parts add up to it to the cent', () => {
    const all = Array.from({ length: 7 }, (_, n) => day(n + 1)); for (let n = 1; n < 7; n++) { const a = cents(work('retail', LATE, { dates: all.slice(0, n) })) as number, b = cents(work('retail', LATE, { dates: all.slice(n) })) as number; expect(a + b).toBe(23882) }
    expect(cents(work('retail', LATE, { dates: [day(3)] }))).toBe(2677)   // Wednesday alone: 3.85 evening hours x 0.25 x 27.81 = $26.77, not 17.5% of the day ($36.99): the choice was the whole leave's
  })
})

type J = Record<string, any>
const uid = (n: number) => `00000000-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`, KIT = uid(1)
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2027-02-15T01:00:00Z')); vi.spyOn(console, 'error').mockImplementation(() => {})
  const m = (id: string, first: string, x: J = {}) => ({ id, business_id: 'b1', user_id: null, first_name: first, last_name: 'Lane', status: 'active', employment_type: 'full_time', pay_type: 'hourly', pay_rate_cents: 3000, pay_frequency: 'weekly', tax_free_threshold: true, superannuation_rate: 12, position: 'x', start_date: '2020-01-05', date_of_birth: '1990-01-01', award_classification: '1', ytd_gross_cents: 0, custom_fields: {}, ...x })
  const lv = (id: string, staff: string, leave_type: string, x: J = {}) => ({ id, business_id: 'b1', staff_id: staff, leave_type, start_date: day(1), end_date: day(7), days_taken: 5, status: 'approved', notes: null, created_at: '2027-01-20T00:00:00Z', ...x })
  reset({
    businesses: [{ id: 'b1', user_id: 'u-owner', is_active: true, name: 'Shop', abn: '1', industry: 'grocery', business_state: 'VIC', timezone: 'Australia/Melbourne', created_at: '2026-01-01T00:00:00Z' }], pos_outlets: [{ id: 'o1', business_id: 'b1', name: 'Main', is_default: true, is_active: true }],
    staff_members: [m(KIT, 'Kit')], staff_leave: [lv(uid(30), KIT, 'annual')],
    pos_rosters: [{ id: uid(11), business_id: 'b1', outlet_id: 'o1', week_start: day(1), status: 'published', published: true, updated_at: 'v1', shifts: LATE.map((s, n) => ({ ...s, id: `k${n}`, staff_member_id: KIT, staff_name: 'Kit Lane', outlet_id: 'o1', role: 'x', hours: 7.6, status: 'scheduled' })) }],
    staff_leave_balances: [], staff_availability: [], staff_shifts: [], pos_timesheets: [], payroll_runs: [], payroll_line_items: [], audit_logs: [], agent_settings: [], pay_corrections: [], pay_periods: [], timesheet_edits: [],
  })
})
const run = async () => (await buildPayrollRunChecked('b1', day(1), day(7))).lines.find(l => l.staff_member_id === KIT)!
const leaveOf = (x: J) => Object.assign(rowsOf('staff_leave')[0], x), kit = (x: J) => Object.assign(rowsOf('staff_members')[0], x)

describe('on the pay run, the slip and the files', () => {
  it('is its own item: in gross, super and tax, beside the leave and never inside it', async () => {
    const l = await run(); expect(l.leave_items).toMatchObject([{ hours: 38, cents: 114000 }]); expect(l.leave_loading_items).toMatchObject([{ hours: 38, cents: 23882, award: 'retail' }])
    expect(l.gross_pay_cents).toBe(137882); expect(l.leave_pay_cents).toBe(137882); expect(l.super_cents).toBe(16546)   // 12% of $1,378.82 = $165.46
    const p = buildPayslip({ id: 'r', period_start: day(1), period_end: day(7), status: 'approved', paid_on: null }, l, { name: 'Shop', abn: '1' }, 'Fund')
    expect(p.allowances).toMatchObject([{ label: 'Annual leave loading, 38 hours', cents: 23882, loading_hours: 38 }]); expect(p.leave).toMatchObject([{ cents: 114000, hours: 38 }]); expect(p.ordinary.cents + p.penalties_cents + p.leave[0].cents + p.allowances[0].cents).toBe(p.gross_cents)
    expect(payslipRows(p)).toContainEqual(['Annual leave loading, 38 hours', '$238.82']); expect(payslipPdf(p, null).toString('latin1')).toContain('cl. 28.3')
    const f = { id: 'r', period_start: day(1), period_end: day(7), paid_on: null }; expect(stpData(f, [l], { name: 'Shop', abn: '1' }, {}).payees[0].annual_leave_loading).toEqual([{ hours: 38, amount: '238.82' }]); expect(summaryCsv('myob', f, [l])).toContain('"1378.82"')
  })
  it('is kept with the run’s own lines, with its words, and an older run is not touched', async () => {
    const { state } = await import('./team3-fake-db'), old = { id: uid(70), business_id: 'b1', period_start: '2027-01-04', period_end: '2027-01-10', status: 'approved', line_items: [{ staff_member_id: KIT, leave_items: [{ leave_type: 'annual', hours: 38, cents: 114000 }], gross_pay_cents: 114000 }] }; rowsOf('payroll_runs').push(JSON.parse(JSON.stringify(old))); state.user = { id: 'u-owner' }
    const r = await (makeRun as unknown as (r: Request) => Promise<Response>)(new Request('http://t/x', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ period_start: day(1), period_end: day(7) }) })); expect(r.status).toBe(201)
    const lines = (rowsOf('payroll_line_items') as J[])[0].pay_lines as J[]; expect(lines.find(x => x.type === 'leave_loading')).toMatchObject({ label: 'Annual leave loading', cents: 23882 }); expect(lines.find(x => x.type === 'leave_loading')!.reason).toContain('General Retail Industry Award'); expect(rowsOf('payroll_runs')[0]).toEqual(old)
  })
  it('never on sick, compassionate, unpaid, other or family violence leave, nor for a casual', async () => {
    for (const leave_type of ['sick', 'personal', 'compassionate', 'unpaid', 'parental', 'long_service', 'other']) { leaveOf({ leave_type }); const l = await run(); expect(l?.leave_loading_items, leave_type).toBeUndefined(); expect(JSON.stringify(l?.pay_notes ?? [])).not.toContain('loading') }
    leaveOf({ leave_type: 'annual' }); kit({ employment_type: 'casual' }); expect((await run())?.leave_loading_items).toBeUndefined()
  })
  it('even if one is handed in on another kind of leave, or on leave that is not paid, it is not added', async () => {
    const l = await run(), loading = l.leave_loading_items![0], base = { ...l, gross_pay_cents: 0, wages_cents: 0, leave_items: undefined, leave_loading_items: undefined, leave_pay_cents: undefined, pay_notes: undefined }, one = { leave_type: 'annual', days: 5, hours: 38, rate_cents: 3000, why_not: null, loading }
    const add = (x: object) => applyPayExtras(base, { items: [], early: [], leave: [{ ...one, ...x }] }); expect(add({}).leave_loading_items).toHaveLength(1); for (const x of [{ leave_type: 'sick' }, { leave_type: 'family_violence' }, { why_not: 'no' }, { hours: null }]) expect(add(x).leave_loading_items).toBeUndefined()
  })
  it('a shop with no award set, and a salary: nothing added, and the run says it was not worked out', async () => {
    Object.assign(rowsOf('businesses')[0], { industry: null }); let l = await run(); expect(l.leave_loading_items).toBeUndefined(); expect(l.gross_pay_cents).toBe(114000); expect(l.pay_notes!.join(' ')).toMatch(/Leave loading on 38 hours of annual leave was not worked out: Aria does not know which award/)
    Object.assign(rowsOf('businesses')[0], { industry: 'grocery' }); kit({ pay_type: 'salary', pay_per_annum_cents: 5928000 }); l = await run(); expect(l.leave_loading_items).toBeUndefined(); expect(l.pay_notes!.join(' ')).toContain('they are on a salary')
  })
  it('a café pays 17.5% of the leave pay', async () => { Object.assign(rowsOf('businesses')[0], { industry: 'cafe' }); expect((await run()).leave_loading_items).toMatchObject([{ cents: 19950 }]) })
  it('leave typed with other days than the shifts: 17.5% of the hours paid, and a note', async () => { leaveOf({ days_taken: 4 }); const l = await run(); expect(l.leave_items).toMatchObject([{ hours: 30.4 }]); expect(l.leave_loading_items).toMatchObject([{ cents: 14795, hours: 30.4 }]); expect(l.pay_notes!.join(' ')).toContain('could not be matched to shifts') })   // 30.4 x 27.81 x 0.175 = $147.95
})
