import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * TEAM-8 (bars 15 and 16) — a person's own weeks are the manager's timecard; "these hours are right" and "something is wrong", through the real
 * routes against the database that refuses what the live one does.
 *
 * MUTATION CHECKS (each run, each went red; list in reports/team8/leave.md): H1 own week not from the card · H2 the manager's clock doubts sent to the phone ·
 * H3 a week still running confirmed · H4 a claim does not reach the exceptions · H5 a claim changes an approved timesheet's place in the list · H6 the
 * overnight rule approves over a claim · H6b the same, checked again just before it saves · H7 a changed day leaves the rest confirmed · H8 someone else's timesheet claimed · H9 the person not told ·
 * H10 a claim keeps the confirmation · H11 a missing day never settles · H12 a correction leaves the claim waiting · H13 a manager answers their own ·
 * H14 removing an entry leaves the week confirmed · H15 a change told to everyone.
 */
vi.mock('@/lib/supabase-admin', async () => ({ supabaseAdmin: (await import('./team3-fake-db')).fakeDb }))
vi.mock('@/lib/supabase-server', async () => { const { fakeDb } = await import('./team3-fake-db'); return { createServerSupabaseClient: () => fakeDb } })
vi.mock('@/lib/auth/get-bid', async () => { const { state } = await import('./team3-fake-db'); return { getBid: async () => (state.user?.id === 'u-owner' ? 'b1' : null) } })
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Melbourne' }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, f: unknown) => f, withBusinessContext: (_n: string, f: unknown) => f }))
const told = vi.hoisted(() => vi.fn(async () => undefined))
vi.mock('./notices-store', () => ({ noticeNow: told, syncNotices: async () => ({}) }))

import { claimsOn, NO_RECORD } from './hours-claims'
import { hoursChanges } from './hours-changes'
import { ownerDrafts, staffDrafts, type Facts } from './notices'
import type { EditRow } from './timesheet-edits'
import { loadTimecard } from './timesheet-card-load'
import { saveTeamRules } from './team-rules'
import { runAutoApprove } from './timesheet-auto'
import { reset, rowsOf, state } from './team3-fake-db'
import { GET as mine } from '@/app/api/staff/portal/timesheets/route'
import { POST as confirm } from '@/app/api/staff/portal/timesheets/confirm/route'
import { POST as wrong } from '@/app/api/staff/portal/timesheets/wrong/route'
import { GET as review } from '@/app/api/staff/timesheets/review/route'
import { DELETE as remove, PATCH as change } from '@/app/api/staff/timesheets/[id]/route'
import { POST as keep } from '@/app/api/staff/timesheets/[id]/keep/route'
import { POST as add } from '@/app/api/staff/timesheets/route'
import { makeCorrection } from './payroll-corrections'

