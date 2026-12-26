import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * M15 PAYDAY-SUPER — the date each fund must have the money, who it is for, whether it is marked as sent, the warnings, and what to keep aside.
 *
 * The first block's dates are the ATO's own worked examples (read 26 Dec 2026, addresses in docs/aria/RUN-M15.md), not sums from this code.
 * MUTATION CHECKS: P1..P21, listed with their results in docs/aria/RUN-M15.md.
 */
vi.mock('@/lib/supabase-admin', async () => ({ supabaseAdmin: (await import('./team3-fake-db')).fakeDb }))
vi.mock('@/lib/supabase-server', async () => { const { fakeDb } = await import('./team3-fake-db'); return { createServerSupabaseClient: () => fakeDb } })
vi.mock('@/lib/auth/get-bid', async () => { const { state } = await import('./team3-fake-db'); return { getBid: async () => (state.user?.id === 'u-owner' ? 'b1' : null) } })
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Melbourne' }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, f: unknown) => f, withBusinessContext: (_n: string, f: unknown) => f }))
// What was worked and what is rostered is priced elsewhere and tested there. Here only what is done with those cents is under test.
const h = vi.hoisted(() => ({ days: { sheets: [] as unknown[], shifts: [] as unknown[] }, pay: {} as Record<string, number | null>, made: [] as Array<Record<string, unknown>>, made_ok: true }))
vi.mock('./timesheet-check-load', () => ({ loadCheckedDays: async () => ({ sheets: h.days.sheets, team: { shifts: h.days.shifts } }) }))
vi.mock('./cover', () => ({ payFor: async (_b: string, _s: string, list: Array<{ id: string }>) => new Map(list.map(x => [x.id, h.pay[x.id] ?? null])) }))
vi.mock('@/lib/decisions/createDecision', async () => { const { rowsOf } = await import('./team3-fake-db'); return { createDecision: async (d: Record<string, unknown>) => { h.made.push(d); if (!h.made_ok) return null; rowsOf('aria_autopilot_actions').push({ id: String(h.made.length), business_id: d.business_id, action_type: d.action_type, title: d.title }); return String(h.made.length) } } })

import { isSuperBusinessDay, superDueDate } from './pay-extras'
import { withPaid } from './pay-paid'
import { longerFor, superAside, superForRun, superKeys, superSent, withoutSuperSent, withSuperSent } from './pay-super'
import { loadSuperBoard, loadSuperRuns } from './pay-super-load'
import { remindSuper } from './super-reminder'
import { superRows } from './attention'
import { superCsv } from './pay-files'
import type { PayrollLineItem } from './payroll'
import { reset, rowsOf, state } from './team3-fake-db'
import { POST as sent } from '@/app/api/staff/payroll/[id]/super-sent/route'
import { GET as board } from '@/app/api/staff/payroll/super/route'
import { GET as slips } from '@/app/api/staff/payroll/[id]/payslips/route'

type J = Record<string, any>

describe('the day the fund must have it', () => {
  it('matches the ATO’s own examples', () => {
    expect(superDueDate('2026-07-10')).toEqual({ due: '2026-07-21', rule: 'payday_super' })
    expect(superDueDate('2026-08-14')).toEqual({ due: '2026-08-25', rule: 'payday_super' })   // the Brisbane show holiday is part of a state
    expect(superDueDate('2026-12-10').due).toBe('2026-12-21')
    expect(superDueDate('2026-07-09', 20).due).toBe('2026-08-07')                              // new employee; NT Picnic Day is skipped
  })
  it('a holiday for the whole of any one state or territory is not a business day, wherever the shop is', () => {
    expect(isSuperBusinessDay('2026-11-03')).toBe(false)   // Melbourne Cup, Victoria only
    expect(isSuperBusinessDay('2026-12-24')).toBe(true)    // a part-day holiday only
    expect(isSuperBusinessDay('2026-12-26')).toBe(false)   // Saturday
    expect(superDueDate('2026-10-30').due).toBe('2026-11-11')   // 2, 4, 5, 6, 9, 10, 11 November
    expect(superDueDate('2026-12-21').due).toBe('2027-01-04')   // 22, 23, 24, 29, 30, 31 December, 4 January
  })
  it('where holidays are not published it says so, and counts the day, so the date is never too late', () => {
    expect(isSuperBusinessDay('2028-01-03')).toBe(false)   // Victoria’s is published
    expect(isSuperBusinessDay('2028-02-01')).toBeNull()
    expect(superDueDate('2028-02-01')).toEqual({ due: '2028-02-10', rule: 'payday_super', holidays_unknown: true })
  })
  it('before 1 July 2026 it gives no date', () => { expect(superDueDate('2026-06-30')).toMatchObject({ due: null, rule: 'quarterly' }); expect(superDueDate('2026-07-01').due).toBe('2026-07-10') })
})

