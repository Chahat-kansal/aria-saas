import { afterEach, beforeEach, describe, expect, it, vi, onTestFinished } from 'vitest'

/**
 * TEAM-8 shifts lane — when do I work next, my roster, open shifts, can't / offer / swap, availability, and being told.
 * MUTATION CHECKS (each red): docs in reports/team8/shifts.md; run against a green file.
 */
vi.mock('@/lib/supabase-admin', async () => ({ supabaseAdmin: (await import('./team3-fake-db')).fakeDb }))
vi.mock('@/lib/supabase-server', async () => { const { fakeDb } = await import('./team3-fake-db'); return { createServerSupabaseClient: () => fakeDb } })
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Melbourne' }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, f: unknown) => f }))
vi.mock('@/lib/auth/get-bid', () => ({ getBid: async () => 'b1' }))
vi.mock('@/lib/clicksend', () => ({ sendSMS: async () => null }))
const pushed = vi.hoisted(() => [] as unknown[])
vi.mock('./staff-push', () => ({ pushToStaff: async (...a: unknown[]) => { pushed.push(a); return 0 }, pushToOwner: async () => 0, publicPushKey: () => null, staffDevices: async () => [], saveStaffDevice: async () => null, removeStaffDevice: async () => null }))

import { tableOf } from './portal-words'
import { chromeDates, screens, type Answer, type Call } from '@/lib/query/screen-test-kit'
import { GET as DAYS, POST as SAVE_DAYS } from '@/app/api/staff/portal/availability/route'
import { GET as INBOX } from '@/app/api/staff/portal/inbox/route'
import { GET as NOTICES } from '@/app/api/staff/portal/notices/route'
import { GET as WHO, PATCH as ANSWER, POST as ASK } from '@/app/api/staff/portal/requests/route'
import { forgetAvailability } from './availability-requests'
import { cantWords, sameWeek, usualWeek } from './availability-rules'
import { askFor, myAsks, openAsks } from './my-asks'
import { weekHours, weekName } from './my-days'
import { loadMyRoster } from './my-roster'
import { answerOf, nextUp } from './next-up'
import { hoursChange, newsOf, rosterDraft } from './notices'
import { editsOn, listNotices, syncNotices } from './notices-store'
import { loadHome } from './portal-home'
import { feedFor, makeFeed } from './roster-feed'
import { loadSwapFit } from './swap-fit'
import { reset, rowsOf, state } from './team3-fake-db'

type J = Record<string, any>
const uid = (n: number) => `00000000-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`, SAM = uid(1), MIA = uid(2), BEN = uid(3)
const W = '2026-12-14', NEXT = '2026-12-21', NOW = new Date('2026-12-16T01:00:00Z')   // Wednesday noon in Melbourne
const person = (id: string, first: string, x: J = {}): J => ({ id, business_id: 'b1', user_id: null, first_name: first, last_name: 'Lee', preferred_name: null, status: 'active', portal_enabled: true, employment_type: 'casual', position: 'Barista', pay_rate_cents: 3000, custom_fields: {}, updated_at: 'x', end_date: null, date_of_birth: null, staff_member_skills: [], ...x })
const shift = (id: string, who: string, day: string, a: string, b: string, x: J = {}): J => ({ id, staff_member_id: who, staff_name: first(who) + ' Lee', start_time: `${day}T${a}:00`, end_time: `${day}T${b}:00`, break_minutes: 30, role: 'Barista', area_name: 'Bar', status: 'published', ...x })
const first = (id: string) => ({ [SAM]: 'Sam', [MIA]: 'Mia', [BEN]: 'Ben' })[id] ?? 'X'
const roster = (week: string, shifts: J[], published = true) => { rowsOf('pos_rosters').push({ id: 'r-' + week, business_id: 'b1', outlet_id: null, week_start: week, published, status: published ? 'published' : 'draft', shifts, updated_at: 'x' }) }
const of = (id: string) => rowsOf('staff_members').find(m => m.id === id)!
const me = () => ({ staff_member_id: SAM, business_id: 'b1', user_id: 'u-sam', first_name: 'Sam', last_name: 'Lee', preferred_name: null, position: 'Barista', color: '#fff', employment_type: 'casual' }) as never
const call = async (f: unknown, method = 'GET', body?: J, q = '') => { const r = await (f as (r: Request) => Promise<Response>)(new Request('http://t/x' + q, { method, headers: { 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) })); return { status: r.status, body: await r.json() as J } }

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] }); forgetAvailability(); pushed.length = 0
  reset({
    businesses: [{ id: 'b1', user_id: 'u-owner', name: 'Sip', industry: 'cafe', business_state: 'VIC', is_active: true }],
    staff_members: [person(SAM, 'Sam', { user_id: 'u-sam' }), person(MIA, 'Mia', { user_id: 'u-mia' }), person(BEN, 'Ben')],
    pos_rosters: [], pos_timesheets: [], staff_shifts: [], staff_documents: [], training_certificates: [], staff_leave: [], staff_availability: [], shift_swaps: [], staff_messages: [], staff_message_reads: [], staff_announcements: [], staff_areas: [], staff_skills: [], pos_outlets: [], handbook: [], business_hours: [],
  }); state.user = { id: 'u-sam' }
})
afterEach(() => { vi.useRealTimers() })