type J = Record<string, any>
const uid = (n: number) => `00000000-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`, KIT = uid(1), MIA = uid(2), LEE = uid(3), MON = uid(51), TUE = uid(52), MIAS = uid(53), LEES = uid(54), LAST = uid(55)
const call = async (f: unknown, method: string, body?: J, url = 'http://t/x', ctx?: unknown) => { const r = await (f as (r: Request, c?: unknown) => Promise<Response>)(new Request(url, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }), ctx); return { status: r.status, j: await r.json() as J } }
const as = (u: string) => { state.user = { id: u } }, at = (id: string) => ({ params: { id } }), sheet = (id: string) => rowsOf('pos_timesheets').find(r => r.id === id) as J
// February in Melbourne is UTC+11: 09:00 is 22:00 the day before.
const ts = (id: string, who: string, name: string, d: string, inn = '09:00', out: string | null = '17:00', x: J = {}) => ({ id, business_id: 'b1', staff_member_id: who, staff_name: name, clock_in: new Date(`${d}T${inn}:00+11:00`).toISOString(), clock_out: out ? new Date(`${d}T${out}:00+11:00`).toISOString() : null, break_minutes: 30, break_type: 'unpaid', hours_worked: null, pay_rate_cents: 3000, approved: false, approved_at: null, status: 'pending', allowances: [], staff_confirmed_at: null, payroll_run_id: null, updated_at: 'v1', outlet_id: 'o1', ...x })
const shift = (id: string, who: string, d: string) => ({ id, staff_member_id: who, staff_name: 'x', staff_color: '#111', outlet_id: 'o1', area_id: null, area_name: null, role: 'x', start_time: `${d}T09:00:00`, end_time: `${d}T17:00:00`, break_minutes: 30, hours: 7.5, cost_cents: 1, notes: null, ai_generated: false, confirmed_by_staff: false, status: 'scheduled' })
const WEEK = '2027-02-01', saw = (d: string) => ({ day: `2027-02-0${d}` })
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2027-02-10T01:00:00Z')); told.mockClear(); vi.spyOn(console, 'error').mockImplementation(() => {})
  const m = (id: string, first: string, user: string, hr: J = {}) => ({ id, business_id: 'b1', user_id: user, portal_enabled: true, first_name: first, last_name: 'Lane', status: 'active', employment_type: 'full_time', pay_type: 'hourly', pay_rate_cents: 3000, pay_frequency: 'weekly', position: 'x', start_date: '2026-01-05', custom_fields: { hr } })
  reset({
    businesses: [{ id: 'b1', user_id: 'u-owner', is_active: true, name: 'Shop', abn: '1', industry: 'liquor store', business_state: 'VIC', timezone: 'Australia/Melbourne', created_at: '2026-01-01T00:00:00Z' }], pos_outlets: [{ id: 'o1', business_id: 'b1', name: 'Main', is_default: true, is_active: true }],
    staff_members: [m(KIT, 'Kit', 'u-kit'), m(MIA, 'Mia', 'u-mia'), m(LEE, 'Lee', 'u-lee', { permissions: ['approve_timesheets'] })],
    pos_rosters: [{ id: uid(11), business_id: 'b1', outlet_id: 'o1', week_start: WEEK, status: 'published', published: true, updated_at: 'v1', shifts: [shift('k1', KIT, '2027-02-01'), shift('k2', KIT, '2027-02-02'), shift('k3', KIT, '2027-02-03'), shift('m1', MIA, '2027-02-01'), shift('l1', LEE, '2027-02-01')] }],
    pos_timesheets: [ts(MON, KIT, 'Kit Lane', '2027-02-01'), ts(TUE, KIT, 'Kit Lane', '2027-02-02', '09:00', '19:15'), ts(MIAS, MIA, 'Mia Lane', '2027-02-01'), ts(LEES, LEE, 'Lee Lane', '2027-02-01'), ts(LAST, KIT, 'Kit Lane', '2027-02-08')],
    staff_leave: [], staff_leave_balances: [], staff_availability: [], staff_shifts: [], payroll_runs: [], payroll_line_items: [], shift_swaps: [], audit_logs: [], agent_settings: [], staff_documents: [], pay_corrections: [], pay_periods: [], timesheet_edits: [],
  })
  as('u-kit')
})
const weeks = async () => (await call(mine, 'GET', undefined, 'http://t/x?weeks=4&cards=1')).j, week = async () => (await weeks()).weeks.find((w: J) => w.from === WEEK) as J
const say = (x: J = {}) => call(wrong, 'POST', { ...saw('1'), start: '08:30', finish: '17:00', break_minutes: 30, why: 'I opened up', ...x })
const seen = async () => (await call(review, 'GET', undefined, `http://t/x?week_start=${WEEK}`)).j, issue = (r: J, id: string) => (r.sheets as J[]).find(s => s.id === id)!.issues.filter((i: J) => i.kind === 'wrong') as J[]

describe('my own weeks', () => {
  it('are the manager’s timecard, to the cent: rostered, in, out, break, paid hours, pay type and totals', async () => {
    const w = await week(), card = (await loadTimecard('b1', KIT, WEEK))!
    expect(w.total_hours).toBe(card.total_hours); expect(w.pay_cents).toBe(card.pay_cents); expect(w.total_hours).toBe(17.25); expect(w.totals.map((l: J) => [l.type, l.hours, l.pay_cents])).toEqual(card.totals.map(l => [l.type, l.hours, l.pay_cents]))
    expect(w.days[0]).toMatchObject({ rostered: [{ start: '09:00', end: '17:00', break_min: 30 }], sheets: [{ in: '09:00', out: '17:00', break_min: 30, hours: 7.5 }], total_hours: 7.5 }); expect(w.days[0].lines[0].type).toBe('ordinary')
    expect(w.days[1].lines.map((l: J) => l.type)).toEqual(card.days[1].lines.map(l => l.type)); expect(w.days[2]).toMatchObject({ sheets: [], rostered: [{ start: '09:00' }] })
  })
  it('leave out what is only for the manager, and an installed phone gets what it always got', async () => {
    const j = await weeks(), text = JSON.stringify(j.weeks); for (const s of ['Mia', 'locked_why', 'issues', 'clean_ids', '"next"']) expect(text).not.toContain(s)
    const old = (await call(mine, 'GET', undefined, 'http://t/x?weeks=4')).j; expect(old.weeks).toBeUndefined(); expect(Object.keys(old).sort()).toEqual(['questions', 'timesheets', 'timezone', 'totalHours'])
  })
  it('a read that fails is never an empty week', async () => { state.fail = (t, op) => (t === 'pos_rosters' && op === 'select' ? 'timeout' : null); const r = await call(mine, 'GET', undefined, 'http://t/x?weeks=4&cards=1').catch(() => ({ status: 500, j: {} as J })); expect(r.status).toBe(500); expect(r.j.weeks).toBeUndefined() })
})