const KIT = '00000000-0000-4000-8000-000000000001', MIA = '00000000-0000-4000-8000-000000000002', R1 = '00000000-0000-4000-8000-000000000021', R2 = '00000000-0000-4000-8000-000000000022', R3 = '00000000-0000-4000-8000-000000000023'
const line = (id: string | null, name: string, cents: number, x: J = {}) => ({ staff_member_id: id, staff_name: name, employment_type: 'casual', hours_worked: 10, hourly_rate_cents: 3000, gross_pay_cents: 30000, wages_cents: 30000, allowances_cents: 0, leave_pay_cents: 0, tax_withheld_cents: 0, super_cents: cents, superannuation_rate: 12, net_pay_cents: 30000, ytd_gross_cents: 30000, timesheet_ids: [], ...x }) as unknown as PayrollLineItem
const run = (x: J = {}) => ({ id: R1, period_start: '2026-12-14', period_end: '2026-12-20', paid_on: '2026-12-21', ...x })
const people = { [KIT]: { start_date: '2026-01-05', fund: { name: 'Good Super' } }, [MIA]: { start_date: '2026-12-16', fund: null } }
const lines = [line(KIT, 'Kit Lane', 3600), line(MIA, 'Mia Tran', 1200)]

describe('one pay run', () => {
  it('says how much, for whom, by when; a new employee’s first payment has 20 business days', () => {
    const r = superForRun(run(), lines, people, '2026-12-22')!
    expect(r).toMatchObject({ total_cents: 4800, unsent_cents: 4800, due: '2027-01-04', state: 'owed', pay_day: '2026-12-21', pay_day_sure: false, no_fund: ['Mia Tran'] })
    expect(r.people.map(p => [p.name, p.cents, p.fund, p.due, p.longer, p.state])).toEqual([['Kit Lane', 3600, 'Good Super', '2027-01-04', null, 'owed'], ['Mia Tran', 1200, null, '2027-01-21', '2027-01-21', 'owed']])
  })
  it('counts from the day wages were paid once somebody has marked it', () => {
    expect(superForRun(run({ marked_paid_on: '2026-12-23' }), lines, people, '2026-12-24')).toMatchObject({ pay_day: '2026-12-23', pay_day_sure: true, due: '2027-01-06' })   // 24, 29, 30, 31 Dec, 4, 5, 6 Jan
  })
  it('a draft has no pay day, so no date', () => { expect(superForRun(run({ paid_on: null }), lines, people, '2026-12-22')).toBeNull() })
  it('warns before the date and after it, and on the day itself it is not late yet', () => {
    const s = (today: string) => superForRun(run(), lines, people, today)!.state
    expect([s('2026-12-29'), s('2026-12-30'), s('2027-01-04'), s('2027-01-05')]).toEqual(['owed', 'soon', 'soon', 'late'])
  })
  it('one person without their super sent keeps the run open; the date is then theirs', () => {
    const r = superForRun(run({ notes: withSuperSent(null, ['Kit Lane'], '2026-12-29') }), lines, people, '2027-01-05')!
    expect(r).toMatchObject({ state: 'owed', unsent_cents: 1200, due: '2027-01-21' }); expect(r.people[0]).toMatchObject({ state: 'sent', sent_on: '2026-12-29' })
    expect(superForRun(run({ notes: withSuperSent(null, ['Kit Lane', 'Mia Tran'], '2027-01-05') }), lines, people, '2027-01-06')).toMatchObject({ state: 'sent', due: null, people: [{ state: 'sent_late' }, { state: 'sent' }] })
  })
  it('a later pay is not due before a new employee’s first one', () => {
    const second = { run: run({ id: R2, period_start: '2026-12-21', period_end: '2026-12-27', paid_on: '2026-12-28' }), lines }, first = { run: run(), lines }
    const longer = longerFor([second, first], people); expect(longer).toEqual({ [MIA]: '2027-01-21' })
    expect(superForRun(second.run, lines, people, '2026-12-28', longer)!.people.map(p => p.due)).toEqual(['2027-01-07', '2027-01-21'])
    const third = { run: run({ id: R3, paid_on: '2027-01-18', period_start: '2027-01-11', period_end: '2027-01-17' }), lines }
    expect(superForRun(third.run, lines, people, '2027-01-18', longer)!.people[1]).toMatchObject({ due: '2027-01-28', longer: null })   // 19, 20, 21, 22, 25, 27, 28 January
  })
  it('nobody owed: nothing to do. Pay before the rule began: no date, and it says why', () => {
    expect(superForRun(run(), [line(KIT, 'Kit Lane', 0)], people, '2026-12-22')).toMatchObject({ state: 'nothing', people: [] })
    expect(superForRun(run({ paid_on: '2026-06-22' }), lines, people, '2026-12-22')).toMatchObject({ state: 'no_date', due: null, note: expect.stringContaining('before Payday Super began') })
  })
})

