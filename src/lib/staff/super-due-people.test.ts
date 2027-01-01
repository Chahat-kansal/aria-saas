import { beforeEach, describe, expect, it, vi } from 'vitest'
/**
 * M15B — what was added onto the live super page: marks for some people, whose fund is missing, what to keep aside, the "Needs you" rows, holidays not
 * published yet, and the super file's last column. The date rule itself (super-due.ts) is checked against the ATO's worked examples and dates counted by
 * hand on a calendar, both written in docs/aria/RUN-M15B.md, which also lists the mutations B1..B16.
 */
vi.mock('@/lib/supabase-admin', async () => ({ supabaseAdmin: (await import('./team3-fake-db')).fakeDb }))
vi.mock('@/lib/supabase-server', async () => { const { fakeDb } = await import('./team3-fake-db'); return { createServerSupabaseClient: () => fakeDb } })
vi.mock('@/lib/auth/get-bid', async () => { const { state } = await import('./team3-fake-db'); return { getBid: async () => (state.user?.id === 'u-owner' ? 'b1' : null) } })
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Melbourne' }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, f: unknown) => f, withBusinessContext: (_n: string, f: unknown) => f }))
// What a shift costs is worked out and tested elsewhere. Here only what is done with those cents is under test.
const h = vi.hoisted(() => ({ shifts: [] as unknown[], pay: {} as Record<string, number | null>, made: [] as Array<Record<string, unknown>> }))
vi.mock('./rostered', () => ({ loadTeamDays: async () => ({ shifts: h.shifts, open: [], removed: [], publishedWeeks: new Set() }) }))
vi.mock('./cover', () => ({ payFor: async (_b: string, _s: string, list: Array<{ id: string }>) => new Map(list.map(x => [x.id, h.pay[x.id] ?? null])) }))
vi.mock('@/lib/decisions/createDecision', async () => { const { rowsOf } = await import('./team3-fake-db'); return { createDecision: async (d: Record<string, unknown>) => { h.made.push(d); rowsOf('aria_autopilot_actions').push({ id: String(h.made.length), business_id: d.business_id, action_type: d.action_type, title: d.title, action_data: d.payload }); return 'x' } } })

import { addAtoBusinessDays, atoHolidaysUnknown } from '@/lib/au-public-holidays'
import { superDueDate } from './pay-extras'
import { notesToShow, paidOn, withPaid } from './pay-paid-notes'
import { sentPeople, superAside, superKeys, superPays, superSentOn, withPeopleSent, type SuperRun } from './super-due'
import { loadSuper, loadSuperPays } from './super-due-load'
import { remindSuper } from './super-remind'
import { superRows } from './attention'
import { superCsv } from './pay-files'
import type { PayrollLineItem } from './payroll'
import { reset, rowsOf, state } from './team3-fake-db'
import { GET, POST } from '@/app/api/staff/super/route'

type J = Record<string, any>
const KIT = '00000000-0000-4000-8000-000000000001', MIA = '00000000-0000-4000-8000-000000000002', R1 = '00000000-0000-4000-8000-000000000021', R2 = '00000000-0000-4000-8000-000000000022'
const line = (id: string | null, name: string, cents: number, x: J = {}) => ({ staff_member_id: id, staff_name: name, super_cents: cents, timesheet_ids: [], ...x })
const run = (x: Partial<SuperRun> = {}): SuperRun => ({ id: R1, period_start: '2026-12-14', period_end: '2026-12-20', status: 'approved', approved_on: '2026-12-21', notes: null, line_items: [line(KIT, 'Kit Lane', 3600), line(MIA, 'Mia Tran', 1200)], ...x })
const STARTS = { [KIT]: '2026-01-05', [MIA]: '2026-12-16' }, FUNDS = { [KIT]: 'Good Super', [MIA]: null }
const one = (today: string, x: Partial<SuperRun> = {}) => superPays([run(x)], STARTS, today, FUNDS)[0]

