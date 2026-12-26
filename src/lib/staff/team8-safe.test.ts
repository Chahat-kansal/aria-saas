import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
/**
 * TEAM-8, the safety lane — the staff app: who gets in, whose message, whose days, and what a phone that is lost can still do.
 * MUTATIONS, each run and red, are listed in /home/claude/reports/team8/safe.md and in the commits.
 */
vi.mock('@/lib/supabase-admin', async () => ({ supabaseAdmin: (await import('./team3-fake-db')).fakeDb }))
vi.mock('@/lib/supabase-server', async () => { const { fakeDb } = await import('./team3-fake-db'); return { createServerSupabaseClient: () => fakeDb } })
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Melbourne' }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, f: unknown) => f }))
vi.mock('./notices-store', () => ({ syncNotices: async () => ({}), noticeNow: async () => undefined }))
vi.mock('./leave-balance', () => ({ loadLeaveBalances: async () => [] }))   // it reads the same table and would fail for its own reason
vi.mock('@/lib/clicksend', () => ({ sendSMS: async () => null }))
import { screens, type Answer, type Call } from '@/lib/query/screen-test-kit'
import { GET as DAYS, POST as SAVE_DAYS } from '@/app/api/staff/portal/availability/route'
import { GET as LEAVE } from '@/app/api/staff/portal/leave/route'
import { NO_ANSWER, patience, timedFetch } from './timed-fetch'
import { REOPEN, MOVED } from './availability-rules'
import { forgetAvailability } from './availability-requests'
import { COLUMNS, reset, rowsOf, state } from './team3-fake-db'
import { NOTICE_THREADS } from './notices'
import { POST as REPLY } from '@/app/api/staff/portal/messages/route'
import { GET as MAIL } from '@/app/api/staff/messages/route'
import { PATCH as OPENED } from '@/app/api/staff/messages/[id]/route'
import { POST as SWITCH } from '@/app/api/staff/[id]/access/route'
import { POST as LOGINS } from '@/app/api/staff/logins/route'
import { GET as SHIFTS } from '@/app/api/staff/portal/schedule/route'
import { DELETE as OUT_ALL, GET as STILL } from '@/app/api/staff/portal/session/route'
import { PATCH as MEMBER } from '@/app/api/staff/members/[id]/route'
import { feedFor, makeFeed } from './roster-feed'
import { resolveTeamActor } from './team-actor'
import { beganAt, signOutEverywhere } from './app-access'
import { POST as ACCEPT } from '@/app/api/staff/portal/accept-invite/route'

type J = Record<string, any>
const uid = (n: number) => `00000000-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`, SAM = uid(1), MIA = uid(2), OWN = uid(3)
const person = (id: string, first: string, x: J = {}): J => ({ id, business_id: 'b1', user_id: null, first_name: first, last_name: 'Lee', preferred_name: null, status: 'active', portal_enabled: true, employment_type: 'casual', position: 'Barista', custom_fields: {}, updated_at: '2026-12-01T00:00:00Z', ...x })
const as = (id: string | null, email?: string, confirmed = true) => { state.user = (id ? { id, email, ...(confirmed ? { email_confirmed_at: '2026-01-01T00:00:00Z' } : {}) } : null) as typeof state.user }
const call = async (f: unknown, method = 'POST', body?: J, params?: J) => { const r = await (f as (r: Request, c?: unknown) => Promise<Response>)(new Request('http://t/x', { method, headers: { 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) }), { params }); return { status: r.status, body: await r.json() as J } }
const of = (id: string) => rowsOf('staff_members').find(m => m.id === id)!

beforeEach(() => {
  reset({
    businesses: [{ id: 'b1', user_id: 'u-owner', is_active: true, name: 'Sip' }],
    staff_members: [person(SAM, 'Sam', { user_id: 'u-sam' }), person(MIA, 'Mia', { user_id: 'u-mia' }), person(OWN, 'Olive', { user_id: 'u-owner', portal_enabled: false })],
    staff_invites: [], staff_messages: [], staff_message_reads: [], staff_availability: [], staff_portal_sessions: [],
  })
})