describe('the mark in the run’s notes', () => {
  it('sits beside the other notes, can be split over days, and can be taken off', () => {
    const a = withSuperSent('Left out: 2 timesheets\nMarked as paid on 2026-12-21', ['Kit Lane'], '2026-12-22'), b = withSuperSent(a, ['Mia Tran'], '2026-12-29')
    expect(b.split('\n')).toEqual(['Left out: 2 timesheets', 'Marked as paid on 2026-12-21', 'Super marked as sent on 2026-12-22: Kit Lane', 'Super marked as sent on 2026-12-29: Mia Tran'])
    expect([...superSent(b)]).toEqual([['Kit Lane', '2026-12-22'], ['Mia Tran', '2026-12-29']])
    expect([...superSent(withPaid(b, '2026-12-23'))]).toHaveLength(2)
    expect([...superSent(withSuperSent(b, ['Kit Lane'], null))]).toEqual([['Mia Tran', '2026-12-29']])
    expect(withoutSuperSent(b)).toBe('Left out: 2 timesheets\nMarked as paid on 2026-12-21')
  })
  it('two people with one name are two people, and a name cannot break the line', () => { expect(superKeys([{ staff_name: 'Jo Lee' }, { staff_name: 'Jo  Lee' }, { staff_name: 'A; B\nC' }, { staff_name: '' }])).toEqual(['Jo Lee', 'Jo Lee (2)', 'A B C', 'No name']) })
})

describe('what to keep aside', () => {
  it('adds what is owed, what is on a draft, and an estimate on hours at each person’s own rate, never a cent short', () => {
    const rate = (id: string | null) => (id === MIA ? 13 : 12)
    // Kit 100.01 at 12% = 12.0012 → 12.01. Mia 50.00 at 13% = 6.50. Kit still to come: 80.00 at 12% = 9.60.
    expect(superAside(4800, 700, [{ staff_member_id: KIT, name: 'Kit', cents: 6001 }, { staff_member_id: KIT, name: 'Kit', cents: 4000 }, { staff_member_id: MIA, name: 'Mia', cents: 5000 }, { staff_member_id: null, name: 'Al', cents: null }], [{ staff_member_id: KIT, name: 'Kit', cents: 8000 }, { staff_member_id: null, name: 'Al', cents: null }], rate))
      .toEqual({ owed_cents: 4800, draft_cents: 700, worked_cents: 1201 + 650, rostered_cents: 960, total_cents: 4800 + 700 + 1851 + 960, unknown: ['Al'] })
  })
})