describe('the one date rule, against the ATO’s examples and dates counted by hand', () => {
  it.each([
    ['2026-07-10', 7, '2026-07-21'], ['2026-08-14', 7, '2026-08-25'], ['2026-12-10', 7, '2026-12-21'], ['2026-07-09', 20, '2026-08-07'], ['2026-09-04', 7, '2026-09-15'],   // ATO
    ['2026-07-01', 7, '2026-07-10'], ['2026-10-30', 7, '2026-11-11'], ['2026-12-18', 7, '2026-12-31'], ['2026-12-21', 7, '2027-01-04'], ['2026-12-23', 7, '2027-01-06'], ['2026-12-28', 7, '2027-01-07'], ['2027-01-18', 7, '2027-01-28'], ['2026-12-21', 20, '2027-01-21'], ['2028-02-01', 7, '2028-02-10'],
  ])('paid %s, %i business days: %s', (paid, n, due) => { expect(addAtoBusinessDays(paid, n)).toBe(due); if (n === 7) expect(superDueDate(paid).due).toBe(due) })
  it('a new person’s first pay, then two more: the second takes the later date, the third is past it', () => {
    const pays = superPays([run(), run({ id: 'b', period_start: '2026-12-21', period_end: '2026-12-27', approved_on: '2026-12-28' }), run({ id: 'c', period_start: '2027-01-11', period_end: '2027-01-17', approved_on: '2027-01-18' })], STARTS, '2026-12-21', FUNDS)
    expect(pays.map(p => p.who.map(w => w.due))).toEqual([['2027-01-28', '2027-01-28'], ['2027-01-07', '2027-01-21'], ['2027-01-04', '2027-01-21']])
  })
  it('says so when a state has not published its holidays, and only then', () => {
    expect(atoHolidaysUnknown('2028-02-01', '2028-02-10')).toBe(true); expect(atoHolidaysUnknown('2026-12-21', '2027-01-04')).toBe(false)
    expect(atoHolidaysUnknown('2027-12-29', '2028-01-03')).toBe(false)   // 3 January 2028 is a known holiday in Victoria, so nothing is unknown
    expect(atoHolidaysUnknown('2027-09-13', '2027-09-17')).toBe(true)    // the Friday before the Grand Final may be this one
    expect(one('2028-02-01', { approved_on: '2028-02-01', period_start: '2028-01-24', period_end: '2028-01-30' }).holidays_unknown).toBe(true); expect(one('2026-12-22').holidays_unknown).toBe(false)
  })
})

describe('marks for some people', () => {
  const K = ['Kit Lane', 'Mia Tran']
  it('sit beside the other notes; everybody marked is the plain line the live page writes', () => {
    const a = withPeopleSent('2 timesheets were left out\nMarked as paid on 2026-12-21', K, ['Kit Lane'], '2026-12-22')
    expect(a.split('\n')).toEqual(['2 timesheets were left out', 'Marked as paid on 2026-12-21', 'Super sent on 2026-12-22 for: Kit Lane']); expect(superSentOn(a)).toBeNull()   // code that knows only the plain line: not sent
    const b = withPeopleSent(a, K, ['Mia Tran'], '2026-12-29'); expect(b.split('\n').slice(2)).toEqual(['Super sent on 2026-12-29', 'Super sent on 2026-12-22 for: Kit Lane'])
    expect([...sentPeople(b, K)]).toEqual([['Kit Lane', '2026-12-22'], ['Mia Tran', '2026-12-29']])
    expect(withPeopleSent(null, K, K, '2026-12-22')).toBe('Super sent on 2026-12-22'); expect([...sentPeople(withPeopleSent('Super sent on 2026-12-22', K, ['Mia Tran'], null), K)]).toEqual([['Kit Lane', '2026-12-22']])
    expect(notesToShow(b)).toBe('2 timesheets were left out'); expect(paidOn(b)).toBe('2026-12-21'); expect([...sentPeople(withPaid(b, '2026-12-23'), K)]).toHaveLength(2); expect(withPeopleSent(b, K, K, null)).toBe('2 timesheets were left out\nMarked as paid on 2026-12-21')
  })
  it('two people with one name are two people, and a name cannot break the line', () => { expect(superKeys([{ staff_name: 'Jo Lee' }, { staff_name: 'Jo  Lee' }, { staff_name: 'A; B\nC' }, { staff_name: '' }])).toEqual(['Jo Lee', 'Jo Lee (2)', 'A B C', 'No name']) })
  it('the pay stays open for whoever is left, with their own amount and date, and names who has no fund', () => {
    expect(one('2026-12-22')).toMatchObject({ cents: 4800, unsent_cents: 4800, due: '2027-01-04', no_fund: ['Mia Tran'], later: [{ name: 'Mia Tran', cents: 1200, due: '2027-01-21' }] })
    expect(one('2027-01-05', { notes: withPeopleSent(null, K, ['Kit Lane'], '2026-12-29') })).toMatchObject({ state: 'ok', sent_on: null, unsent_cents: 1200, due: '2027-01-21', later: [] })
    expect(one('2027-01-05', { notes: withPeopleSent(null, K, ['Mia Tran'], '2026-12-29') })).toMatchObject({ state: 'late', unsent_cents: 3600, due: '2027-01-04', no_fund: [] })
    // Everybody sent on 5 January: a day late for Kit, in time for Mia.
    expect(one('2027-01-06', { notes: 'Super sent on 2027-01-05' })).toMatchObject({ state: 'sent_late', unsent_cents: 0, no_fund: [] }); expect(one('2027-01-06', { notes: withPeopleSent('Super sent on 2027-01-05', K, ['Kit Lane'], '2027-01-04') })).toMatchObject({ state: 'sent', sent_on: '2027-01-05' })
  })
})