describe('when do I work next', () => {
  const base = { today: '2026-12-16', monday: W, next: null, worked: false, next_out: false, this_out: true, lately: true, ever: true }, at = (d: string) => ({ next: { start_time: d + 'T09:00:00' } })
  it('each case has its own answer and its own words', () => {
    const say = [at('2026-12-16'), at('2026-12-19'), at('2026-12-22'), { worked: true }, { ever: false, lately: false }, { lately: false }, {}].map(x => nextUp({ ...base, ...x }))
    expect(say.map(x => answerOf(x.case))).toEqual(['today', 'this-week', 'later', 'week-done', 'never', 'never', 'week-done']); expect(new Set(say.map(x => x.title)).size).toBe(7)
    expect(nextUp({ ...base, ...at('2026-12-16'), running: true }).title).toBe('You are on now'); expect(nextUp({ ...base, ...at('2026-12-17') }).title).toBe('You work tomorrow')
    expect(say[2].words).toContain('Nothing for you this week'); expect(nextUp({ ...base, ...at('2026-12-22'), worked: true }).words).toContain('finished this week')
  })
  it('from the stored roster: a shift they are marked off is not the answer, and the week worked is told from never rostered', async () => {
    roster(W, [shift('mon', SAM, '2026-12-14', '09:00', '17:00'), shift('fri', SAM, '2026-12-18', '09:00', '17:00', { absent: { at: 'x', reason: 'Sick' } }), shift('sat', SAM, '2026-12-19', '08:00', '12:00'), shift('m', MIA, '2026-12-19', '08:00', '12:00')])
    let h = await loadHome(me(), NOW); expect(h.next).toMatchObject({ case: 'this_week', shift_id: 'sat' }); expect(h.with.sat).toEqual(['Mia'])
    rowsOf('pos_rosters')[0].shifts = (rowsOf('pos_rosters')[0].shifts as J[]).filter(s => s.id === 'mon'); h = await loadHome(me(), NOW); expect(h.next).toMatchObject({ case: 'finished', shift_id: null }); expect(h.next.words).toContain('not out yet')
    rowsOf('pos_rosters')[0].shifts = []; h = await loadHome(me(), NOW); expect(h.next.case).toBe('never')
    // Seen live on 26 Dec: their only shift was taken off, and Home said "not been rostered yet" above "You are no longer on it".
    rowsOf('pos_rosters')[0].shifts = [{ removed_at: '2026-12-15T01:00:00Z', removed_shift: { id: 'sat', staff: SAM, from: '2026-12-19T08:00:00', to: '2026-12-19T12:00:00' } }]
    h = await loadHome(me(), NOW); expect(h.changed.map(c => c.text).join()).toContain('no longer on'); expect(h.next.case).toBe('not_on'); expect(h.next.title).toBe('You have no shifts coming up')
  })
})

describe('my roster', () => {
  it('nine weeks, hours as stored, and each day the right kind', async () => {
    roster('2026-11-16', [shift('old', SAM, '2026-11-17', '09:00', '17:06')]); roster(W, [shift('a', SAM, '2026-12-14', '09:00', '17:00'), shift('off', SAM, '2026-12-15', '09:00', '17:00', { absent: { at: 'x', reason: 'Sick' } }), shift('x', MIA, '2026-12-16', '09:00', '17:00')]); roster(NEXT, [shift('d', SAM, '2026-12-21', '09:00', '17:00')], false)
    rowsOf('staff_leave').push({ id: 'l1', business_id: 'b1', staff_id: SAM, leave_type: 'annual', start_date: '2026-12-17', end_date: '2026-12-17', status: 'approved', notes: null, created_at: 'x' }, { id: 'l2', business_id: 'b1', staff_id: SAM, leave_type: 'annual', start_date: '2026-12-18', end_date: '2026-12-18', status: 'pending', notes: null, created_at: 'x' }, { id: 'l3', business_id: 'b1', staff_id: MIA, leave_type: 'annual', start_date: '2026-12-20', end_date: '2026-12-20', status: 'approved', notes: null, created_at: 'x' })
    rowsOf('staff_availability').push({ id: 'v', business_id: 'b1', staff_member_id: SAM, day_of_week: null, specific_date: '2026-12-19', is_recurring: false, unavailable_from: '17:00', unavailable_until: null, reason: null, status: 'approved' })
    const r = await loadMyRoster(me(), NOW), wk = (m: string) => r.weeks.find(w => w.monday === m)!
    expect(r.weeks.map(w => w.monday)).toEqual(['2026-11-16', '2026-11-23', '2026-11-30', '2026-12-07', W, NEXT, '2026-12-28', '2027-01-04', '2027-01-11'])
    expect(wk('2026-11-16').hours).toBe(7.6); expect(wk(W).hours).toBe(7.5); expect(wk(W).days.map(d => d.kind)).toEqual(['work', 'work', 'off', 'leave', 'asked', 'cant', 'off']); expect(wk(W).days[5].also).toEqual(['You said you can’t work from 5 pm.'])
    expect(wk(NEXT)).toMatchObject({ out: false, hours: 0 }); expect(wk(NEXT).days[0]).toMatchObject({ kind: 'not_out', shift_ids: [] })   // a draft is not theirs to see
    expect(r.shifts.map(s => s.shift_id)).not.toContain('x')
  })
  it('in the phone’s calendar: a shift keeps its id when it moves, one marked off or taken away goes, no colleague', async () => {
    const S = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222'; rowsOf('businesses')[0].id = B; Object.assign(of(SAM), { id: S, business_id: B, user_id: null })
    const put = (...l: J[]) => { rowsOf('pos_rosters').length = 0; roster(NEXT, l); rowsOf('pos_rosters')[0].business_id = B }, uids = async (t: string) => [...(await feedFor(t, NOW))!.matchAll(/UID:(\S+)[\s\S]*?DTSTART[^:]*:(\S+)/g)].map(m => [m[1].split('@')[0], m[2]])
    const { token } = await makeFeed(B, S, NOW) as { token: string }; put(shift('s1', S, '2026-12-22', '09:00', '17:00'), shift('s2', S, '2026-12-23', '09:00', '17:00'), shift('m', MIA, '2026-12-22', '09:00', '17:00')); const a = await uids(token); expect(a.map(x => x[0])).toEqual(['shift-s1', 'shift-s2'])
    put(shift('s1', S, '2026-12-22', '11:15', '17:00'), shift('s2', S, '2026-12-23', '09:00', '17:00', { absent: { at: 'x', reason: 'Sick' } })); const b = await uids(token); expect(b).toHaveLength(1); expect(b[0][0]).toBe('shift-s1'); expect(b[0][1]).not.toBe(a[0][1]); expect(await feedFor(token, NOW)).not.toContain('Mia')
  })
  it('names the week it is', () => { expect([-1, 0, 1, 3].map(n => weekName(new Date(Date.parse(W) + n * 7 * 86_400_000).toISOString().slice(0, 10), W))).toEqual(['Last week', 'This week', 'Next week', 'In 3 weeks']); expect([weekHours(38), weekHours(37.6), weekHours(1)]).toEqual(['38 hours', '37h 36m', '1 hour']) })
})

