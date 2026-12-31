import { beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
/**
 * TEAM-5 — the roster that builds itself. The pure half (who, when, why) and the run (which day, which week, when it holds back).
 * MUTATION CHECKS are listed in docs/aria/RUN-TEAM-5B.md; every one was run and went red. No text or email leaves this file.
 */
const sms = vi.fn(async (_to: string, _m: string) => ({ ok: true }))
vi.mock('@/lib/supabase-admin', async () => ({ supabaseAdmin: (await import('./team3-fake-db')).fakeDb }))
vi.mock('@/lib/supabase-server', async () => { const { fakeDb } = await import('./team3-fake-db'); return { createServerSupabaseClient: () => fakeDb } })
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Melbourne' }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, f: unknown) => f }))
vi.mock('./notices-store', () => ({ syncNotices: async () => ({}) }))
vi.mock('@/lib/clicksend', () => ({ sendSMS: (a: string, b: string) => sms(a, b) }))
import { reset, rowsOf, state } from './team3-fake-db'
import { dowOf, normaliseAuto, noticed, whyOf, type SlimShift } from './auto-roster'
import { loadAuto } from './auto-roster-store'
import { runAutoRosters } from './auto-roster-run'
import { ownShifts } from './portal'
import { scheduleWeek, type ScheduleInput } from './scheduler'
import { GET, POST } from '@/app/api/staff/roster/auto/route'
import { GET as roster, POST as saveRoster } from '@/app/api/staff/roster/route'
import { hydrateShiftCosts, type ShiftEntry } from './roster'
import { loginWords } from '@/components/staff/login-words'

type J = Record<string, any>
const WEEK = '2027-02-01'   // a Monday
const person = (id: string, x: J = {}) => ({ id, name: id[0].toUpperCase() + id.slice(1) + ' Lee', position: 'Barista', employment_type: 'casual', ...x })
const hours = (a: string, z: string, shut: number[] = [0]) => [0, 1, 2, 3, 4, 5, 6].map(d => ({ day_of_week: d, open_time: a + ':00', close_time: z + ':00', is_closed: shut.includes(d) }))
const plan = (x: Partial<ScheduleInput> = {}) => { let n = 0; return scheduleWeek({ weekStart: WEEK, timezone: 'Australia/Melbourne', state: 'VIC', awards: ['restaurant'], staff: ['ana', 'ben', 'cas', 'dee'].map(i => person(i)), hours: hours('09:00', '15:00') as never, unavailable: [], leave: [], sales: { byDowHour: {}, tradedDays: {} }, newId: () => 'n' + ++n, ...x }) }
const on = (r: ReturnType<typeof plan>, day: string, at: string) => r.shifts.filter(s => s.start_time.slice(0, 10) === day && s.start_time.slice(11, 16) <= at && s.end_time.slice(11, 16) > at)
const total = (r: ReturnType<typeof plan>, id: string) => r.shifts.filter(s => s.staff_member_id === id).reduce((t, s) => t + s.hours, 0)
const last = (id: string, day: string, a: string, z: string) => ({ staff_member_id: id, start_time: `${day}T${a}:00`, end_time: `${day}T${z}:00`, break_minutes: 0 })

describe('jobs sales do not show', () => {
  const clean = { id: 'w', name: 'Cleaning', days: [1], from: '15:00', to: '16:00', people: 1, role: null }
  it('gets hours after closing, on its own day only, on top of the shop', () => {
    const r = plan({ works: [clean, { ...clean, id: 'd', name: 'Deliveries', days: [2], from: '10:00', to: '11:00' }] })
    expect(on(r, '2027-02-01', '15:30')).toHaveLength(1); expect(on(r, '2027-02-02', '15:30')).toHaveLength(0)
    expect(r.days[1].needs!.find(n => n.hour === 10)!.people).toBe(3); expect(r.days[1].needs!.find(n => n.hour === 12)!.people).toBe(2)
    expect(r.days[0]).toMatchObject({ open: '09:00', close: '15:00' }); expect(r.reasoning).toContain('Hours were added for Cleaning and Deliveries')
  })
  it('a closed day stays closed, and says the job was left out', () => { const r = plan({ works: [{ ...clean, days: [0] }] }); expect(r.shifts.some(s => s.start_time.startsWith('2027-02-07'))).toBe(false); expect(r.warnings.join(' ')).toContain('Cleaning on Sunday was left out') })
})
describe('steady hours first', () => {
  it('keeps last week’s days and times that still fit, and says so', () => {
    const r = plan({ steady: { last: [last('dee', '2027-01-25', '09:00', '14:00'), last('ana', '2027-01-26', '10:00', '15:00')] } })
    expect(r.shifts.find(s => s.staff_member_id === 'dee' && s.start_time === '2027-02-01T09:00:00')).toMatchObject({ end_time: '2027-02-01T14:00:00' }); expect(r.shifts.find(s => s.staff_member_id === 'ana' && s.start_time === '2027-02-02T10:00:00')!.why).toContain('same day and times last week')
    expect(r.reasoning).toContain('2 shifts kept from last week')
  })
  it('never over leave, a time they can’t work, or a day that is shut', () => {
    const r = plan({ steady: { last: [last('dee', '2027-01-25', '09:00', '14:00'), last('ana', '2027-01-26', '09:00', '14:00'), last('ben', '2027-01-31', '09:00', '14:00')] }, leave: [{ staff_id: 'dee', start_date: WEEK, end_date: WEEK, leave_type: 'annual', status: 'approved' }], unavailable: [{ staff_member_id: 'ana', day_of_week: 2, specific_date: null, unavailable_from: '09:00:00', unavailable_until: '11:00:00' }] })
    expect(r.shifts.some(s => s.why?.includes('last week'))).toBe(false); expect(r.reasoning).toContain('None of last week')
  })
  it('contracted hours are reached even in a quiet week, and a shortfall is said', () => {
    const r = plan({ staff: ['ana', 'ben', 'cas', 'dee'].map(i => person(i)), hours: hours('09:00', '13:00', [0, 3, 4, 5, 6]) as never, steady: { contract: { dee: 12 } } })
    expect(total(r, 'dee')).toBeGreaterThanOrEqual(8); expect(r.warnings.join(' ')).toContain('less than the 12 in their contract')
    const full = plan({ staff: ['ana', 'ben', 'cas', 'dee', 'eve', 'fay'].map(i => person(i)), steady: { contract: { fay: 30 } } })
    expect(total(full, 'fay')).toBeGreaterThanOrEqual(27.5); expect(full.shifts.filter(s => s.staff_member_id === 'fay').some(s => s.why?.includes('contracted'))).toBe(true)
  })
})
it('contracted hours are owed even when the shop is already covered', () => {
  const r = plan({ minCover: 1, steady: { contract: { ana: 15, ben: 15, cas: 15, dee: 15 } } })
  for (const id of ['ana', 'ben', 'cas', 'dee']) expect(total(r, id), id).toBeGreaterThanOrEqual(12)
  expect(r.shifts.filter(s => s.why?.includes('already covered then')).length).toBeGreaterThan(0)
})
describe('a reason for everything', () => {
  it('every shift says who and what for; every gap says who was looked at', () => {
    const r = plan({ staff: [person('ana'), person('ben')], sales: { byDowHour: { 5: { 12: 580 } }, tradedDays: { 5: 4 } }, unavailable: [{ staff_member_id: 'ben', day_of_week: 5, specific_date: null, unavailable_from: null, unavailable_until: null }] })
    expect(r.shifts.length).toBeGreaterThan(3); for (const s of r.shifts) expect(s.why, s.start_time).toMatch(/needed at \d\d:\d\d/)
    expect(r.shifts.find(s => s.start_time.startsWith('2027-02-05'))!.why).toContain('Ana is the only one free then. 4 people needed at 12:00 for sales of about $580 in that hour.')
    expect(r.gaps.find(g => g.date === '2027-02-05')!.why).toMatch(/short.*Ben: not available/)
    for (const g of r.gaps) expect(g.why).not.toMatch(/undefined|NaN|null/)
  })
  it('the reason goes when someone else is on it or the time moves', () => { const s = plan().shifts[0]; expect(whyOf(s)).toBeTruthy(); expect(whyOf({ ...s, staff_member_id: 'x' })).toBeNull(); expect(whyOf({ ...s, end_time: s.start_time.slice(0, 11) + '14:45:00' })).toBeNull() })
})
describe('what Aria noticed', () => {
  const s = (staff: string, day: string): SlimShift => ({ staff, name: staff === 'ben' ? 'Ben Lee' : 'Ana Lee', from: day + 'T09:00', to: day + 'T14:00' }), sats = ['2027-01-02', '2027-01-09', '2027-01-16', '2027-01-23']
  it('three weeks of the same change is a habit; two is not, and neither is half the time', () => {
    const took = sats.map(d => ({ drafted: [s('ben', d), s('ana', d)], final: [s('ana', d)] })), kept = sats.map(d => ({ drafted: [s('ben', d), s('ana', d)], final: [s('ben', d), s('ana', d)] }))
    expect(noticed(took.slice(0, 2))).toEqual([]); expect(noticed(took.slice(0, 3)).map(n => n.words)).toEqual(['You usually take Ben off Saturdays.', 'You usually take someone off Saturdays.']); expect(noticed([...took.slice(0, 3), ...kept])).toEqual([])
    const swap = sats.map(d => ({ drafted: [s('ben', d)], final: [s('ana', d)] })); expect(noticed(swap).map(n => n.words)).toEqual(['You usually take Ben off Saturdays.', 'You usually put Ana on for Saturdays.'])
  })
  it('is used in the draft, but never takes the shop under its minimum', () => {
    const sat = '2027-02-06', free = plan(); expect(free.shifts.length).toBeGreaterThan(0)
    const r = plan({ noticed: [{ kind: 'avoid', staff: 'ana', dow: 6 }, { kind: 'prefer', staff: 'dee', dow: 6 }, { kind: 'fewer', staff: null, dow: 6 }] })
    const who = on(r, sat, '12:00').map(x => x.staff_member_id); expect(who).toHaveLength(2); expect(who).toContain('dee'); expect(who).not.toContain('ana')
  })
})

const uid = (n: number) => `00000000-0000-4000-8000-00000000000${n}`
const call = async (f: unknown, url: string, body?: unknown) => { const r = await (f as (r: Request) => Promise<Response>)(new Request('http://t/x' + url, body ? { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } } : {})); return { status: r.status, j: await r.json() as J } }
const TUE = new Date('2027-01-25T20:00:00Z')   // Tuesday 26 January, 7 am in Melbourne
const doc = () => rowsOf('agent_settings').find(r => r.agent_type === 'auto_roster')?.config as J
const set = (x: J) => { rowsOf('agent_settings').push({ business_id: 'b1', agent_type: 'auto_roster', enabled: false, config: { on: true, build_dow: 2, ...x }, updated_at: '2027-01-01T00:00:00Z' }) }
const week = () => rowsOf('pos_rosters').find(r => r.week_start === WEEK)
const at = async (iso: string) => { vi.setSystemTime(new Date(iso)); return runAutoRosters(new Date(iso)) }
beforeEach(() => {
  sms.mockReset(); sms.mockImplementation(async () => ({ ok: true })); vi.useFakeTimers({ toFake: ['Date'], now: TUE })
  reset({
    businesses: [{ id: 'b1', user_id: 'u-owner', is_active: true, name: 'Test Cafe', industry: 'cafe', business_state: 'VIC', created_at: '2026-01-01T00:00:00Z' }],
    pos_outlets: [{ id: 'o1', business_id: 'b1', name: 'Main', is_default: true, is_active: true }], business_hours: hours('09:00', '15:00').map(h => ({ business_id: 'b1', ...h })),
    staff_members: [1, 2, 3, 4].map(n => ({ id: uid(n), business_id: 'b1', first_name: ['Ana', 'Ben', 'Cas', 'Dee'][n - 1], last_name: 'Lee', status: 'active', position: 'Barista', employment_type: 'casual', pay_rate_cents: 3500, mobile: '040000000' + n, custom_fields: {}, user_id: null })),
    pos_rosters: [], pos_sales: [], staff_leave: [], staff_availability: [], staff_shifts: [], pos_staffing_rules: [], agent_settings: [], audit_logs: [], pos_timesheets: [], staff_documents: [],
  })
})
describe('the day it runs', () => {
  it('off means off: with no settings, or switched off, nothing is built', async () => { await runAutoRosters(TUE); expect(rowsOf('pos_rosters')).toHaveLength(0); set({ on: false }); await runAutoRosters(TUE); expect(rowsOf('pos_rosters')).toHaveLength(0) })
  it('builds next week as a draft on the owner’s day, once, and tells nobody', async () => {
    set({}); expect((await runAutoRosters(TUE)).built).toBe(1); expect(week()).toMatchObject({ status: 'draft', published: false, generated_by_agent: true }); expect(doc().last.said).toMatch(/\d+ shifts drafted/); expect(doc().builds).toHaveLength(1)
    const was = JSON.stringify(week()); expect((await runAutoRosters(new Date(+TUE + 3600_000))).built).toBe(0); expect(JSON.stringify(week())).toBe(was); expect(sms).not.toHaveBeenCalled()
  })
  it('not before 5 am, not on another day', async () => { set({}); await runAutoRosters(new Date('2027-01-25T17:30:00Z')); await runAutoRosters(new Date('2027-01-26T20:00:00Z')); expect(rowsOf('pos_rosters')).toHaveLength(0) })
  it('a week with anything on it is left exactly as it is', async () => { rowsOf('pos_rosters').push({ id: uid(9), business_id: 'b1', outlet_id: 'o1', week_start: WEEK, status: 'draft', published: false, updated_at: 'x', shifts: [{ id: 'mine', staff_member_id: uid(1), staff_name: 'Ana', start_time: WEEK + 'T09:00:00', end_time: WEEK + 'T12:00:00' }] }); const was = JSON.stringify(week()); set({}); await runAutoRosters(TUE); expect(JSON.stringify(week())).toBe(was); expect(doc().last.said).toContain('left as it is') })
  it('agreed hours already on a person’s file count too, and a casual has none', async () => {
    const on = (n: number, x: J) => Object.assign(rowsOf('staff_members')[n], x); on(3, { employment_type: 'part_time', custom_fields: { hr: { week_hours: 30 } } }); on(2, { custom_fields: { hr: { week_hours: 30 } } })
    expect((await call(GET, '')).j.people.map((x: J) => x.on_file)).toEqual([null, null, null, 30]); set({}); await runAutoRosters(TUE)
    const s = week()!.shifts as J[]; expect(s.filter(x => x.staff_member_id === uid(4)).reduce((t, x) => t + x.hours, 0)).toBeGreaterThanOrEqual(27); expect(s.some(x => x.staff_member_id === uid(3) && /contracted/.test(x.why ?? ''))).toBe(false)
  })
  it('a repeating pattern or a lock does not stop the build: it is kept as it is and the rest is built around it', async () => {
    const a0 = WEEK + 'T09:00:00', z0 = WEEK + 'T15:00:00', fixed = [{ id: 'pat', staff_member_id: uid(1), staff_name: 'Ana', start_time: a0, end_time: z0, break_minutes: 0, pattern: `${uid(1)}|${a0.slice(0, 16)}|${z0.slice(0, 16)}` }, { id: 'lock', staff_member_id: uid(2), staff_name: 'Ben', start_time: '2027-02-02T09:00:00', end_time: '2027-02-02T15:00:00', break_minutes: 0, locked: true }]
    rowsOf('pos_rosters').push({ id: uid(9), business_id: 'b1', outlet_id: 'o1', week_start: WEEK, status: 'draft', published: false, updated_at: 'x', shifts: fixed }); set({}); await runAutoRosters(TUE)
    const now = week()!.shifts as J[]; expect(now.length).toBeGreaterThan(4); expect(now.find(x => x.id === 'pat')).toMatchObject({ staff_member_id: uid(1), start_time: a0, end_time: z0 }); expect(now.find(x => x.id === 'lock')).toMatchObject({ staff_member_id: uid(2), locked: true })
    expect(now.filter(x => x.staff_member_id === uid(1) && x.start_time.startsWith(WEEK))).toHaveLength(1)
  })
  it('jobs and contracted hours the owner typed reach the draft', async () => { set({ works: [{ id: 'w', name: 'Cleaning', days: [1], from: '15:00', to: '16:00', people: 1 }], contract: { [uid(4)]: 20 } }); await runAutoRosters(TUE); const s = week()!.shifts as J[]; expect(s.some(x => x.end_time === WEEK + 'T16:00:00')).toBe(true); expect(s.filter(x => x.staff_member_id === uid(4)).reduce((t, x) => t + x.hours, 0)).toBeGreaterThanOrEqual(17) })
})
describe('MS-OFF-SWITCH: on and then off through the owner’s own route', () => {
  const put = async (x: J) => expect((await call(POST, '', { action: 'settings', ...x })).status).toBe(200)
  it('off builds nothing; publish off leaves the built week a draft', async () => {
    await put({ on: true, build_dow: 2, publish: true }); await put({ on: false }); await at(TUE.toISOString()); expect(rowsOf('pos_rosters')).toHaveLength(0)
    await put({ on: true, publish: false }); await at(TUE.toISOString()); expect(week()).toMatchObject({ published: false }); await at('2027-01-26T22:00:00Z'); expect(week()!.published).toBe(false); expect(sms).not.toHaveBeenCalled()
  })
})
describe('publishing by itself', () => {
  const WED9 = '2027-01-26T22:30:00Z'
  it('is a second switch: without it the week waits', async () => { set({}); await at(TUE.toISOString()); await at(WED9); expect(week()!.published).toBe(false); expect(sms).not.toHaveBeenCalled() })
  it('publishes the next day when nothing is in the way, once, and staff can see who did', async () => {
    const marked: unknown[] = []; sms.mockImplementation(async () => { marked.push(doc().builds[0].published_by_aria); return { ok: true } })   // on the record before anyone is told, so a second run cannot tell them again
    set({ publish: true }); await at(TUE.toISOString()); await at('2027-01-26T21:00:00Z'); expect(week()!.published).toBe(false)   // 8 am: too early
    const run9 = await at(WED9); expect(run9, JSON.stringify([doc().builds[0].held, run9])).toMatchObject({ published: 1 }); expect(week()!.published).toBe(true); const n = sms.mock.calls.length; expect(n).toBeGreaterThan(0); expect(marked.every(m => m === true)).toBe(true); await at('2027-01-26T23:00:00Z'); expect(sms).toHaveBeenCalledTimes(n)
    const mine = ownShifts({ shifts: (week()!.shifts as J[]).map(s => ({ ...s, week_start: WEEK, published: true, source: 'roster' })) as never }, uid(1)); expect(mine[0].by_aria).toBe('auto'); expect(JSON.stringify(mine)).not.toMatch(/"why|cost/)
  })
  it('waits, and says why, when the owner has touched it or hours are short', async () => {
    set({ publish: true }); await at(TUE.toISOString()); week()!.updated_at = '2027-01-26T09:00:00Z'; await at(WED9); expect(week()!.published).toBe(false); expect(doc().builds[0].held).toContain('You changed it')
    // Leave approved after it was built: the roster check finds it.
    reset({ ...state.t, pos_rosters: [], agent_settings: [] }); set({ publish: true }); await at(TUE.toISOString()); const who = (week()!.shifts as J[])[0]; rowsOf('staff_leave').push({ id: uid(7), business_id: 'b1', staff_id: who.staff_member_id, start_date: who.start_time.slice(0, 10), end_date: who.start_time.slice(0, 10), leave_type: 'annual', status: 'approved' })
    await at(WED9); expect(week()!.published).toBe(false); expect(doc().builds[0].held).toContain('roster check found something')
    rowsOf('staff_leave').splice(0); reset({ ...state.t, pos_rosters: [], agent_settings: [], staff_members: [rowsOf('staff_members')[0]] }); set({ publish: true }); await at(TUE.toISOString()); await at(WED9); expect(week()!.published).toBe(false); expect(doc().builds[0].held).toMatch(/gaps? in it still/); expect(sms).not.toHaveBeenCalled()
  })
})
describe('the settings', () => {
  it('start off, are the owner’s alone, and every change is on the record', async () => {
    const g = await call(GET, ''); expect(g.j.settings).toMatchObject({ on: false, publish: false, learn: false, same_days: false, works: [] }); expect(g.j.people).toHaveLength(4)
    expect((await call(POST, '', { action: 'settings', on: true })).status).toBe(200); expect((await loadAuto('b1')).on).toBe(true); expect(rowsOf('audit_logs').at(-1)).toMatchObject({ action: 'team.auto_roster_changed' })
    state.fail = t => (t === 'audit_logs' ? 'down' : null); expect((await call(POST, '', { action: 'settings', publish: true })).status).toBe(500); state.fail = null; expect((await loadAuto('b1')).publish).toBe(false)
    rowsOf('staff_members')[0].user_id = 'u-ana'; rowsOf('staff_members')[0].portal_enabled = true; state.user = { id: 'u-ana' }; expect((await call(POST, '', { action: 'settings', publish: true })).status).toBe(403); expect((await call(GET, '')).status).toBe(403)
  })
  it('a job needs a name, a day and an end after its start; hours only for the owner’s own people', async () => {
    const w = { name: 'Prep', days: [1], from: '07:00', to: '09:00', people: 1 }; expect((await call(POST, '', { action: 'work', work: { ...w, to: '06:00' } })).status).toBe(400); expect((await call(POST, '', { action: 'work', work: { ...w, days: [] } })).status).toBe(400); expect((await call(POST, '', { action: 'work', work: w })).status).toBe(200)
    expect((await loadAuto('b1')).works[0]).toMatchObject({ name: 'Prep' }); expect((await call(POST, '', { action: 'contract', staff_id: uid(8), hours: 20 })).status).toBe(404)
    await call(POST, '', { action: 'contract', staff_id: uid(2), hours: 20 }); expect((await loadAuto('b1')).contract).toEqual({ [uid(2)]: 20 }); await call(POST, '', { action: 'contract', staff_id: uid(2), hours: null }); expect((await loadAuto('b1')).contract).toEqual({})
  })
  it('the roster page is told the gaps and reasons', async () => { rowsOf('staff_members').splice(1); set({}); await runAutoRosters(TUE); const b = (await call(GET, '?week=' + WEEK)).j.built; expect(b).toMatchObject({ how: 'auto', held: null }); expect(b.gaps[0].why).toContain('short'); expect((await call(roster, '?week_start=' + WEEK)).j.shifts[0].why).toBeTruthy(); expect((await call(GET, '?week=2027-03-01')).j.built).toBeNull() })
  it('rubbish in the document is ignored, not obeyed', () => { expect(normaliseAuto({ on: 'yes', publish: 1, build_dow: 9, works: [{ name: 'x' }], contract: { a: 99, b: -1 } })).toMatchObject({ on: false, publish: false, build_dow: 2, works: [], contract: {} }); expect(dowOf('2027-02-01T09:00')).toBe(1) })
})
it('a long list of old logins is one line', () => {
  const a = (last: string | null, on = true) => ({ on, role: 'cashier', last, by_name: false }); expect(loginWords([], true)).toBe('No')
  expect(loginWords([a('2026-12-01T00:00:00Z'), a('2026-12-20T00:00:00Z', false), a('2026-12-10T00:00:00Z'), a(null)], true)).toBe('Yes, cashier, last in 10 Dec 2026, and 3 more')
})
it('two drafters never race: the nightly agent stands aside once a day is picked', () => { expect(readFileSync('src/lib/agents/schedule-agent.ts', 'utf8')).toContain('if ((await loadAuto(business_id)).on) return done();') })
it('tapping a shift opens that shift, not a new one on the day behind it', () => { expect(readFileSync('src/components/staff/ShiftCard.tsx', 'utf8')).toContain('onClick={e => { e.stopPropagation(); onEdit(shift) }}') })

describe('TEAM-7 — a short week: when no day is left to add, the shifts already there are made longer', () => {
  const many = ['ana', 'ben', 'cas', 'dee', 'eve', 'fay', 'gus', 'hal'].map(i => person(i, { employment_type: 'full_time' })), contract = Object.fromEntries(many.map(p => [p.id, 38]))
  const five = { staff: many, hours: hours('07:00', '19:00', [0, 5]) as never, minCover: 3, steady: { contract } }
  it('everyone comes within two hours of 38 on five open days, and nobody goes over', () => { const r = plan(five); for (const p of many) { expect(total(r, p.id), p.id).toBeGreaterThanOrEqual(36); expect(total(r, p.id), p.id).toBeLessThanOrEqual(38) } })
  it('never outside opening hours, never over a planned day, never on leave', () => {
    const r = plan({ ...five, leave: [{ staff_id: 'ana', start_date: WEEK, end_date: '2027-02-02', leave_type: 'annual', status: 'approved' }] as never })
    expect(r.shifts.every(s => s.start_time.slice(11) >= '07:00' && s.end_time.slice(11) <= '19:00:00' && Date.parse(s.end_time + 'Z') - Date.parse(s.start_time + 'Z') <= 8.5 * 3_600_000)).toBe(true)
    expect(r.shifts.some(s => s.staff_member_id === 'ana' && s.start_time < '2027-02-03')).toBe(false)
  })
  it('a shift kept from last week that was made longer no longer says "same day and times"', () => {
    const r = plan({ staff: ['ana', 'ben', 'cas'].map(i => person(i)) /* the others cover the ends of the day: alone, ana would be kept on for that instead */, hours: hours('07:00', '19:00', [0, 2, 3, 4, 5, 6]) as never, minCover: 1, steady: { contract: { ana: 8 }, last: [last('ana', '2027-01-25', '09:00', '14:00')] } }), s = r.shifts.find(x => x.staff_member_id === 'ana')!
    expect(s.hours).toBe(8); expect(s.why).toContain('longer now'); expect(s.why).not.toContain('same day and times')
  })
  it('stops short rather than going past the contract: after five hours the next step is half an hour, because of the break', () => {
    const r = plan({ staff: ['ana', 'ben', 'cas'].map(i => person(i)), hours: hours('07:00', '19:00', [0, 2, 3, 4, 5, 6]) as never, minCover: 1, steady: { contract: { ana: 5.25 }, last: [last('ana', '2027-01-25', '09:00', '14:00')] } })
    expect(total(r, 'ana')).toBe(5)
  })
})

describe('TEAM-7 — a certificate that has run out', () => {
  const late = { staff_id: 'ana', name: 'First aid certificate', expiry: '2027-01-20' }
  it('the person is left off, by name and with the reason, and their hours go to someone else', () => {
    const r = plan({ lapsed: [late] }), said = r.warnings.join(' ')
    expect(total(r, 'ana')).toBe(0); expect(r.shifts.length).toBeGreaterThan(4)
    expect(said).toContain('Ana Lee was left off: their First aid certificate ran out on Wed 20 Jan. You can still put them on yourself. The roster will flag it.'); expect(said).not.toContain('Ana Lee has no shifts')
  })
  it('running out in the middle of the week, they work up to and on that day, not after', () => {
    const r = plan({ lapsed: [{ ...late, expiry: '2027-02-03' }], steady: { contract: { ana: 30 } } }), days = r.shifts.filter(s => s.staff_member_id === 'ana').map(s => s.start_time.slice(0, 10))
    expect(days).toContain('2027-02-03'); expect(days.every(d => d <= '2027-02-03')).toBe(true); expect(r.warnings.join(' ')).toContain('Ana Lee was left off from Thu 4 Feb: their First aid certificate runs out on Wed 3 Feb')
  })
  it('a shift the owner put them on by hand stays, and a renewed certificate counts', async () => {
    const paper = (id: string, expiry: string) => ({ id, business_id: 'b1', staff_id: uid(1), document_type: 'first_aid', document_name: 'First aid certificate', file_url: null, expiry_date: expiry, is_verified: true, uploaded_at: '2026-01-01T00:00:00Z' })
    const lock = { id: 'lock', staff_member_id: uid(1), staff_name: 'Ana', start_time: WEEK + 'T09:00:00', end_time: WEEK + 'T15:00:00', break_minutes: 0, locked: true }, mine = () => (week()!.shifts as J[]).filter(x => x.staff_member_id === uid(1))
    const start = (docs: J[]) => { rowsOf('staff_documents').splice(0); rowsOf('staff_documents').push(...docs); rowsOf('agent_settings').splice(0); rowsOf('pos_rosters').splice(0); rowsOf('pos_rosters').push({ id: uid(9), business_id: 'b1', outlet_id: 'o1', week_start: WEEK, status: 'draft', published: false, updated_at: 'x', shifts: [lock] }); set({}) }
    start([paper('d1', '2026-11-26')]); await runAutoRosters(TUE); expect(mine().map(x => x.id)).toEqual(['lock'])
    start([paper('d1', '2026-11-26'), paper('d2', '2028-11-26')]); await runAutoRosters(TUE); expect(mine().length).toBeGreaterThan(1)
  })
})
it('TEAM-7 — a locked shift is byte for byte the same after a build, and the week’s total still counts it at today’s price', async () => {
  // Stored without a cost, with fields in its own order and one the app does not know.
  const lock = { locked: true, id: 'lock', end_time: '2027-02-02T15:00:00', staff_member_id: uid(2), staff_name: 'Ben', extra: 'kept', start_time: '2027-02-02T09:00:00', break_minutes: 0, cost_cents: 0 }, was = JSON.stringify(lock)
  rowsOf('pos_rosters').push({ id: uid(9), business_id: 'b1', outlet_id: 'o1', week_start: WEEK, status: 'draft', published: false, updated_at: 'x', shifts: [lock] }); set({}); await runAutoRosters(TUE)
  const now = week()!.shifts as J[]; expect(now.length).toBeGreaterThan(4); expect(JSON.stringify(now.find(x => x.id === 'lock'))).toBe(was)
})

it('TEAM-7 — saving a roster stores the overtime past 38 hours in the week’s cost, and the page is told the same total', async () => {
  Object.assign(rowsOf('staff_members')[0], { employment_type: 'full_time' })
  const six = ['01', '02', '03', '04', '05', '06'].map(d => ({ id: 's' + d, staff_member_id: uid(1), staff_name: 'Ana Lee', start_time: `2027-02-${d}T09:00:00`, end_time: `2027-02-${d}T17:30:00`, break_minutes: 30, status: 'scheduled' })) as unknown as ShiftEntry[]
  const r = await call(saveRoster, '', { week_start: WEEK, shifts: six, status: 'draft', base: [] }), sum = (l: ShiftEntry[]) => l.reduce((t, s) => t + s.cost_cents, 0)
  const alone = sum(await hydrateShiftCosts(six, 'b1')), asWeek = sum(await hydrateShiftCosts(six, 'b1', undefined, six))
  expect(r.status).toBe(200); expect(asWeek).toBeGreaterThan(alone); expect(r.j.summary.total_cost_cents).toBe(asWeek); expect(week()!.total_cost_cents).toBe(asWeek)
})
