import { beforeEach, describe, expect, it, vi } from 'vitest'
/**
 * TEAM-8, the safety lane — the staff app: who gets in, whose message, whose days, and what a phone that is lost can still do.
 * MUTATIONS, each run and red, are listed in /home/claude/reports/team8/safe.md and in the commits.
 */
vi.mock('@/lib/supabase-admin', async () => ({ supabaseAdmin: (await import('./team3-fake-db')).fakeDb }))
vi.mock('@/lib/supabase-server', async () => { const { fakeDb } = await import('./team3-fake-db'); return { createServerSupabaseClient: () => fakeDb } })
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Melbourne' }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, f: unknown) => f }))
vi.mock('./notices-store', () => ({ syncNotices: async () => ({}), noticeNow: async () => undefined }))
vi.mock('@/lib/clicksend', () => ({ sendSMS: async () => null }))
import { reset, rowsOf, state } from './team3-fake-db'
import { NOTICE_THREADS } from './notices'
import { POST as REPLY } from '@/app/api/staff/portal/messages/route'
import { GET as MAIL } from '@/app/api/staff/messages/route'
import { PATCH as OPENED } from '@/app/api/staff/messages/[id]/route'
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