const call = async (f: unknown, method: string, body?: J, ctx?: unknown) => (f as (r: Request, c?: unknown) => Promise<Response>)(new Request('http://t/x', { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }), ctx)
const mark = (b: J, id = R1) => call(sent, 'POST', b, { params: { id } })
const at = (iso: string) => vi.setSystemTime(new Date(iso))
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] }); at('2026-12-22T01:00:00Z'); vi.spyOn(console, 'error').mockImplementation(() => {})
  h.days = { sheets: [], shifts: [] }; h.pay = {}; h.made = []; h.made_ok = true
  const m = (id: string, first: string, last: string, start: string, hr: J, rate = 12) => ({ id, business_id: 'b1', user_id: null, portal_enabled: true, first_name: first, last_name: last, status: 'active', employment_type: 'casual', pay_type: 'hourly', pay_rate_cents: 3000, superannuation_rate: rate, start_date: start, custom_fields: { hr } })
  const r = (id: string, from: string, to: string, status: string, approved: string | null, l: unknown[], x: J = {}) => ({ id, business_id: 'b1', period_start: from, period_end: to, status, approved_at: approved, line_items: l, notes: null, updated_at: 'v1', ...x })
  reset({
    businesses: [{ id: 'b1', user_id: 'u-owner', is_active: true, name: 'Shop', abn: '12 345', industry: 'cafe', business_state: 'VIC', timezone: 'Australia/Melbourne', created_at: '2026-01-01T00:00:00Z' }],
    staff_members: [m(KIT, 'Kit', 'Lane', '2026-01-05', { super_fund: { name: 'Good Super', usi: 'GS1', member_number: '9' } }), m(MIA, 'Mia', 'Tran', '2026-12-16', {}, 13), { ...m('00000000-0000-4000-8000-000000000003', 'Pat', 'Ng', '2026-01-01', {}), user_id: 'u-pat' }],
    payroll_runs: [
      r(R1, '2026-12-14', '2026-12-20', 'approved', '2026-12-21T03:00:00Z', [line(KIT, 'Kit Lane', 3600, { timesheet_ids: ['t1'] }), line(MIA, 'Mia Tran', 1200)]),
      r(R2, '2026-12-21', '2026-12-27', 'draft', null, [line(KIT, 'Kit Lane', 700, { timesheet_ids: ['t2'] })]),
      r(R3, '2026-06-15', '2026-06-21', 'approved', '2026-06-22T03:00:00Z', [line(KIT, 'Kit Lane', 5000)]),
      r('00000000-0000-4000-8000-000000000024', '2026-12-07', '2026-12-13', 'cancelled', null, [line(KIT, 'Kit Lane', 9999)]),
    ],
    staff_leave_balances: [], staff_leave: [], pos_timesheets: [], audit_logs: [], agent_settings: [], pos_rosters: [], staff_shifts: [], pay_corrections: [], timesheet_edits: [], pay_periods: [], aria_autopilot_actions: [],
  })
})