describe('who may take a colleague’s shift', () => {
  const ref = { shift_id: 's', start: '2026-12-22T09:00:00', end: '2026-12-22T17:00:00', role: 'Barista', break_minutes: 0 }
  const why = async (x: J = {}, giving?: string[]) => (await loadSwapFit('b1', NEXT)).why(MIA, { ...ref, ...x } as never, giving)
  beforeEach(() => roster(NEXT, [shift('s', SAM, '2026-12-22', '09:00', '17:00')]))
  const more = (...s: J[]) => { (rowsOf('pos_rosters')[0].shifts as J[]).push(...s) }
  it('someone free who does the job may', async () => { expect(await why()).toBeNull() })
  it('not without the job; a skill of that name counts', async () => { of(MIA).position = 'Kitchen hand'; expect(await why()).toBe('not down for Barista'); of(MIA).staff_member_skills = [{ staff_skills: { name: 'barista' } }]; expect(await why()).toBeNull() })
  it('not when already on, away, or over 38 hours; giving one up makes the room', async () => {
    more(shift('b', MIA, '2026-12-22', '12:00', '15:00')); expect(await why()).not.toBeNull(); expect(await why({}, ['b'])).toBeNull()
    rowsOf('pos_rosters')[0].shifts = ['21', '23', '24', '25'].map((d, i) => shift('m' + i, MIA, '2026-12-' + d, '08:00', '17:00')); expect(await why()).toMatch(/38/); expect(await why({}, ['m0'])).toBeNull()
  })
  it('not on leave, not when they said they can’t, not with a certificate run out', async () => {
    rowsOf('staff_leave').push({ id: 'l', business_id: 'b1', staff_id: MIA, leave_type: 'annual', start_date: '2026-12-22', end_date: '2026-12-22', status: 'approved', notes: null, created_at: 'x' }); expect(await why()).not.toBeNull(); rowsOf('staff_leave').length = 0
    rowsOf('staff_availability').push({ id: 'v', business_id: 'b1', staff_member_id: MIA, day_of_week: 2, specific_date: null, is_recurring: true, unavailable_from: null, unavailable_until: null, reason: null, status: 'approved' }); expect(await why()).not.toBeNull(); rowsOf('staff_availability').length = 0
    rowsOf('staff_documents').push({ id: 'd', business_id: 'b1', staff_id: MIA, document_type: 'rsa', document_name: 'RSA', expiry_date: '2026-12-01', uploaded_at: '2025-01-01', is_verified: true, file_url: null, notes: null }); expect(await why()).not.toBeNull()
  })
  it('the list, the ask and the yes agree, and a refusal never says why a colleague can’t', async () => {
    of(BEN).position = 'Kitchen hand'; const list = (await call(WHO, 'GET', undefined, '?shift_id=s')).body.people as J[]; expect(list.filter(p => !p.busy).map(p => p.name)).toEqual(['Mia L'])
    const no = await call(ASK, 'POST', { kind: 'offer', shift_id: 's', target_id: BEN }); expect(no.status).toBe(409); expect(no.body.error).toMatch(/^Ben can.t take this one\. Pick someone from the list\.$/); expect(no.body.error).not.toMatch(/Barista|Kitchen/)
    expect((await call(ASK, 'POST', { kind: 'offer', shift_id: 's', target_id: MIA })).status).toBeLessThan(300)
    of(MIA).position = 'Kitchen hand'; state.user = { id: 'u-mia' }; const id = rowsOf('shift_swaps')[0].id; expect((await call(ANSWER, 'PATCH', { id, answer: 'yes' })).status).toBe(409)
    of(MIA).position = 'Barista'; expect((await call(ANSWER, 'PATCH', { id, answer: 'yes' })).status).toBe(200)
  })
})

describe('what I have asked for', () => {
  const req = (kind: string, id: string, x: J = {}): any => ({ id: 'q-' + id, requester_id: SAM, target_id: null, status: 'pending', created_at: 'x', detail: { kind, shift: { shift_id: id, week_start: W, start: '2026-12-19T09:00:00', end: '2026-12-19T12:00:00', role: 'Bar' }, peer: null, message: null, ...x } })
  it('an ask is said on the shift it is about and on no other; an open shift asked for is on none', () => {
    const asks = myAsks([req('offer', 'a', { peer: 'waiting' }), req('claim', 'o')], SAM, () => 'Ben', () => false); expect(askFor(asks, 'a')).toMatchObject({ kind: 'offer', stage: 'colleague' }); expect(askFor(asks, 'b')).toBeNull(); expect(askFor(asks, 'o')).toBeNull()
  })
  it('open shifts: waiting, got it, missed out, and gone after a week', () => {
    const t = NOW.getTime(), ago = (d: number) => new Date(t - d * 86_400_000).toISOString(), one = (x: J, status = 'approved') => openAsks([{ ...req('claim', 'o', x), status }], SAM, t, () => true)[0]?.state
    expect([one({}, 'pending'), one({ closed: 'approved', closed_at: ago(1) }), one({ closed: 'filled', closed_at: ago(1) }), one({ closed: 'declined', closed_at: ago(1) }), one({ closed: 'approved', closed_at: ago(8) }), one({ closed: 'withdrawn', closed_at: ago(1) })]).toEqual(['waiting', 'got', 'missed', 'missed', undefined, undefined])
    expect(openAsks([{ ...req('claim', 'o'), requester_id: MIA }], SAM, t, () => true)).toEqual([])
  })
})