it('what to keep aside: each person at their own rate, rounded up, unknown pay named and not counted', () => {
  // Kit 100.01 at 12% = 12.0012, kept as 12.01. Mia 50.00 at 13% = 6.50. Kit still to come: 80.00 at 12% = 9.60.
  const rate = (id: string | null) => (id === MIA ? 13 : 12), w = (id: string | null, name: string, cents: number | null) => ({ staff_member_id: id, name, cents })
  expect(superAside(4800, 700, [w(KIT, 'Kit', 6001), w(KIT, 'Kit', 4000), w(MIA, 'Mia', 5000), w(null, 'Al', null)], [w(KIT, 'Kit', 8000), w(null, 'Al', null)], rate)).toEqual({ owed_cents: 4800, draft_cents: 700, worked_cents: 1201 + 650, rostered_cents: 960, total_cents: 4800 + 700 + 1851 + 960, unknown: ['Al'] })
})

const call = async (f: unknown, body?: J) => (f as (r: Request) => Promise<Response>)(new Request('http://t/x', { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }))
const mark = (sent_on: string | null, people?: string[], run_id = R1) => call(POST, { run_id, sent_on, ...(people ? { people } : {}) })
const at = (iso: string) => vi.setSystemTime(new Date(iso))
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] }); at('2026-12-22T01:00:00Z'); vi.spyOn(console, 'error').mockImplementation(() => {}); h.shifts = []; h.pay = {}; h.made = []
  const m = (id: string, first: string, last: string, start: string, hr: J, rate = 12, pay: number | null = 3000) => ({ id, business_id: 'b1', user_id: null, first_name: first, last_name: last, status: 'active', employment_type: 'casual', pay_type: 'hourly', pay_rate_cents: pay, superannuation_rate: rate, start_date: start, custom_fields: { hr } })
  const r = (id: string, from: string, to: string, status: string, approved: string | null, l: unknown[]) => ({ id, business_id: 'b1', period_start: from, period_end: to, status, approved_at: approved, line_items: l, notes: null, updated_at: 'v1' })
  reset({
    businesses: [{ id: 'b1', user_id: 'u-owner', is_active: true, name: 'Shop', timezone: 'Australia/Melbourne' }],
    staff_members: [m(KIT, 'Kit', 'Lane', '2026-01-05', { super_fund: { name: 'Good Super', usi: 'GS1', member_number: '9' } }), m(MIA, 'Mia', 'Tran', '2026-12-16', {}, 13), { ...m('p', 'Pat', 'Ng', '2026-01-01', {}, 12, null), user_id: 'u-pat' }],
    payroll_runs: [
      r(R1, '2026-12-14', '2026-12-20', 'approved', '2026-12-21T03:00:00Z', [line(KIT, 'Kit Lane', 3600, { timesheet_ids: ['t1'] }), line(MIA, 'Mia Tran', 1200)]),
      r(R2, '2026-12-21', '2026-12-27', 'draft', null, [line(KIT, 'Kit Lane', 700, { timesheet_ids: ['t2'] })]),
      r('x', '2026-12-07', '2026-12-13', 'cancelled', null, [line(KIT, 'Kit Lane', 9999)]),
    ],
    pos_timesheets: [], pos_rosters: [], audit_logs: [], agent_settings: [], aria_autopilot_actions: [],
  })
})