describe('on the server', () => {
  it('the payroll page: runs under the rule only, and what to keep aside', async () => {
    h.days = {
      sheets: [{ id: 't1', staff_member_id: KIT, name: 'Kit Lane', hours: 5, pay_cents: 90000, running: false }, { id: 't2', staff_member_id: KIT, name: 'Kit Lane', hours: 5, pay_cents: 90000, running: false }, { id: 't3', staff_member_id: MIA, name: 'Mia Tran', hours: 5, pay_cents: 10000, running: false }, { id: 't4', staff_member_id: KIT, name: 'Kit Lane', hours: null, pay_cents: null, running: true }],
      // It is 12:00 on 22 December in Melbourne: s1 is over, s2 is the one Kit is on now, s3 is still to come, s4 was turned down, s5 Mia never clocked in for.
      shifts: [['s1', KIT, '2026-12-22T06:00:00', '2026-12-22T09:00:00'], ['s2', KIT, '2026-12-22T10:00:00', '2026-12-22T15:00:00'], ['s3', MIA, '2026-12-23T10:00:00', '2026-12-23T15:00:00'], ['s4', MIA, '2026-12-24T10:00:00', '2026-12-24T15:00:00', 'x'], ['s5', MIA, '2026-12-22T10:00:00', '2026-12-22T15:00:00']].map(([id, who, a, b, no]) => ({ id, staff_member_id: who, staff_name: who === KIT ? 'Kit Lane' : 'Mia Tran', start_time: a, end_time: b, break_minutes: 0, role: null, declined_at: no ?? null })),
    }
    h.pay = { s1: 7777, s2: 15000, s3: 20000, s4: 7777, s5: 7777 }
    const res = await call(board, 'GET'); expect(res.status).toBe(200); const j = await res.json() as J
    expect(j.runs.map((r: J) => [r.run_id, r.state, r.unsent_cents, r.due])).toEqual([[R1, 'owed', 4800, '2027-01-04']])
    // owed 48.00 + draft 7.00 + t3 100.00 at Mia’s 13% + Kit 150.00 at 12% and Mia 200.00 at 13% still to come
    expect(j.aside).toEqual({ owed_cents: 4800, draft_cents: 700, worked_cents: 1300, rostered_cents: 1800 + 2600, total_cents: 4800 + 700 + 1300 + 4400, unknown: [] }); expect(j.week_to).toBe('2026-12-27')
  })
  it('is for the owner or somebody allowed to run pay', async () => {
    state.user = { id: 'u-pat' }; expect((await call(board, 'GET')).status).toBeGreaterThanOrEqual(401); const before = JSON.stringify(rowsOf('payroll_runs')); expect((await mark({ on: '2026-12-22' })).status).toBeGreaterThanOrEqual(401); expect(JSON.stringify(rowsOf('payroll_runs'))).toBe(before)
  })
  it('marks people as sent, on a day that has come, on an approved run, and takes it back', async () => {
    expect((await mark({ on: '2026-12-23' })).status).toBe(400); expect((await mark({ on: 'soon' })).status).toBe(400); expect((await mark({ on: '2026-12-13' })).status).toBe(400)
    expect(await (await mark({ on: '2026-12-22' }, R2)).json()).toEqual({ error: 'Approve the pay run first.' }); expect((await mark({ on: '2026-12-22', people: ['Nobody'] })).status).toBe(400)
    expect(rowsOf('payroll_runs')[0].notes).toBeNull()
    expect(await (await mark({ on: '2026-12-22', people: ['Kit Lane'] })).json()).toEqual({ ok: true, sent_on: '2026-12-22', people: ['Kit Lane'] })
    expect((await loadSuperRuns('b1')).runs[0]).toMatchObject({ unsent_cents: 1200, due: '2027-01-21' })
    expect(await (await mark({ on: '2026-12-22' })).json()).toMatchObject({ people: ['Mia Tran'] }); expect((await loadSuperBoard('b1')).aside.owed_cents).toBe(0)
    expect((await mark({ on: '2026-12-22' })).status).toBe(409)
    expect((await mark({ on: null, people: ['Kit Lane'] })).status).toBe(200); expect((await loadSuperRuns('b1')).runs[0].unsent_cents).toBe(3600)
  })
  it('two people marking at once: the second is told, and the first mark stays', async () => {
    let n = 0; state.fail = (t, op) => { if (t === 'payroll_runs' && op === 'select' && !n++) queueMicrotask(() => { Object.assign(rowsOf('payroll_runs')[0], { updated_at: 'v2', notes: 'Super marked as sent on 2026-12-21: Mia Tran' }) }); return null }
    expect((await mark({ on: '2026-12-22', people: ['Kit Lane'] })).status).toBe(409); state.fail = null; expect(rowsOf('payroll_runs')[0].notes).toBe('Super marked as sent on 2026-12-21: Mia Tran')
  })
  it('a failed read or save is an error, never "nothing owed"', async () => {
    state.fail = (t, op) => (t === 'payroll_runs' && op === 'select' ? 'down' : null); await expect(loadSuperRuns('b1')).rejects.toThrow(/down/); expect((await mark({ on: '2026-12-22' })).status).toBe(500)
    state.fail = (t, op) => (t === 'payroll_runs' && op === 'update' ? 'down' : null); expect((await mark({ on: '2026-12-22' })).status).toBe(500); state.fail = null
  })
  it('the pay run page and the super file say the same dates', async () => {
    const j = await (await call(slips, 'GET', undefined, { params: { id: R1 } })).json() as J; expect(j.super).toMatchObject({ total_cents: 4800, no_fund: ['Mia Tran'], due: { due: '2027-01-04' }, run: { state: 'owed', people: [{ due: '2027-01-04' }, { due: '2027-01-21' }] } })
    const csv = superCsv({ ...run(), marked_paid_on: null, notes: 'Super marked as sent on 2026-12-22: Kit Lane' }, lines, { name: 'Shop', abn: '1' }, { [KIT]: { staff_member_id: KIT, employment_type: null, date_of_birth: null, start_date: '2026-01-05', tfn_on_file: true, fund: { name: 'Good Super', usi: 'GS1', member_number: '9' } }, [MIA]: { staff_member_id: MIA, employment_type: null, date_of_birth: null, start_date: '2026-12-16', tfn_on_file: true, fund: null } }).split('\n')
    expect(csv[0]).toContain('"Must reach the fund by","Problem","Marked as sent on"'); expect(csv[1]).toContain('"2026-12-21","36.00","2027-01-04","","2026-12-22"'); expect(csv[2]).toContain('"12.00","2027-01-21","No super fund recorded",""')
  })
})