describe('S1 — accepting an invite', () => {
  const soon = () => new Date(Date.now() + 3600_000).toISOString(), ago = () => new Date(Date.now() - 3600_000).toISOString()
  const invite = (x: J = {}) => { const r = { id: uid(40 + rowsOf('staff_invites').length), business_id: 'b1', staff_member_id: SAM, email: 'sam@x.co', token: 't', status: 'pending', expires_at: soon(), accepted_at: null, created_at: ago(), ...x }; rowsOf('staff_invites').push(r); return r }
  it('someone switched off stays off: with no invite, a used one, one run out, or one for a colleague', async () => {
    of(SAM).portal_enabled = false; as('u-sam', 'sam@x.co')
    for (const x of [null, { status: 'accepted' }, { status: 'expired' }, { expires_at: ago() }, { staff_member_id: MIA, email: 'mia@x.co' }]) { if (x) invite(x); const r = await call(ACCEPT); expect(r.status, JSON.stringify(x)).toBe(403); expect(r.body.error).toMatch(/Ask your manager/); expect(of(SAM).portal_enabled).toBe(false) }
    expect(of(MIA).user_id).toBe('u-mia')
  })
  it('an open invite works once, and closes any other for the same person', async () => {
    of(SAM).portal_enabled = false; as('u-sam', 'sam@x.co'); invite(); invite({ status: 'sent' })
    expect((await call(ACCEPT)).body).toEqual({ ok: true, was_already_enabled: false }); expect(of(SAM)).toMatchObject({ portal_enabled: true, user_id: 'u-sam' }); expect(rowsOf('staff_invites').map(i => i.status).sort()).toEqual(['accepted', 'expired'])
    of(SAM).portal_enabled = false; expect((await call(ACCEPT)).status).toBe(403)
  })
  it('a new person is found by the email the invite went to, whatever its capitals, and only once they have proved it is theirs', async () => {
    Object.assign(of(SAM), { user_id: null, portal_enabled: false }); invite({ email: 'Sam@X.co' })
    as('u-new', 'sam@x.co', false); expect((await call(ACCEPT)).status).toBe(403)
    as('u-other', 'sam_x.co@x.co'); expect((await call(ACCEPT)).status).toBe(403)
    as('u-new', 'sam@x.co'); expect((await call(ACCEPT)).status).toBe(200); expect(of(SAM)).toMatchObject({ user_id: 'u-new', portal_enabled: true })
  })
  it('someone who has left does not get back in', async () => { Object.assign(of(SAM), { status: 'terminated', portal_enabled: false }); invite(); as('u-sam', 'sam@x.co'); expect((await call(ACCEPT)).status).toBe(403); expect(of(SAM).portal_enabled).toBe(false) })
  it('a sign-in link for someone already in is a yes, and writes nothing', async () => { as('u-sam', 'sam@x.co'); expect((await call(ACCEPT)).body).toEqual({ ok: true, was_already_enabled: true }); expect(state.log.filter(l => l.op !== 'select')).toEqual([]) })
  it('a failed write is an error, and the invite can be used again', async () => {
    of(SAM).portal_enabled = false; invite(); as('u-sam', 'sam@x.co')
    state.fail = (t, op) => (t === 'staff_members' && op === 'update' ? 'connection lost' : null); expect((await call(ACCEPT)).status).toBe(500); expect(rowsOf('staff_invites')[0]).toMatchObject({ status: 'pending', accepted_at: null })
    state.fail = (t, op) => (t === 'staff_invites' && op === 'update' ? 'connection lost' : null); expect((await call(ACCEPT)).status).toBe(500); expect(of(SAM).portal_enabled).toBe(false)
    state.fail = t => (t === 'staff_invites' ? 'connection lost' : null); expect((await call(ACCEPT)).status).toBe(500)
    state.fail = null; expect((await call(ACCEPT)).status).toBe(200)
  })
})