describe('being told', () => {
  it('a move to another day is one change with old and new; a removal gives the old times', () => {
    const now = '2026-12-16T12:00', key = 'roster|2026-12-21|2026-12-22T09:00-17:00', was = { start: '2026-12-22T09:00:00', end: '2026-12-22T17:00:00' }
    const moved = rosterDraft(NEXT, [{ start_time: '2026-12-24T10:00:00', end_time: '2026-12-24T18:00:00', moved_from: was }], key, now)!; expect(moved.body).toBe('Your roster changed. Tue 22 Dec, 9 am to 5 pm moved to Thu 24 Dec, 10 am to 6 pm.'); expect(newsOf('roster', moved.body)).toBe('shift_moved')
    const gone = rosterDraft(NEXT, [], key, now)!; expect(gone.body).toContain('no longer on: Tue 22 Dec, 9 am to 5 pm'); expect(newsOf('roster', gone.body)).toBe('shift_removed'); expect(newsOf('roster', 'Your roster for the week of Mon 21 Dec is out.')).toBe('roster'); expect(newsOf('leave', 'x')).toBe('leave')
  })
  it('changed, then put back: told both times', async () => {
    const set = async (a: string) => { rowsOf('pos_rosters').length = 0; roster(NEXT, [shift('s', SAM, '2026-12-22', a, '17:00')]); await syncNotices('b1'); return (await listNotices('b1', SAM)).filter(n => n.kind === 'roster').length }
    expect(await set('09:00')).toBe(1); expect(await set('10:00')).toBe(2); expect(await set('09:00')).toBe(3); await syncNotices('b1'); expect((await listNotices('b1', SAM)).length).toBe(3)
  })
  it('hours a manager changed are told with old, new and why, to that person only', async () => {
    const edit = { type: 'edit', at: '2026-12-16T00:30:00Z', by: 'u-owner', was: { clock_in: '2026-12-14T22:00:00Z', clock_out: '2026-12-15T06:06:00Z', break_minutes: 30 }, now: { clock_in: '2026-12-14T22:00:20Z', clock_out: '2026-12-15T05:21:00Z', break_minutes: 30 }, why: 'Left early' }
    rowsOf('pos_timesheets').push({ id: uid(50), business_id: 'b1', staff_member_id: SAM, clock_in: '2026-12-14T22:00:20Z', clock_out: '2026-12-15T05:21:00Z', allowances: [edit], approved: false, break_minutes: 30, hours_worked: 6.8 }); await syncNotices('b1')
    const n = (await listNotices('b1', SAM)).find(x => x.kind === 'hours')!; expect(n.body).toBe('Your manager changed your hours on Tue 15 Dec: finish 5:06 pm to 4:21 pm. They said: “Left early” Not right? Say so under Hours.'); expect(newsOf(n.kind, n.body)).toBe('hours_changed'); expect((await listNotices('b1', MIA)).filter(x => x.kind === 'hours')).toEqual([])
    expect(editsOn([{ type: 'break', start: 'x' }], 'Australia/Melbourne')).toEqual([]); expect(hoursChange({ in: '09:00', out: null, break_minutes: 0 }, { in: '09:00', out: '17:00', break_minutes: 30 })).toBe('finish none to 5 pm, break 0 to 30 minutes')
  })
  it('an answered availability request is in the person’s inbox, once, with no phone buzzed; what the owner enters is not news', async () => {
    const row = (n: number, x: J) => rowsOf('staff_availability').push({ id: uid(n), business_id: 'b1', staff_member_id: SAM, day_of_week: null, specific_date: null, is_recurring: false, unavailable_from: null, unavailable_until: null, reason: null, status: 'pending', decided_at: null, ...x }), told = async (who = SAM) => (await listNotices('b1', who)).filter(n => n.kind === 'days').map(n => n.body)
    row(70, { specific_date: '2026-12-22', unavailable_from: '17:00:00' }); row(71, { specific_date: '2026-12-23' }); row(72, { day_of_week: 1, is_recurring: true }); row(73, { day_of_week: 2, is_recurring: true }); row(74, { specific_date: '2026-12-24', status: 'approved' }); await syncNotices('b1'); expect(await told()).toEqual([])
    rowsOf('staff_messages').push({ ...rowsOf('staff_messages')[0], id: uid(61), business_id: 'b1', recipient_id: MIA, thread_id: '0a71ce00-0000-4000-8000-000000000001', subject: 'news|x', created_at: NOW.toISOString(), sent_at: NOW.toISOString() })   // not the first notice ever, which is never buzzed
    const { PATCH } = await import('@/app/api/staff/availability/[id]/route'); state.user = { id: 'u-owner' }; const say = async (n: number, status: string) => (await (PATCH as unknown as (r: Request, c: unknown) => Promise<Response>)(new Request('http://t', { method: 'PATCH', body: JSON.stringify({ status }) }), { params: { id: uid(n) } })).status
    state.may_delete = ['staff_availability']; expect([await say(70, 'approved'), await say(71, 'declined'), await say(72, 'approved')]).toEqual([200, 200, 200]); await syncNotices('b1')
    expect((await told()).sort()).toEqual(['Your manager agreed that you can’t work Tue 22 Dec 5 pm to midnight.', 'Your manager agreed to the usual week you asked for. It counts from now.', 'Your manager did not agree that you can’t work Wed 23 Dec. You can still be rostered then.']); expect(await told(MIA)).toEqual([])
    for (const m of rowsOf('staff_messages').filter(r => String(r.subject).startsWith('days|'))) expect(m).toMatchObject({ held_reason: null, sent_at: NOW.toISOString() }); expect(pushed).toEqual([])
  })
  it('unread: a chat message is counted once, as a chat; its copy for the phone buzz and anything read are not', async () => {
    const msg = (n: number, x: J) => rowsOf('staff_messages').push({ id: uid(n), business_id: 'b1', sender_id: MIA, recipient_id: null, subject: 'Hi', body: 'x', is_broadcast: true, thread_id: null, created_at: NOW.toISOString(), read_at: null, held_reason: null, scheduled_for: null, sent_at: null, ...x })
    msg(62, {}); msg(63, { is_broadcast: false, recipient_id: SAM, read_at: NOW.toISOString() }); roster(NEXT, [shift('s', SAM, '2026-12-22', '09:00', '17:00')]); await syncNotices('b1')
    const stored = rowsOf('staff_messages').filter(m => m.recipient_id === SAM && !m.read_at); expect(stored.map(m => String(m.subject).split('|')[0]).sort()).toEqual(['message', 'message', 'roster'])   // three rows stored for this person…
    expect((await call(INBOX, 'GET', undefined, '?count=1')).body).toEqual({ chat: 1, notices: 1 })   // …and two new things: the chat to everyone, and the roster
  })
  it('one count: Home, the tab and the inbox say the same number', async () => {
    roster(NEXT, [shift('s', SAM, '2026-12-22', '09:00', '17:00')]); await syncNotices('b1'); rowsOf('staff_messages').push({ id: uid(60), business_id: 'b1', sender_id: MIA, recipient_id: SAM, subject: 'Hi', body: 'x', is_broadcast: false, thread_id: null, created_at: NOW.toISOString(), read_at: null, held_reason: null, scheduled_for: null, sent_at: null })
    const h = await loadHome(me(), NOW), tab = (await call(INBOX, 'GET', undefined, '?count=1')).body, page = (await call(INBOX)).body, all = (await call(NOTICES)).body.unread; expect(tab.chat + tab.notices).toBeGreaterThan(1); expect(h.unread + h.alerts_new).toBe(tab.chat + tab.notices); expect(page.new).toBe(tab.chat + tab.notices); expect(all).toBe(tab.notices)
  })
})