describe('these hours are right', () => {
  it('only once the week has ended', async () => {
    const now = await call(confirm, 'POST', { week_start: '2027-02-08' }); expect(now.status).toBe(409); expect(now.j.error).toMatch(/has not finished yet/); expect(sheet(LAST).staff_confirmed_at).toBeNull()
    expect((await call(confirm, 'POST', { week_start: WEEK })).status).toBe(200); expect(await week()).toMatchObject({ confirmed: true, can_confirm: false }); expect(sheet(MIAS).staff_confirmed_at).toBeNull()
  })
  it('a manager’s change takes it off the whole week, keeps old, new, who and why, and the person is told', async () => {
    await call(confirm, 'POST', { week_start: WEEK }); as('u-owner'); expect((await call(change, 'PATCH', { clock_out: '2027-02-02T18:00:00', reason: 'Closed at six' }, undefined, at(TUE))).status).toBe(200)
    expect(sheet(MON).staff_confirmed_at).toBeNull(); expect(sheet(TUE).staff_confirmed_at).toBeNull(); expect(told).toHaveBeenCalled()
    as('u-kit'); const w = await week(); expect(w).toMatchObject({ confirmed: false, can_confirm: true }); expect(w.history[0]).toMatchObject({ day: '2027-02-02' }); expect(w.history[0].text).toMatch(/^The owner changed finish 19:15 to 18:00 on .* Why: Closed at six$/)
    const n = hoursChanges(rowsOf('pos_timesheets') as never, rowsOf('timesheet_edits') as never, 'Australia/Melbourne'); expect(n).toHaveLength(1); expect(n[0]).toMatchObject({ staff_member_id: KIT, day: '2027-02-02' }); expect(n[0].text).toContain('finish 19:15 to 18:00')
  })
  it('an approval alone changes no hours, so it stays', async () => { await call(confirm, 'POST', { week_start: WEEK }); as('u-owner'); await call(change, 'PATCH', { approved: true }, undefined, at(MON)); expect(sheet(MON).staff_confirmed_at).not.toBeNull(); expect(sheet(TUE).staff_confirmed_at).not.toBeNull() })
  it('an entry removed takes it off what is left', async () => {
    await call(confirm, 'POST', { week_start: WEEK }); as('u-owner'); state.may_delete = ['pos_timesheets']; expect((await call(remove, 'DELETE', undefined, undefined, at(TUE))).status).toBe(200); expect(sheet(MON).staff_confirmed_at).toBeNull()
    const n = hoursChanges(rowsOf('pos_timesheets') as never, rowsOf('timesheet_edits') as never, 'Australia/Melbourne'); expect(n[0].text).toContain('removed this entry: 09:00 to 19:15, 30 min break')
  })
})