describe('S2 — answering a message', () => {
  const say = (x: J) => { const r = { id: uid(60 + rowsOf('staff_messages').length), business_id: 'b1', sender_id: OWN, recipient_id: null, subject: 'Pay', body: 'x', is_broadcast: false, thread_id: null, held_reason: null, read_at: null, created_at: '2026-12-20T00:00:00Z', ...x }; rowsOf('staff_messages').push(r); return r.id as string }
  const reply = (id: string) => call(REPLY, 'POST', { reply_to_id: id, body: 'ok' })
  it('theirs, or one to everyone: yes, and it goes to the sender', async () => {
    as('u-sam'); for (const id of [say({ recipient_id: SAM }), say({ is_broadcast: true })]) { expect((await reply(id)).status).toBe(200); expect(rowsOf('staff_messages').at(-1)).toMatchObject({ sender_id: SAM, recipient_id: OWN, subject: 'Re: Pay' }) }
  })
  it('a colleague’s, another business’s, a removed one or a notice: not found, nothing written, and its subject is not given away', async () => {
    as('u-sam'); const ids = [say({ recipient_id: MIA, subject: 'About Mia' }), say({ recipient_id: SAM, business_id: 'b2' }), say({ recipient_id: SAM, held_reason: 'removed' }), say({ recipient_id: SAM, thread_id: NOTICE_THREADS[0] }), uid(99)], n = rowsOf('staff_messages').length
    for (const id of ids) { const r = await reply(id); expect(r.status).toBe(404); expect(JSON.stringify(r.body)).not.toContain('Mia') }
    expect(rowsOf('staff_messages')).toHaveLength(n)
  })
  it('the owner’s mail is the owner’s: every other login is refused by the route itself', async () => {
    const id = say({ sender_id: SAM, recipient_id: OWN }), other = say({ sender_id: SAM, recipient_id: MIA }); of(SAM).custom_fields = { hr: { permissions: ['edit_roster', 'approve_leave', 'approve_timesheets', 'see_pay_rates', 'run_pay'] } }
    for (const u of ['u-sam', 'u-mia', 'u-stranger']) { as(u); expect((await call(MAIL, 'GET')).status).toBeGreaterThanOrEqual(400); expect((await call(OPENED, 'PATCH', {}, { id })).status).toBeGreaterThanOrEqual(400) }
    expect(rowsOf('staff_messages')[0].read_at).toBeNull()
    as('u-owner'); expect((await call(MAIL, 'GET')).body).toMatchObject({ messages: [{ id }], reach: { people: 2 } })
    await call(OPENED, 'PATCH', {}, { id: other }); expect(rowsOf('staff_messages')[1].read_at).toBeNull(); await call(OPENED, 'PATCH', {}, { id }); expect(rowsOf('staff_messages')[0].read_at).toBeTruthy()
  })
})