describe('when I can’t work', () => {
  const row = (dow: number, from: string | null, until: string | null) => ({ day_of_week: dow, unavailable_from: from, unavailable_until: until })
  it('says exactly what is stored', () => {
    expect([['17:00:00', null], [null, '12:00'], ['09:00', '12:30'], [null, null], ['00:00', '23:59'], ['17:00', '23:59']].map(([a, b]) => cantWords({ unavailable_from: a, unavailable_until: b }))).toEqual(['From 5 pm', 'Until 12 pm', '9 am to 12:30 pm', 'All day', 'All day', 'From 5 pm'])
  })
  it('Monday first; waiting, approved and declined each on their own day; every stretch of a day', () => {
    const w = usualWeek({ standing: [row(2, null, null)], asked: [row(2, null, null), row(3, '17:00', null)], declined: [], asks: true }); expect(w.map(d => d.dow)).toEqual([1, 2, 3, 4, 5, 6, 0]); expect(w.map(d => d.status)).toEqual([null, 'approved', 'waiting', null, null, null, null]); expect(w[2]).toMatchObject({ words: 'From 5 pm', state: 'part', note: 'Until your manager says yes: you can work.' })
    const no = usualWeek({ standing: [], asked: null, declined: [row(5, null, null)], asks: true }); expect(no[4]).toMatchObject({ state: 'free', status: 'declined' }); expect(usualWeek({ standing: [row(1, null, '09:00'), row(1, '18:00', null)], asked: null, declined: [], asks: false })[0].words).toBe('Until 9 am and from 6 pm')
    expect(sameWeek([row(1, '00:00', '23:59')], [row(1, null, null)])).toBe(true); expect(sameWeek([row(1, '17:00', null)], [row(1, null, null)])).toBe(false)
  })
  it('the route: a change waits, the agreed days stand, going back withdraws it, and a row it never showed stops it', async () => {
    state.may_delete = ['staff_availability']; rowsOf('staff_availability').push({ id: uid(70), business_id: 'b1', staff_member_id: SAM, day_of_week: 2, specific_date: null, is_recurring: true, unavailable_from: null, unavailable_until: null, reason: null, status: 'approved' })
    const get = async () => (await call(DAYS)).body, save = async (days: J[], seen: string[]) => call(SAVE_DAYS, 'POST', { replace_recurring: true, seen, untouched: [], recurring: days })
    const a = await get(); expect(a).toMatchObject({ asks: true, week: null, today: '2026-12-16' }); expect((await save([row(2, null, null), row(4, '17:00', null)], a.seen)).body.waiting).toBe(true)
    const b = await get(); expect(b.week).toBe('waiting'); expect(b.standing.map((r: J) => r.day_of_week)).toEqual([2]); expect((await save([row(1, null, null)], a.seen)).status).toBe(409)
    expect((await save([row(2, null, null)], b.seen)).body.waiting).toBe(false); expect(rowsOf('staff_availability').map(r => [r.day_of_week, r.status])).toEqual([[2, 'approved']])
  })
})