describe('on the server', () => {
  it('keep aside: owed, draft, worked on no run, and what is still to come; nothing twice', async () => {
    const t = (id: string, who: string, cents: number | null, out = true) => ({ id, business_id: 'b1', staff_member_id: who, clock_in: out ? '2026-12-21T22:00:00Z' : '2026-12-21T23:00:00Z', clock_out: out ? '2026-12-22T00:00:00Z' : null, hours_worked: out ? 2 : null, total_pay_cents: cents })
    rowsOf('pos_timesheets').push(t('t1', KIT, 90000), t('t2', KIT, 90000), t('t3', MIA, 10000), t('t4', 'p', null), t('t5', KIT, null, false))
    // Midday on 22 December in Melbourne: s1 is over, Kit is on s2 now, s3 is still to come, s4 was turned down, and Mia never clocked in for s5.
    h.shifts = ([['s1', KIT, '2026-12-22T06:00', '2026-12-22T09:00'], ['s2', KIT, '2026-12-22T10:00', '2026-12-22T15:00'], ['s3', MIA, '2026-12-23T10:00', '2026-12-23T15:00'], ['s4', MIA, '2026-12-24T10:00', '2026-12-24T15:00', 'x'], ['s5', MIA, '2026-12-22T10:00', '2026-12-22T15:00']] as string[][]).map(([id, who, a, b, no]) => ({ id, staff_member_id: who, staff_name: who === KIT ? 'Kit Lane' : 'Mia Tran', start_time: a + ':00', end_time: b + ':00', break_minutes: 0, role: null, declined_at: no ?? null }))
    h.pay = { s1: 7777, s2: 15000, s3: 20000, s4: 7777, s5: 7777 }
    const v = await (await call(GET)).json() as J
    // 48.00 owed + 7.00 on the draft + t3 100.00 at Mia’s 13% + Kit 150.00 at 12% and Mia 200.00 at 13% still to come. Pat has no pay rate.
    expect(v.aside).toEqual({ owed_cents: 4800, draft_cents: 700, worked_cents: 1300, rostered_cents: 1800 + 2600, total_cents: 11200, unknown: ['Pat Ng'] }); expect(v.week_to).toBe('2026-12-27')
    expect(v.pays[0]).toMatchObject({ run_id: R1, no_fund: ['Mia Tran'], who: [{ fund: 'Good Super' }, { fund: null }] }); expect(JSON.stringify(v)).not.toContain('member_number')
  })
  it('marks one person, then the rest, and takes one back; a wrong name or a stranger changes nothing', async () => {
    const was = JSON.stringify(rowsOf('payroll_runs')); expect((await mark('2026-12-22', ['Nobody'])).status).toBe(400); expect((await mark('2026-12-22', [])).status).toBe(400)
    state.user = { id: 'u-pat' }; expect((await mark('2026-12-22')).status).toBeGreaterThanOrEqual(400); expect((await call(GET)).status).toBeGreaterThanOrEqual(400); state.user = { id: 'u-owner' }; expect(JSON.stringify(rowsOf('payroll_runs'))).toBe(was)
    expect((await mark('2026-12-22', ['Kit Lane'])).status).toBe(200); expect((await loadSuperPays('b1')).pays[0]).toMatchObject({ unsent_cents: 1200, due: '2027-01-21' })
    at('2026-12-23T01:00:00Z'); expect((await mark('2026-12-23')).status).toBe(200); expect(rowsOf('payroll_runs')[0].notes).toBe('Super sent on 2026-12-23\nSuper sent on 2026-12-22 for: Kit Lane'); expect((await loadSuper('b1')).owed_cents).toBe(0)
    expect((await mark('2026-12-21')).status).toBe(200); expect(rowsOf('payroll_runs')[0].notes).toBe('Super sent on 2026-12-21')   // all sent already: Change moves everybody
    expect((await mark(null, ['Kit Lane'])).status).toBe(200); expect((await loadSuper('b1')).owed_cents).toBe(3600)
    expect((await mark(null)).status).toBe(200); expect((await loadSuper('b1')).owed_cents).toBe(4800)
  })
  it('the super file has each person’s own last day and the day they were marked, in a new last column', async () => {
    await mark('2026-12-22', ['Kit Lane']); const who = (await loadSuperPays('b1')).pays[0].who, lines = run().line_items as PayrollLineItem[]
    const p = (id: string, fund: J | null) => ({ staff_member_id: id, employment_type: null, date_of_birth: null, start_date: null, tfn_on_file: true, fund: fund as never })
    const csv = superCsv({ id: R1, period_start: '2026-12-14', period_end: '2026-12-20', paid_on: '2026-12-21' }, lines, { name: 'Shop', abn: '1' }, { [KIT]: p(KIT, { name: 'Good Super', usi: 'GS1', member_number: '9' }), [MIA]: p(MIA, null) }, who).split('\n')
    expect(csv[0]).toContain('"Must reach the fund by","Problem","Marked as sent on"'); expect(csv[1]).toContain('"2026-12-21","36.00","2027-01-04","","2026-12-22"'); expect(csv[2]).toContain('"12.00","2027-01-21","No super fund recorded",""')
  })
  it('one reminder a pay, even when its date moves after the first one', async () => {
    at('2026-12-30T01:00:00Z'); expect(await remindSuper('b1')).toBe(1); expect(h.made[0]).toMatchObject({ amount_cents: 4800, title: 'Send super for 14 December to 20 December: due by 4 January' })
    await mark('2026-12-30', ['Kit Lane']); at('2027-01-19T01:00:00Z'); expect((await loadSuperPays('b1')).pays[0]).toMatchObject({ state: 'soon', due: '2027-01-21' }); expect(await remindSuper('b1')).toBe(0)
    rowsOf('aria_autopilot_actions').length = 0; expect(await remindSuper('b1')).toBe(1); expect(h.made[1]).toMatchObject({ amount_cents: 1200 }); expect(String(h.made[1].subtitle)).toContain('$12.00 for 1 person')
  })
  it('a list of reminders that cannot be read sends nothing', async () => { at('2027-01-05T01:00:00Z'); state.fail = t => (t === 'aria_autopilot_actions' ? 'down' : null); await expect(remindSuper('b1')).rejects.toThrow(/down/); expect(h.made).toHaveLength(0); state.fail = null })
})

it('"Needs you": one row for the late pays and one for those nearly due, each with the oldest date', () => {
  const x = (run_id: string, s: string, due: string, unsent_cents = 100) => ({ run_id, state: s, due, unsent_cents, pay_day: '2026-12-01' }) as never
  expect(superRows([x('a', 'late', '2026-12-20'), x('b', 'late', '2026-12-10', 250), x('c', 'soon', '2026-12-30'), x('d', 'ok', '2027-01-04'), x('e', 'sent', '2026-12-01')])).toEqual({ late: { run_id: 'b', runs: 2, cents: 350, due: '2026-12-10', pay_day: '2026-12-01' }, soon: { run_id: 'c', runs: 1, cents: 100, due: '2026-12-30', pay_day: '2026-12-01' } })
  expect(superRows([])).toEqual({ late: null, soon: null })
})