describe('availability — a save never removes what it did not show', () => {
  const day = (id: number, dow: number, x: J = {}) => rowsOf('staff_availability').push({ id: uid(id), business_id: 'b1', staff_member_id: SAM, day_of_week: dow, specific_date: null, is_recurring: true, unavailable_from: null, unavailable_until: null, reason: null, ...x })
  const save = (days: J[], x: J = {}) => call(SAVE_DAYS, 'POST', { replace_recurring: true, recurring: days.map(d => ({ unavailable_from: '00:00', unavailable_until: '23:59', reason: '', ...d })), ...x })
  const kept = () => rowsOf('staff_availability').map(r => `${r.day_of_week} ${r.unavailable_from ? String(r.unavailable_from).slice(0, 5) : 'all'}`).sort()
  // Where nothing has to be agreed (the table before ddl-pack/26), so what is stored is what was just saved. With it, see the last case here.
  const full = [...COLUMNS.staff_availability]
  afterEach(() => { COLUMNS.staff_availability = [...full]; forgetAvailability() })
  beforeEach(() => { COLUMNS.staff_availability = full.filter(c => !['status', 'decided_by', 'decided_at'].includes(c)); forgetAvailability(); as('u-sam'); state.may_delete = ['staff_availability']; day(70, 1); day(71, 2, { unavailable_from: '17:00:00', reason: 'Class' }) })
  it('the new app: what it saw may go; a row it did not see stops the save', async () => {
    const seen = (await call(DAYS, 'GET')).body.seen; expect(seen).toEqual([uid(70), uid(71)])
    expect((await save([], { seen: [] })).body.error).toBe(MOVED); expect((await save([{ day_of_week: 3 }], { seen: [uid(70)] })).status).toBe(409); expect(kept()).toEqual(['1 all', '2 17:00'])
    expect((await save([{ day_of_week: 3 }], { seen })).status).toBe(200); expect(kept()).toEqual(['3 00:00'])
  })
  it('an old phone may add a day, and is told to reopen before it drops or changes one', async () => {
    for (const d of [[], [{ day_of_week: 1 }], [{ day_of_week: 1 }, { day_of_week: 2 }], [{ day_of_week: 1 }, { day_of_week: 2, unavailable_from: '17:00' }]]) { const r = await save(d); expect(r.status).toBe(409); expect(r.body.error).toBe(REOPEN) }
    expect(kept()).toEqual(['1 all', '2 17:00'])
    expect((await save([{ day_of_week: 1 }, { day_of_week: 2, unavailable_from: '17:00', reason: 'Class' }, { day_of_week: 4 }])).status).toBe(200); expect(kept()).toEqual(['1 00:00', '2 17:00', '4 00:00'])
  })
  it('where the owner has to agree (file 26, live): a row not seen still stops the save, and what was agreed stands until the yes', async () => {
    COLUMNS.staff_availability = [...full]; forgetAvailability(); for (const r of rowsOf('staff_availability')) r.status = 'approved'
    expect((await save([{ day_of_week: 3 }], { seen: [uid(70)] })).body.error).toBe(MOVED); expect((await save([{ day_of_week: 3 }])).body.error).toBe(REOPEN); expect(kept()).toEqual(['1 all', '2 17:00'])
    const seen = (await call(DAYS, 'GET')).body.seen; expect((await save([{ day_of_week: 3 }], { seen })).body.waiting).toBe(true); expect(kept()).toEqual(['1 all', '2 17:00', '3 00:00'])
  })
  it('a day with two stretches keeps both when it was left alone', async () => {
    day(72, 1, { unavailable_from: '18:00:00' }); Object.assign(rowsOf('staff_availability')[0], { unavailable_until: '09:00:00' })
    expect((await save([{ day_of_week: 1, unavailable_from: '18:00' }, { day_of_week: 5 }], { seen: [uid(70), uid(71), uid(72)], untouched: [1] })).status).toBe(200); expect(kept()).toEqual(['1 18:00', '1 all', '5 00:00'])
  })
})