describe('something is wrong', () => {
  it('lands in the manager’s exceptions with the day, the right times and why, holds the timesheet, and changes no hours', async () => {
    as('u-owner'); expect((await seen()).clean).toContain(MON); as('u-kit'); await call(confirm, 'POST', { week_start: WEEK })
    expect((await say()).status).toBe(200); expect(told).toHaveBeenCalled(); expect(sheet(MON)).toMatchObject({ staff_confirmed_at: null, approved: false }); expect(sheet(TUE).staff_confirmed_at).toBeNull()
    as('u-owner'); const r = await seen(); expect(r.look).toContain(MON); expect(r.clean).not.toContain(MON); expect(issue(r, MON)[0].text).toBe('They say this is wrong. It should be: start 08:30. Why: “I opened up”')
    as('u-kit'); const w = await week(); expect(w.total_hours).toBe(17.25); expect(w.claims).toMatchObject([{ day: '2027-02-01', state: 'waiting', why: 'I opened up' }])
  })
  it('is only ever about their own', async () => { const hers = await say({ sheet_id: MIAS }); expect(hers.status).toBe(404); expect(hers).toEqual(await say({ sheet_id: uid(99) })); as('u-mia'); expect((await say({ sheet_id: MON })).status).toBe(404); expect(sheet(MON).allowances).toEqual([]); expect(sheet(MIAS).allowances).toEqual([]) })
  it('checks what is sent, in words', async () => {
    for (const [x, why] of [[{ day: '2027-02-30x' }, /Pick the day/], [{ start: '25:00' }, /could not be read/], [{ why: ' ' }, /few words/], [{ day: '2027-02-12' }, /not happened yet/], [{ day: '2026-10-01' }, /12 weeks/], [{ break_minutes: 999 }, /0 to 480/], [{ ...saw('3'), finish: '' }, /started and the time you finished/]] as const) { const r = await say(x); expect(r.status).toBe(400); expect(r.j.error).toMatch(why) }
    const none = await say({ day: '2027-01-20' }); expect(none.status).toBe(409); expect(none.j.error).toBe(NO_RECORD); expect(sheet(MON).allowances).toEqual([])
  })
  it('the manager fixes it, and it stops waiting', async () => {
    await say(); vi.setSystemTime(new Date('2027-02-10T02:00:00Z')); as('u-owner'); await call(change, 'PATCH', { clock_in: '2027-02-01T08:30:00', reason: 'Kit opened' }, undefined, at(MON)); expect(issue(await seen(), MON)).toEqual([]); as('u-kit'); expect((await week()).claims).toMatchObject([{ state: 'changed' }])
  })
  it('or keeps the hours, with a reason the person reads', async () => {
    await say(); as('u-owner'); expect((await call(keep, 'POST', { reason: ' ' }, undefined, at(MON))).status).toBe(409); expect((await call(keep, 'POST', { reason: 'The alarm log says nine' }, undefined, at(MON))).status).toBe(200); expect(issue(await seen(), MON)).toEqual([])
    as('u-kit'); expect((await week()).claims).toMatchObject([{ state: 'kept', answer: 'The alarm log says nine' }]); expect(hoursChanges(rowsOf('pos_timesheets') as never, [], 'Australia/Melbourne')[0].text).toBe('The owner looked and kept your hours as they were: “The alarm log says nine”')
  })
  it('a manager cannot answer about their own hours', async () => { as('u-lee'); await say(); expect(claimsOn(sheet(LEES) as never)).toHaveLength(1); expect((await call(keep, 'POST', { reason: 'I say so' }, undefined, at(LEES))).status).toBe(403) })
  it('about hours already approved, still reaches the manager', async () => {
    Object.assign(sheet(MON), { approved: true, approved_at: '2027-02-08T00:00:00Z', status: 'approved' }); await say(); as('u-owner'); expect((await seen()).look).toContain(MON)
  })
  it('a missing day goes in too, and is settled when the day is added', async () => {
    expect((await say({ ...saw('3'), start: '09:00', finish: '17:00', why: 'The clock was down' })).status).toBe(200); as('u-owner'); expect(issue(await seen(), MON)[0].text).toBe('They say Wed, 3 Feb is missing: start 09:00, finish 17:00, break 30 min. Why: “The clock was down”')
    expect((await call(add, 'POST', { staff_member_id: KIT, clock_in: '2027-02-03T09:00:00', clock_out: '2027-02-03T17:00:00', break_minutes: 30, reason: 'Clock was down' })).status).toBe(201); expect(issue(await seen(), MON)).toEqual([]); as('u-kit'); expect((await week()).claims).toMatchObject([{ state: 'changed' }])
  })
  it('the overnight rule does not approve over it', async () => {
await saveTeamRules('b1', { timesheet_auto_approve: true, timesheet_tolerance_min: 10 })
    await say(); await runAutoApprove('b1'); expect(sheet(MIAS).approved).toBe(true); expect(sheet(MON).approved).toBe(false)
  })
  it('nor when it was sent while the rule was running', async () => {
    await saveTeamRules('b1', { timesheet_auto_approve: true, timesheet_tolerance_min: 10 }); let n = 0
    state.fail = (t, op) => { if (t === 'pos_timesheets' && op === 'select' && ++n === 2) sheet(MON).allowances = [{ type: 'wrong', at: '2027-02-10T00:59:00Z', day: '2027-02-01', says: {}, why: 'Left early' }]; return null }
    await runAutoApprove('b1'); expect(sheet(MIAS).approved).toBe(true); expect(sheet(MON).approved).toBe(false)
  })
  it('a correction to a closed week settles it, takes the confirmation off and is told', async () => {
    await say(); rowsOf('pay_periods').push({ id: uid(70), business_id: 'b1', outlet_id: null, period_start: WEEK, period_end: '2027-02-07', status: 'closed', closed_at: '2027-02-09T00:00:00Z' })
    const r = await makeCorrection('b1', { staffId: KIT, day: '2027-02-01', sheetId: MON, in: '08:30', out: '17:00', reason: 'Kit opened', by: 'u-owner' }); expect(r).toMatchObject({ correction: { day: '2027-02-01' } })
    expect(claimsOn(sheet(MON) as never)[0].state).toBe('changed'); expect(hoursChanges([], rowsOf('timesheet_edits') as unknown as EditRow[], 'Australia/Melbourne')[0].text).toBe('The owner corrected these hours after the week was closed: 09:00 to 17:00, break 30 min is now 08:30 to 17:00, break 30 min. Why: Kit opened')
  })
  it('saying the week is right after all takes it back', async () => { await say(); vi.setSystemTime(new Date('2027-02-10T02:00:00Z')); expect((await call(confirm, 'POST', { week_start: WEEK })).status).toBe(200); expect(claimsOn(sheet(MON) as never)[0].state).toBe('withdrawn'); as('u-owner'); expect(issue(await seen(), MON)).toEqual([]) })
})