describe('on the phone', () => {
  const own = (id: string, day: string, x: J = {}) => ({ week_start: W, shift_id: id, start_time: day + 'T09:00:00', end_time: day + 'T14:30:00', hours: 5, role: 'Barista', area_name: 'Bar', confirmed_by_staff: false, notes: null, break_minutes: 30, declined_at: null, decline_reason: null, moved_from: null, tasks: [], can_answer: true, ...x })
  const page = async (file: string, answer: (c: Call) => Answer) => { vi.useRealTimers(); const k = await screens(`export { default as P } from '@/app/staff/portal/${file}page'`, answer); await k.open(k.React.createElement(k.X.P)); const doc = k.dom.window.document
    const all = (id: string) => [...doc.querySelectorAll<HTMLElement>(`[data-testid="${id}"]`)], tap = async (id: string, n = 0) => { const e = all(id)[n]; if (!e) throw new Error(`no ${id} in: ${k.text().slice(0, 300)}`); await k.run(() => e.dispatchEvent(new k.dom.window.MouseEvent('click', { bubbles: true }))) }
    return { ...k, all, tap } }
  /** Our own words still in English: names, areas and typed words carry translate="no". */
  const english = (e: Element) => { const c = e.cloneNode(true) as HTMLElement; c.querySelectorAll('[translate="no"],option,style').forEach(o => o.remove()); return [...new Set([c.textContent ?? '', ...[...c.querySelectorAll('[aria-label],[placeholder]')].flatMap(x => [x.getAttribute('aria-label') ?? '', x.getAttribute('placeholder') ?? ''])].join(' ').match(/[A-Za-z]{3,}/g) ?? [])] }
  /** Words with no colour set on them or anything round them: they take the dark dashboard's pale grey, unreadable on white (it happened on the pay slip). */
  const noInk = (k: { dom: { window: { document: Document } } }) => { const out: string[] = [], walk = (n: Node, ink: boolean) => { if (n.nodeType === 3) { if (!ink && n.textContent!.trim()) out.push(n.textContent!.trim()); return } if (n.nodeType !== 1) return; const e = n as HTMLElement, on = ink || !!e.style?.color; if (!['STYLE', 'OPTION'].includes(e.tagName)) e.childNodes.forEach(c => walk(c, on)) }; walk(k.dom.window.document.body, false); return out }
  it.each(['zh', 'ne', 'ar'])('in %s: no English of ours on Home, the sheets, My roster or Availability', async lang => {
    vi.useRealTimers(); onTestFinished(chromeDates()); const day2 = own('b', '2026-12-19', { declined_at: 'x', decline_reason: "I'm sick", tasks: [{ id: 't', title: 'Clean fridge', done_at: null }], moved_from: { start: '2026-12-20T09:00:00', end: '2026-12-20T14:00:00', at: 'x' }, by_aria: 'auto', break_at: '11:00' }), o = { id: 'o', start: '2026-12-19T09:00:00', end: '2026-12-19T13:00:00', role: 'Bar', notes: 'Bring keys', asked: false, lacks: null, auto: true, adds_cents: null }
    const ask = { id: 'q', words: 'You are offering Sat 19 Dec 09:00–14:30', message: null, mine: true, stage: 'colleague', kind: 'offer', shift_id: 'b', waiting_for: 'someone who is free' }
    const h = home({ shifts: [own('a', '2026-12-18'), day2], next: { case: 'later', title: 'You work next week', words: 'Nothing for you this week. Your first shift next week:', shift_id: 'a' }, with: { a: ['Mia', 'Ben', 'Al', 'Bo', 'Cy', 'Di', 'Ed'] }, open: [o], open_asks: [{ request_id: 'q2', shift_id: 'o2', start: o.start, end: o.end, role: 'Bar', state: 'missed', words: 'Missed out: it went to someone else' }], asks: [ask, { ...ask, id: 'q3', mine: false, stage: 'colleague', words: 'Mia is offering Sat 19 Dec 09:00–14:30', shift_id: 'z' }], changed: [{ key: 'k', at: 'x', text: 'You are no longer on Sat 19 Dec 09:00–14:30.' }], weeks: [{ from: W, to: '2026-12-20', hours: 7.6, pay_cents: null, shifts: 1, waiting: 1 }, { from: '2026-12-07', to: '2026-12-13', hours: 38, pay_cents: 90000, shifts: 5, waiting: 0 }], balances: [{ leave_type: 'annual', remaining_days: 5, as_at: '2026-12-01' }], leave_waiting: 1, papers: [{ what: 'RSA', words: 'Expires in 9 days', expired: false }], notices: [{ id: 'n', title: 'Party', body: 'On Friday' }], handover: [{ id: 'h', from: 'Mia', body: 'Low on ice', at: NOW.toISOString() }] })
    const kinds = { 0: { kind: 'asked', word: 'Asked', also: ['Leave asked for, waiting for your manager.'] }, 3: { kind: 'leave', word: 'Leave' }, 4: { kind: 'work', word: 'Work', shift_ids: ['a'] }, 5: { kind: 'cant', word: 'Can’t', also: ['You said you can’t work from 5 pm.'] } }, weeks = [-1, 0, 1, 2].map(n => { const monday = new Date(Date.parse(W) + n * 7 * 86_400_000).toISOString().slice(0, 10); return { monday, out: n < 2, hours: n === 0 ? 38 : 7.6, days: days(monday, n === 0 ? kinds : n === 2 ? { 0: { kind: 'not_out', word: 'Not out' } } : {}) } })
    const days3 = [{ id: 'm', day_of_week: 1, specific_date: null, unavailable_from: null, unavailable_until: '09:00', reason: 'Uni', is_recurring: true, status: 'pending' }, { id: 'm2', day_of_week: 2, specific_date: null, unavailable_from: '17:00', unavailable_until: null, reason: null, is_recurring: true, status: 'pending' }, { id: 'o', day_of_week: null, specific_date: '2026-12-22', unavailable_from: null, unavailable_until: null, reason: 'Gig', is_recurring: false, status: 'declined' }]
    for (const file of ['', 'schedule/', 'availability/']) {
      const k = await screens(`export { default as P } from '@/app/staff/portal/${file}page'; export { WordsProvider } from '@/components/staff-app/words'`, c => (c.url.includes('/staff-words/') ? { body: tableOf(lang as 'hi') } : c.url.endsWith('/portal/home') ? { body: h } : c.url.includes('view=roster') ? { body: { now: NOW.toISOString(), timezone: 'Australia/Melbourne', today: '2026-12-16', monday: W, weeks, shifts: [own('a', '2026-12-18'), day2], with: { a: ['Mia'] }, asks: [ask] } } : c.url.endsWith('/calendar') ? { body: { on: true } } : c.url.endsWith('/availability') ? { body: { availability: days3, standing: [], declined: [], asks: true, week: 'waiting', today: '2026-12-16', seen: ['m', 'm2'] } } : c.url.endsWith('/wants') ? { body: { person: null, owner: { min: 20, max: 30, shifts: null, at: 'x' } } } : c.url.endsWith('/papers') ? { body: { to_read: ['Till'], welcome: { words: 'Hi all', buddy: 'Ben', video: null, tasks: [{ id: 't', title: 'Get keys', done: false }] }, buddy_for: ['Al'], paperwork: { left: ['Tax form'], link: '/x' }, signed: [] } } : c.url.includes('requests?') ? { body: { people: [] } } : { status: 404 }))
      k.dom.window.localStorage.setItem('aria-staff-lang', lang); await k.open(k.React.createElement(k.X.WordsProvider, null, k.React.createElement(k.X.P))); const doc = k.dom.window.document, tap = async (id: string) => k.run(() => doc.querySelector(`[data-testid="${id}"]`)!.dispatchEvent(new k.dom.window.MouseEvent('click', { bubbles: true })))
      // Mia is a name inside a sentence the server wrote.
      const mine = () => { expect(noInk(k), `no colour on ${file || 'home'}`).toEqual([]); return english(doc.body).filter(x => x !== 'Mia') }
      if (file === 'availability/') { expect(mine()).toEqual([]); for (const x of ['avail-day', 'avail-add-date']) { await tap(x); expect(mine()).toEqual([]); await k.run(() => doc.querySelector<HTMLElement>('.team-sheet button')!.dispatchEvent(new k.dom.window.MouseEvent('click', { bubbles: true }))) } }
      else if (file) { expect(mine()).toEqual([]); await k.run(() => doc.querySelector('[data-day="2026-12-19"]')!.dispatchEvent(new k.dom.window.MouseEvent('click', { bubbles: true }))); expect(mine()).toEqual([]) }
      else { expect(mine()).toEqual([]); for (const s of ['shift-cant', 'shift-offer', 'shift-swap']) { await tap(s); expect(noInk(k), s).toEqual([]); expect(english(doc.querySelector('.team-sheet')!)).toEqual([]); await k.run(() => doc.querySelector<HTMLElement>('.team-sheet button')!.dispatchEvent(new k.dom.window.MouseEvent('click', { bubbles: true }))) } }
      await k.close()
    }
  })
  const home = (x: J = {}) => ({ me: { id: SAM, first: 'Sam', last: 'Lee', position: 'Barista', color: '#fff', employment_type: 'casual' }, timezone: 'Australia/Melbourne', today: '2026-12-16', now: NOW.toISOString(), clock: { state: 'out', since: null, break_since: null, break_minutes: 0 }, shifts: [own('a', '2026-12-18')], next: { case: 'this_week', title: 'You work again this week', words: null, shift_id: 'a' }, with: { a: ['Mia', 'Ben'] }, open: [], on_call: false, asks: [], open_asks: [], changed: [], weeks: [{ from: W, to: '2026-12-20', hours: 0, pay_cents: 0, shifts: 0, waiting: 0 }, { from: '2026-12-07', to: '2026-12-13', hours: 0, pay_cents: 0, shifts: 0, waiting: 0 }], balances: [], leave_waiting: 0, papers: [], handover: [], notices: [], unread: 2, alerts_new: 1, ...x })
  it('Home: the next shift with day, times, area, break and who is on; two taps tell the manager', async () => {
    const k = await page('', c => (c.url.endsWith('/portal/home') ? { body: home() } : c.method === 'POST' ? { body: { ok: true } } : { status: 404 })), n = k.all('next-shift')[0]
    expect(n.dataset).toMatchObject({ case: 'this-week', shiftId: 'a', day: '2026-12-18', start: '09:00', end: '14:30' }); for (const w of ['Friday', '9 am to 2:30 pm', 'Bar', '30 min break', 'Mia, Ben']) expect(n.textContent).toContain(w); expect(k.all('unread-count')[0].dataset.count).toBe('3')
    expect((await import('./my-roster')).matesOf({ shift_id: 'a', start_time: 'T09', end_time: 'T17' }, [['a', 'Bar', SAM], ['b', 'Floor', BEN], ['c', 'Bar', MIA]].map(([id, area_name, who]) => ({ id, area_name, staff_member_id: who, staff_name: who, published: true, outlet_id: null, start_time: 'T09', end_time: 'T17' })) as never, SAM, first)).toEqual(['Mia', 'Ben'])
    await k.tap('shift-cant'); await k.tap('cant-reason'); expect(k.calls.find(c => c.method === 'POST')!.body).toMatchObject({ shift_id: 'a', answer: 'decline', reason: "I'm sick" }); await k.close()
  })
  it('Home: six are named, the rest are one tap away, and both ends of an afternoon shift say pm', async () => {
    const names = Array.from({ length: 19 }, (_, i) => `Name${i}`), k = await page('', c => (c.url.endsWith('/portal/home') ? { body: home({ shifts: [{ ...own('a', '2026-12-18'), start_time: '2026-12-18T14:30:00', end_time: '2026-12-18T20:30:00' }], with: { a: names } }) } : { status: 404 }))
    const t = k.all('next-shift')[0].textContent!; expect(t).toContain('2:30 pm to 8:30 pm'); for (const n of names.slice(0, 6)) expect(t).toContain(n); expect(t).not.toContain('Name6'); expect(t).toContain('and 13 more'); await k.tap('everyone-on'); for (const n of names) expect(k.all('next-shift')[0].textContent).toContain(n); expect(k.all('everyone-on')).toHaveLength(0); await k.close()
  })
  it('Home: open shifts with my pay, asked for in two taps, waiting with a way back, and the shift above keeps its words', async () => {
    let asked = false; const o = { id: 'o', start: '2026-12-19T09:00:00', end: '2026-12-19T13:00:00', role: 'Bar', notes: null, asked: false, lacks: null, auto: false, adds_cents: 12000 }
    const k = await page('', c => { if (c.method === 'POST') asked = true; if (c.method === 'PATCH') asked = false; return c.url.endsWith('/portal/home') ? { body: home({ open: [o], open_asks: asked ? [{ request_id: 'q', shift_id: 'o', start: o.start, end: o.end, role: 'Bar', state: 'waiting', words: 'Waiting for your manager' }] : [] }) } : c.method === 'GET' ? { status: 404 } : { body: { ok: true } } })
    const one = () => { expect(k.all('open-shift')).toHaveLength(1); return k.all('open-shift')[0] }, words = k.all('next-shift')[0].textContent; expect(one().dataset).toMatchObject({ state: 'open', payCents: '12000' }); expect(one().textContent).toContain('$120.00')
    await k.tap('open-ask'); await k.tap('open-ask-send'); expect(one().dataset.state).toBe('asked'); expect(k.all('next-shift')[0].textContent).toBe(words); await k.tap('open-take-back'); expect(one().dataset.state).toBe('open'); expect(k.calls.find(c => c.method === 'PATCH')!.body).toEqual({ id: 'q', answer: 'withdraw' }); await k.close()
  })
  it('Home: a failed read says so, with Try again, and shows nothing as empty', async () => {
    let up = false; const k = await page('', c => (c.url.endsWith('/portal/home') ? (up ? { body: home() } : { status: 500 }) : { status: 404 })); expect(k.all('load-failed')).toHaveLength(1); expect(k.text()).not.toMatch(/yet|nothing rostered/i); up = true; await k.tap('try-again'); expect(k.all('next-shift')).toHaveLength(1); await k.close()
  })
  it('Home: a clock or papers read that failed is said, with Try again; the hours wanted card too', async () => {
    let up = false; const k = await page('', c => (c.url.endsWith('/portal/home') ? { body: home() } : c.url.endsWith('/clock') || c.url.endsWith('/papers') ? (up ? { body: c.url.endsWith('/clock') ? { location: false, photo: false, agreed: true, notice: null } : { to_read: [], welcome: null, buddy_for: [], paperwork: null, signed: [] } } : { status: 500 }) : { status: 404 }))
    expect(k.all('load-failed').map(x => x.textContent)).toEqual([expect.stringMatching(/clock.*could not be loaded/i), expect.stringMatching(/papers could not be loaded/i)]); expect(k.all('next-shift')).toHaveLength(1); up = true; await k.tap('try-again'); await k.tap('try-again'); expect(k.all('load-failed')).toHaveLength(0); await k.close()
    let on = false; const a = await page('availability/', c => (c.url.endsWith('/wants') ? (on ? { body: { person: null, owner: null } } : { status: 500 }) : { body: { availability: [], standing: [], declined: [], asks: true, week: null, today: '2026-12-16', seen: [] } })); expect(a.all('load-failed')).toHaveLength(1); expect(a.text()).not.toContain('Save my hours'); on = true; await a.tap('try-again'); expect(a.all('load-failed')).toHaveLength(0); expect(a.text()).toContain('Save my hours'); await a.close()
  })
  const days = (monday: string, kinds: J = {}) => Array.from({ length: 7 }, (_, i) => { const date = new Date(Date.parse(monday) + i * 86_400_000).toISOString().slice(0, 10); return { date, kind: 'off', word: 'Off', shift_ids: [], also: [], ...kinds[i] } })
  it('My roster: hours beside the week’s name, a day in one tap, earlier weeks and the month', async () => {
    const weeks = [-1, 0, 1].map(n => { const monday = new Date(Date.parse(W) + n * 7 * 86_400_000).toISOString().slice(0, 10); return { monday, out: true, hours: n === 0 ? 38 : 5 + n, days: days(monday, n === 0 ? { 3: { kind: 'leave', word: 'Leave' }, 4: { kind: 'work', word: 'Work', shift_ids: ['a'] }, 5: { kind: 'cant', word: 'Can’t' } } : {}) } })
    const k = await page('schedule/', c => (c.url.includes('view=roster') ? { body: { now: NOW.toISOString(), timezone: 'Australia/Melbourne', today: '2026-12-16', monday: W, weeks, shifts: [own('a', '2026-12-18')], with: { a: ['Mia'] }, asks: [] } } : { status: 404 }))
    expect(k.all('roster-week').map(w => [w.dataset.week, w.dataset.hours])).toEqual([[W, '38'], [NEXT, '6']]); expect(k.all('roster-week')[0].textContent).toContain('Week of 14 December: 38 hours'); const cell = (d: string) => k.all('day-cell').findIndex(c => c.dataset.day === d)
    expect(['2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19'].map(d => k.all('day-cell')[cell(d)].dataset.kind)).toEqual(['off', 'leave', 'work', 'cant']); await k.tap('day-cell', cell('2026-12-18')); expect(k.all('day-details')[0].textContent).toMatch(/9 am to 2:30 pm.*Bar.*With Mia/); await k.press('✕')
    await k.tap('roster-earlier'); expect(k.all('roster-week')[0].dataset.week).toBe('2026-12-07'); await k.tap('roster-view', 1); expect(k.all('day-cell').length).toBe(21); expect(k.text()).toContain('December 2026'); await k.close()
  })
  it('Offer: only the people the server lists, one tap each', async () => {
    const k = await page('', c => (c.url.endsWith('/portal/home') ? { body: home() } : c.method === 'POST' ? { body: { ok: true } } : c.url.includes('requests?shift_id=a') ? { body: { people: [{ id: MIA, name: 'Mia', busy: null, swaps: [{ id: 't', start: '2026-12-19T09:00:00', end: '2026-12-19T12:00:00', role: null }] }, { id: BEN, name: 'Ben', busy: 'on leave', swaps: [] }] } } : { status: 404 }))
    await k.tap('shift-offer'); expect(k.all('cover-person').map(p => p.dataset.staffId)).toEqual([MIA]); await k.tap('cover-person'); expect(k.calls.find(c => c.method === 'POST')!.body).toMatchObject({ kind: 'offer', target_id: MIA, shift_id: 'a' }); await k.press('Done')
    await k.tap('shift-swap'); expect(k.all('cover-person').map(p => [p.dataset.staffId, p.dataset.shiftId])).toEqual([[MIA, 't']]); await k.close()
  })
  it('Availability: two taps for a day, two for a date, times as typed, and the rest named as untouched', async () => {
    const mon = { id: 'm', day_of_week: 1, specific_date: null, unavailable_from: null, unavailable_until: null, reason: null, is_recurring: true, status: 'approved' }
    const k = await page('availability/', c => (c.url.includes('/wants') ? { body: {} } : c.method === 'POST' ? { body: { ok: true, waiting: true, lands_on: [] } } : { body: { availability: [mon], standing: [mon], declined: [], asks: true, week: null, today: '2026-12-16', seen: ['m'] } }))
    expect(k.all('avail-day').map(d => d.dataset.dow)).toEqual(['1', '2', '3', '4', '5', '6', '0']); expect(k.all('avail-day')[0].dataset.state).toBe('cant')
    await k.tap('avail-day', 6); await k.set(k.all('avail-from')[0], '17:00'); await k.tap('avail-save'); expect(k.calls.filter(c => c.method === 'POST')[0].body).toMatchObject({ seen: ['m'], untouched: [1], recurring: [{ day_of_week: 1 }, { day_of_week: 0, unavailable_from: '17:00', unavailable_until: null }] }); expect(k.text()).toContain('It counts once they say yes')
    await k.tap('avail-add-date'); await k.set(k.all('avail-date')[0], '2026-12-26'); await k.tap('avail-date-save'); expect(k.calls.filter(c => c.method === 'POST')[1].body).toMatchObject({ specific_date: '2026-12-26', unavailable_from: null }); await k.close()
  })
})