describe('no answer is never "you have nothing"', () => {
  it('a read the database refused is an error from the route', async () => { as('u-sam'); state.fail = (t, op) => (t === 'staff_leave' && op === 'select' ? 'connection lost' : null); expect((await call(LEAVE, 'GET')).status).toBe(500) })
  const page = async (file: string, answer: (c: Call) => Answer) => { const k = await screens(`export { default as P } from '@/app/staff/portal/${file}/page'`, answer); await k.open(k.React.createElement(k.X.P)); return k }
  it.each([['leave', 'No leave waiting', { leave: [], balances: [], today: '2026-12-26', casual: false }], ['timesheets', 'No hours in the last', { timezone: null, questions: [], weeks: [], today: '2026-12-26' }], ['messages', 'No messages yet', { must: [], items: [], new: 0, people: [], groups: [], polls: [], mood: { ask: false, weeks: [] } }]])('%s says it could not load, and Try again works', async (file, nothing, good) => {
    let up = false; const k = await page(file, c => (c.url.includes('/notices') ? { body: { notices: [], unread: 0, push: { key: null, devices: [] }, quiet: {} } } : up ? { body: good } : file === 'leave' ? 'dropped' : { status: 500, body: { error: 'x' } }))
    // The leave, look and safety lanes each word it: "could not load" or "could not be loaded".
    const failed = /could not (be )?load/i; expect(k.text()).toMatch(failed); expect(k.text()).not.toContain(nothing); expect(k.text()).not.toMatch(/yet/)
    up = true; await k.press('Try again'); expect(k.text()).not.toMatch(failed); await k.close()
  })
  it('training: both reads failed is one box, and one press brings both back', async () => {
    let up = false; const cert = { id: 'c', cert_number: 'A-1', course_title: 'Till basics', staff_name: 'Sam', score: null, issued_at: '2026-12-01T00:00:00Z', expires_at: null }
    const k = await page('training', c => (!up ? { status: 500, body: { error: 'x' } } : { body: c.url.includes('certificates') ? { certificates: [cert] } : { enrolments: [] } }))
    const boxes = () => k.dom.window.document.querySelectorAll('[data-testid="load-failed"]').length; expect(boxes()).toBe(1); expect(k.text()).not.toContain('No training assigned')
    up = true; await k.press('Try again'); expect(boxes()).toBe(0); expect(k.text()).toContain('No training assigned yet'); expect(k.text()).toContain('Till basics'); await k.close()
  })
  it('availability: nothing can be saved until the days have loaded, and the save names what was on screen', async () => {
    let up = false; const k = await page('availability', c => (c.url.includes('/wants') ? { body: {} } : !up ? { status: 500 } : c.method === 'POST' ? { body: { ok: true, lands_on: [] } } : { body: { seen: ['a', 'b'], availability: [{ id: 'a', day_of_week: 1, specific_date: null, unavailable_from: null, unavailable_until: null, reason: null, is_recurring: true }] } }))
    // The page was redrawn (shifts lane): the same promise, in its new words. A day is opened and saved by itself.
    expect(k.text()).toContain('Your days could not be loaded'); expect(k.text()).not.toContain('Save'); expect(k.text()).not.toContain('Can work')
    up = true; await k.press('Try again'); await k.press(/^Tuesday/); await k.press(/^Save: /)
    expect(k.calls.find(c => c.method === 'POST')!.body).toMatchObject({ seen: ['a', 'b'], untouched: [1], recurring: [{ day_of_week: 1 }, { day_of_week: 2 }] }); await k.close()
  })
})

describe('a send button always comes back', () => {
  it('within 12 seconds when nothing answers, or the answer stalls half way, and it says it may have gone through', async () => {
    vi.useFakeTimers(); const hang = (_u: string, i: RequestInit) => new Promise((_r, no) => i.signal!.addEventListener('abort', () => no(new Error('aborted'))))
    try {
      for (const f of [hang, async (u: string, i: RequestInit) => ({ status: 200, headers: new Headers(), arrayBuffer: () => hang(u, i) })]) {
        vi.stubGlobal('fetch', f); const p = timedFetch('/api/staff/portal/leave', { method: 'POST', body: '{}' }); let done = false; void p.then(() => { done = true })
        await vi.advanceTimersByTimeAsync(11_000); expect(done).toBe(false); await vi.advanceTimersByTimeAsync(1_001); expect(done).toBe(true); const r = await p; expect(r.ok).toBe(false); expect((await r.json()).error).toBe(NO_ANSWER)
      }
    } finally { vi.useRealTimers(); vi.unstubAllGlobals() }
  })
  it('only a file, a model’s answer and the owner’s inbox may take longer', () => {
    const w = (u: string, body: BodyInit) => patience(u, { method: 'POST', body })
    expect([w('/api/staff/portal/leave', '{}'), w('/api/staff/early-pay/me/withdraw', '{}'), w('/api/staff/portal/chat', '{"do":"say"}')]).toEqual([12_000, 12_000, 12_000])
    expect([w('/api/staff/portal/ask', '{}'), w('/api/staff/portal/chat', '{"do":"translate","id":"1"}'), w('/api/staff/portal/documents', new FormData())]).toEqual([35_000, 35_000, 60_000])
  })
  it('leave: the words typed are still there after the signal drops, and the button is ready', async () => {
    const preview = { hours: 15.2, days: 2, balance: null, words: [], shifts: [], enough: true, no_balance: null }
    const k = await screens(`export { default as P } from '@/app/staff/portal/leave/page'`, c => (c.method === 'POST' ? 'dropped' : { body: c.url.includes('/preview') ? preview : { leave: [], balances: [], today: '2026-12-26', casual: false } })); await k.open(k.React.createElement(k.X.P))
    const at = (q: string) => k.dom.window.document.querySelector(q) as HTMLInputElement, note = 'input[maxlength="300"]'
    await k.press('Ask for leave'); await k.set(at('[data-testid=leave-from]'), '2027-01-04'); await k.set(at('[data-testid=leave-to]'), '2027-01-05'); await k.set(at(note), 'Wedding'); await k.settle(400); await k.press('Send request')
    expect(k.asked('/portal/leave', 'POST')).toBe(1); expect(k.text()).toContain('No connection'); expect(at(note).value).toBe('Wedding'); expect((at('[data-testid=leave-send]') as unknown as HTMLButtonElement).disabled).toBe(false); await k.close()
  })
})