describe('warnings', () => {
  it('"Needs you" has one row for the late ones and one for those nearly due, opening the oldest', () => {
    const x = (run_id: string, state: string, due: string | null, unsent_cents = 100) => ({ run_id, state, due, unsent_cents, pay_day: '2026-12-01' }) as never
    expect(superRows([x('a', 'late', '2026-12-20'), x('b', 'late', '2026-12-10', 250), x('c', 'soon', '2026-12-30'), x('d', 'owed', '2027-01-04'), x('e', 'sent', null)])).toEqual({ late: { run_id: 'b', runs: 2, cents: 350, due: '2026-12-10', pay_day: '2026-12-01' }, soon: { run_id: 'c', runs: 1, cents: 100, due: '2026-12-30', pay_day: '2026-12-01' } })
    expect(superRows([])).toEqual({ late: null, soon: null })
  })
  it('the owner is reminded once before the date and once after it, and not at all once it is sent', async () => {
    expect(await remindSuper('b1')).toBe(0)
    at('2026-12-30T01:00:00Z'); expect(await remindSuper('b1')).toBe(1); expect(await remindSuper('b1')).toBe(0); expect(h.made[0]).toMatchObject({ title: 'Super for the pay of 14/12/2026 to 20/12/2026 is due soon', amount_cents: 4800 }); expect(String(h.made[0].subtitle)).toContain('$48.00 must be in the funds by 04/01/2027')
    at('2027-01-05T01:00:00Z'); expect(await remindSuper('b1')).toBe(1); expect(await remindSuper('b1')).toBe(0); expect(h.made[1].title).toBe('Super for the pay of 14/12/2026 to 20/12/2026 is past its date')
    rowsOf('aria_autopilot_actions').length = 0; await mark({ on: '2026-12-31' }); expect(await remindSuper('b1')).toBe(0)
  })
  it('an old one is not sent as new, a list that cannot be read sends nothing, and one that was not saved is not counted', async () => {
    at('2027-03-01T01:00:00Z'); expect(await remindSuper('b1')).toBe(0)
    at('2027-01-05T01:00:00Z'); state.fail = t => (t === 'aria_autopilot_actions' ? 'down' : null); await expect(remindSuper('b1')).rejects.toThrow(/down/); expect(h.made).toHaveLength(0); state.fail = null
    h.made_ok = false; expect(await remindSuper('b1')).toBe(0)
  })
})