it('the notices: the owner is told what they say, the person is told what was done, nobody else is told either', () => {
  const at = '2027-02-10T00:30:00Z', f = { now: new Date('2027-02-10T01:00:00Z'), tz: 'Australia/Melbourne', today: '2027-02-10', weeks: [], shifts: [], open: [], requests: [], leave: [], papers: [], news: [], messages: [], queries: [], bank: [], people: [{ id: KIT, first: 'Kit', last: 'Lane' }, { id: MIA, first: 'Mia', last: 'Lane' }],
    hours: [{ staff_member_id: KIT, key: 'x|1', at, day: '2027-02-02', text: 'The owner changed finish 19:15 to 18:00.' }], claims: [{ staff_member_id: KIT, sheet_id: MON, at, day: '2027-02-01', text: 'They say this is wrong.' }] } as unknown as Facts
  expect(ownerDrafts(f)).toMatchObject([{ kind: 'o_hours', from: KIT, body: 'Kit Lane, Mon 1 Feb: They say this is wrong.' }]); expect(staffDrafts(f, KIT, new Map())).toMatchObject([{ kind: 'hours', key: 'hours|x|1', body: 'Tue 2 Feb: The owner changed finish 7:15 pm to 6 pm.' }]); expect(staffDrafts(f, MIA, new Map())).toEqual([])
})

it('one change is told once, though the sheet and its history both hold it (the leave and shifts lanes joined)', () => {
  const at = '2027-02-02T10:00:00.000Z', f = { now: new Date('2027-02-02T11:00:00Z'), tz: 'Australia/Melbourne', today: '2027-02-02', weeks: [], shifts: [], open: [], requests: [], free: {}, leave: [], papers: [], news: [], messages: [], staff: [{ id: KIT, first: 'Kit', last: 'Lane' }], queries: [], bank: [], claims: [],
    hours: [{ staff_member_id: KIT, key: `${MON}|${at}`, at, day: '2027-02-01', text: 'The owner changed finish 19:15 to 18:00.' }, { staff_member_id: KIT, key: `${MON}|gone`, at, day: '2027-02-01', text: 'The owner removed this entry.' }],
    edits: [{ sheet_id: MON, staff_member_id: KIT, at, day: '2027-02-01', was: { in: '09:00', out: '19:15', break_minutes: 30 }, now: { in: '09:00', out: '18:00', break_minutes: 30 }, why: null }] } as unknown as Facts
  const n = staffDrafts(f, KIT, new Map()).filter(x => x.kind === 'hours'); expect(n).toHaveLength(2); expect(n[0].body).toContain('7:15 pm to 6 pm'); expect(n[1].body).toContain('removed this entry')
})