describe('S3 — a lost phone', () => {
  // A login that began this many seconds ago, with its token made fresh a moment ago, as a phone that has been refreshing it all week has.
  const phone = (ago: number, id = 'u-sam') => { as(id); const now = Math.floor(Date.now() / 1000); state.token = `h.${Buffer.from(JSON.stringify({ sub: id, iat: now, amr: [{ method: 'totp', timestamp: now }, { method: 'password', timestamp: now - ago }] })).toString('base64url')}.s` }
  const BIZ = uid(90)   // the calendar address only takes a real id
  beforeEach(() => { for (const m of rowsOf('staff_members')) m.business_id = BIZ; rowsOf('businesses')[0].id = BIZ })
  const flip = (on: boolean, id = SAM) => { as('u-owner'); return call(SWITCH, 'POST', { on }, { id }) }
  const still = async () => (await call(STILL, 'GET')).body.state
  it('the owner switches it off: every phone is refused at its next request, the calendar link stops, an open invite does not let them back', async () => {
    const link = await makeFeed(BIZ, SAM) as { token: string }, was = of(SAM).status; expect(await feedFor(link.token)).toContain('BEGIN:VCALENDAR')
    rowsOf('staff_invites').push({ id: uid(50), business_id: BIZ, staff_member_id: SAM, email: 'sam@x.co', status: 'pending', expires_at: new Date(Date.now() + 1e7).toISOString() }); rowsOf('staff_portal_sessions').push({ id: uid(51), business_id: BIZ, staff_member_id: SAM, revoked_at: null })
    phone(900); expect((await call(LEAVE, 'GET')).status).toBe(200); expect(await still()).toBe('ok')
    expect((await flip(false)).body).toEqual({ ok: true, portal_enabled: false }); expect(of(SAM)).toMatchObject({ portal_enabled: false, status: was, user_id: 'u-sam' })
    phone(900); expect((await call(LEAVE, 'GET')).status).toBe(401); expect(await still()).toBe('off'); expect(await feedFor(link.token)).toBeNull(); state.user = { id: 'u-sam', email: 'sam@x.co', email_confirmed_at: 'x' } as never; expect((await call(ACCEPT)).status).toBe(403)
    expect(rowsOf('staff_portal_sessions')[0].revoked_at).toBeTruthy(); expect(of(MIA).portal_enabled).toBe(true)
  })
  it('switched on again, the lost phone stays out and a new sign-in works; the old calendar link stays dead', async () => {
    const link = await makeFeed(BIZ, SAM) as { token: string }; await flip(false); expect((await flip(true)).status).toBe(200)
    phone(900); expect((await call(LEAVE, 'GET')).status).toBe(401); expect(await still()).toBe('off'); expect(await feedFor(link.token)).toBeNull()
    phone(-1); expect((await call(LEAVE, 'GET')).status).toBe(200); expect(await still()).toBe('ok')
    state.token = null; expect((await call(LEAVE, 'GET')).status).toBe(401)
  })
  it('a manager who lost their phone loses the manager screens on it too', async () => {
    of(SAM).custom_fields = { hr: { permissions: ['approve_leave'] } }; phone(900); expect(await resolveTeamActor()).toMatchObject({ staffId: SAM }); expect(await signOutEverywhere(BIZ, SAM)).toBeNull(); expect(await resolveTeamActor()).not.toMatchObject({ staffId: SAM }); expect((of(SAM).custom_fields as J).hr).toEqual({ permissions: ['approve_leave'] })
  })
  it('the person signs out of all their phones, and only their own', async () => {
    phone(900); expect((await call(OUT_ALL, 'DELETE')).status).toBe(200); expect(state.touched).toContain('auth signOut global'); expect((await call(LEAVE, 'GET')).status).toBe(401); expect(of(SAM).portal_enabled).toBe(true); expect((await call(OUT_ALL, 'DELETE')).status).toBe(401)
    phone(900, 'u-mia'); expect(await still()).toBe('ok')
  })
  it('a write that failed is an error, and pressing again finishes it', async () => {
    state.fail = (t, op) => (t === 'staff_members' && op === 'update' ? 'connection lost' : null); expect((await flip(false)).status).toBeGreaterThan(399); expect(of(SAM).portal_enabled).toBe(true)
    state.fail = (t, op) => (t === 'staff_invites' && op === 'update' ? 'connection lost' : null); const half = await flip(false); expect(half.status).toBe(500); expect(half.body.error).toMatch(/Press it again/); state.fail = null; expect((await flip(false)).status).toBe(200)
  })
  it('only the owner, only their own team; nobody is switched on without a login or after they left', async () => {
    as('u-mia'); expect((await call(SWITCH, 'POST', { on: false }, { id: SAM })).status).toBeGreaterThan(399); expect(of(SAM).portal_enabled).toBe(true)
    rowsOf('staff_members').push(person(uid(9), 'Far', { business_id: 'b2' })); expect((await flip(false, uid(9))).status).toBe(404); expect(of(uid(9)).portal_enabled).toBe(true)
    Object.assign(of(SAM), { portal_enabled: false, user_id: null }); expect((await flip(true)).body.error).toMatch(/Send them an invite/); Object.assign(of(SAM), { user_id: 'u-sam', status: 'terminated' }); expect((await flip(true)).status).toBe(409); expect(of(SAM).portal_enabled).toBe(false)
  })
  it('the older switch on the member record signs them out as well', async () => { as('u-owner'); expect((await call(MEMBER, 'PATCH', { portal_enabled: false }, { id: SAM })).status).toBe(200); expect(of(SAM)).toMatchObject({ portal_enabled: false, custom_fields: { access: { out_at: expect.any(String) } } }) })
  it('the check never sends the owner away, and a database fault is an error and not "off"', async () => {
    phone(900, 'u-owner'); expect(await still()).toBe('none'); as('u-nobody'); expect(await still()).toBe('none'); as(null); expect(await still()).toBe('signed_out')
    phone(900); state.fail = (t, op) => (t === 'staff_members' && op === 'select' ? 'connection lost' : null); expect((await call(STILL, 'GET')).status).toBe(500)
  })
  it('when a login began is its first way in, not the last refresh; a token that says nothing counts as old', () => { phone(900); expect(Math.floor(Date.now() / 1000) - beganAt(state.token)!).toBeGreaterThan(898); expect(beganAt('nonsense')).toBeNull() })

  const shell = async (path: string, answer: (c: Call) => Answer) => { const k = await screens(`export { default as S } from '@/app/staff/StaffShell'`, answer); k.kit.path = path; await k.open(k.React.createElement(k.X.S, null, 'the page')); return k }
  it('the app leaves within a minute of being switched off, and not for a bad signal or for an owner', async () => {
    for (const [a, gone] of [[{ body: { state: 'off' } }, true], [{ body: { state: 'ok' } }, false], [{ body: { state: 'none' } }, false], [{ status: 500 }, false], ['dropped', false]] as Array<[Answer, boolean]>) { const k = await shell('/staff/portal/more', () => a); expect(k.asked('/portal/session')).toBe(1); expect(k.kit.out, JSON.stringify(a)).toEqual(gone ? ['local'] : []); await k.close() }
    const k = await shell('/staff/portal/more', () => ({ body: { state: 'signed_out' } })); expect(k.kit.out).toEqual([]); await k.close()
  })
  it('"Sign out of all my phones" takes two taps, and says so when it did not work', async () => {
    let up = false; const k = await shell('/staff/portal/more', c => (c.url.includes('sign-out-all') && !up ? { status: 500 } : { body: { state: 'ok', ok: true } }))
    await k.press('Sign out of all my phones'); expect(k.asked('/portal/sign-out-all', 'POST')).toBe(0); await k.press('Yes, sign out everywhere'); expect(k.text()).toContain('did not save'); expect(k.kit.out).toEqual([])
    up = true; await k.press('Yes, sign out everywhere'); expect(k.kit.out).toEqual(['local']); await k.close()
  })
  it('the owner’s switch takes two taps to turn off, and a failure is said', async () => {
    let up = false; const k = await screens(`export { AppAccess } from '@/components/staff/AppAccess'`, () => (up ? { body: { ok: true } } : { status: 500, body: { error: 'Press it again.' } })); let changed = 0
    await k.open(k.React.createElement(k.X.AppAccess, { staffId: SAM, name: 'Sam', on: true, onChanged: () => { changed++ } }))
    await k.press('Switch off app access'); expect(k.asked('/access', 'POST')).toBe(0); await k.press('Yes, switch it off'); expect(k.text()).toContain('Press it again.'); expect(changed).toBe(0)
    up = true; await k.press('Yes, switch it off'); expect(k.text()).toContain('signed out on every phone'); expect(changed).toBe(1); expect(k.calls.at(-1)!.body).toEqual({ on: false }); await k.close()
  })
  it('signing out empties what this phone kept, before and after, so an answer on its way is not left behind', async () => {
    let wiped = 0; const k = await shell('/staff/portal/more', () => ({ body: { state: 'ok' } })); vi.stubGlobal('caches', { keys: async () => ['staff-v1-data', 'other'], delete: async (n: string) => { expect(n).toBe('staff-v1-data'); wiped++; return true } })
    await k.press('Sign out'); expect(wiped).toBe(2); expect(k.kit.out).toEqual(['this login']); await k.close()
  })
  it('the agreed addresses do the same, and Home and Shifts say whose answer they are', async () => {
    as('u-owner'); expect((await call(LOGINS, 'POST', { staff_id: SAM, do: 'off' })).body).toEqual({ ok: true, portal_enabled: false }); expect(of(SAM).portal_enabled).toBe(false); expect((await call(LOGINS, 'POST', { staff_id: SAM, do: 'on' })).status).toBe(200); expect(of(SAM).portal_enabled).toBe(true)
    phone(-1); const r = await (SHIFTS as unknown as (r: Request) => Promise<Response>)(new Request('http://t/x')); expect(r.headers.get('X-Aria-For')).toBe(SAM)
    // The whole roster is the one the page asks for. Without its owner's name on it the worker drops it at the next open of Home (portal run 2).
    const whole = await (SHIFTS as unknown as (r: Request) => Promise<Response>)(new Request('http://t/x?view=roster')); expect(whole.status).toBe(200); expect(whole.headers.get('X-Aria-For')).toBe(SAM)
  })
})
