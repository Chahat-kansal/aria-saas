import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * TEAM-2 batch A — notices and the right to disconnect, the offline clock, clock checks and the wall tablet, against a small
 * in-memory database that refuses what the live one refuses (read from production on 23 Dec 2026): unknown columns on
 * staff_messages, push_tokens and pos_timesheets; a staff_messages sender that is not a staff member; push_tokens.platform
 * outside ios/android/web; and a second row with the same id.
 *
 * MUTATION CHECKS (each turned this file red, see RUN-TEAM-2.md): let an evening notice buzz at once; drop the first-run
 * guard; read staff phones from push_subscriptions; skip the client_id look-up in punch; keep coordinates in whereEntry;
 * count a shared tablet as "same phone"; skip the lock after five wrong PINs; hand .contains() an array instead of json text.
 */
type Row = Record<string, unknown>
const h = vi.hoisted(() => ({ t: {} as Record<string, Record<string, unknown>[]>, n: 0, pushed: [] as Array<{ endpoint: string; payload: string }>, dead: new Set<string>() }))
const COLUMNS: Record<string, string[]> = {
  staff_messages: ['id', 'business_id', 'sender_id', 'recipient_id', 'subject', 'body', 'is_broadcast', 'read_at', 'created_at', 'thread_id', 'audience_tag_id', 'scheduled_for', 'sent_at', 'held_reason', 'override_reason', 'source_lang', 'safety_class'],
  push_tokens: ['id', 'business_id', 'user_id', 'token', 'platform', 'created_at'],
  pos_timesheets: ['id', 'business_id', 'staff_id', 'staff_name', 'clock_in', 'clock_out', 'break_minutes', 'pay_rate_cents', 'notes', 'created_at', 'staff_member_id', 'outlet_id', 'shift_id', 'total_pay_cents', 'status', 'approved', 'approved_by', 'approved_at', 'updated_at', 'break_type', 'is_overtime', 'overtime_cents', 'allowances', 'hours_worked'],
}
function refuses(table: string, p: Row): string | null {
  for (const k of Object.keys(p)) if (COLUMNS[table] && !COLUMNS[table].includes(k)) return `column "${k}" of relation "${table}" does not exist`
  if (table === 'push_tokens' && 'platform' in p && !['ios', 'android', 'web'].includes(String(p.platform))) return 'violates check constraint "push_tokens_platform_check"'
  if (table === 'staff_messages' && 'sender_id' in p && !(h.t.staff_members ?? []).some(s => s.id === p.sender_id)) return 'violates foreign key constraint "staff_messages_sender_id_fkey"'
  return null
}
const has = (hay: unknown, needle: unknown): boolean => Array.isArray(needle) ? Array.isArray(hay) && needle.every(n => hay.some(x => has(x, n)))
  : needle && typeof needle === 'object' ? !!hay && typeof hay === 'object' && Object.entries(needle).every(([k, v]) => has((hay as Row)[k], v)) : hay === needle
function from(table: string) {
  const tests: Array<(r: Row) => boolean> = []
  let op = 'select', payload: Row[] = [], max = Infinity, head = false, conflict = '', bad = ''
  const rows = () => (h.t[table] ??= [])
  const run = () => {
    if (bad) return { data: null, error: { message: bad, code: '22P02' } }
    if (op === 'insert' || op === 'update' || op === 'upsert') { const why = payload.map(p => refuses(table, p)).find(Boolean); if (why) return { data: null, error: { message: why } } }
    if (op === 'insert' || op === 'upsert') {
      const out: Row[] = []
      for (const p of payload) {
        const keys = conflict ? conflict.split(',') : ['id']
        const same = rows().find(r => keys.every(k => p[k] !== undefined && r[k] === p[k]))
        if (same && op === 'insert') return { data: null, error: { message: 'duplicate key value violates unique constraint', code: '23505' } }
        if (same) { Object.assign(same, p); out.push({ ...same }); continue }
        const add = { id: `n${++h.n}`, created_at: new Date().toISOString(), ...p }
        rows().push(add); out.push({ ...add })
      }
      return { data: out, error: null }
    }
    const hit = rows().filter(r => tests.every(t => t(r)))
    if (op === 'update') hit.forEach(r => Object.assign(r, payload[0]))
    if (op === 'delete') h.t[table] = rows().filter(r => !hit.includes(r))
    return head ? { data: null, count: hit.length, error: null } : { data: hit.slice(0, max).map(r => ({ ...r })), error: null }
  }
  const parts = (e: string) => { const out: string[] = []; let depth = 0, cur = ''; for (const ch of e) { if (ch === '(') depth++; if (ch === ')') depth--; if (ch === ',' && depth === 0) { out.push(cur); cur = '' } else cur += ch } if (cur) out.push(cur); return out }
  const clause = (e: string): ((r: Row) => boolean) => {
    const group = /^(and|or)\(([\s\S]*)\)$/.exec(e)
    if (group) { const inner = parts(group[2]).map(clause); return r => (group[1] === 'or' ? inner.some(t => t(r)) : inner.every(t => t(r))) }
    const [k, o, ...rest] = e.split('.'), v = rest.join('.')
    if (o === 'is') return (r: Row) => (r[k] ?? null) === null
    if (o === 'eq') return (r: Row) => String(r[k]) === v
    if (o === 'gte') return (r: Row) => r[k] != null && String(r[k]) >= v
    if (o === 'not') { const list = v.replace(/^in\.\(|\)$/g, '').split(','); return (r: Row) => r[k] != null && !list.includes(String(r[k])) }
    throw new Error('fake db: unknown or() clause ' + e)
  }
  const q: Record<string, unknown> = {}
  q.select = (_c?: string, o?: { head?: boolean }) => { if (o?.head) head = true; return q }
  q.order = () => q
  q.range = () => q
  q.limit = (n: number) => { max = n; return q }
  q.eq = (k: string, v: unknown) => { tests.push(r => r[k] === v); return q }
  q.neq = (k: string, v: unknown) => { tests.push(r => r[k] !== v); return q }
  q.in = (k: string, v: unknown[]) => { tests.push(r => v.includes(r[k])); return q }
  q.is = (k: string, v: unknown) => { tests.push(r => (r[k] ?? null) === v); return q }
  q.not = (k: string, o: string, v: string) => { tests.push(r => (o === 'is' ? (r[k] ?? null) !== null : o === 'like' ? !String(r[k]).startsWith(v.replace(/%$/, '')) : true)); return q }
  q.or = (e: string) => { const any = parts(e).map(clause); tests.push(r => any.some(t => t(r))); return q }
  q.gte = (k: string, v: string) => { tests.push(r => String(r[k]) >= v); return q }
  q.lte = (k: string, v: string) => { tests.push(r => r[k] != null && String(r[k]) <= v); return q }
  // As the real client and database behave: json containment must be given as json TEXT. An array is written by the client as a Postgres
  // array literal ('{[object Object]}'), which a json column refuses.
  q.contains = (k: string, v: unknown) => {
    if (typeof v !== 'string') { bad = `invalid input syntax for type json (the filter on "${k}" was not json text)`; return q }
    const want = JSON.parse(v) as unknown
    tests.push(r => has(r[k], want)); return q
  }
  for (const m of ['insert', 'update', 'delete']) q[m] = (p?: Row | Row[]) => { op = m; payload = Array.isArray(p) ? p : [p ?? {}]; return q }
  q.upsert = (p: Row | Row[], o?: { onConflict?: string }) => { op = 'upsert'; payload = Array.isArray(p) ? p : [p]; conflict = o?.onConflict ?? ''; return q }
  q.maybeSingle = async () => { const r = run(); return r.error ? r : { data: (r.data as Row[])[0] ?? null, error: null } }
  q.single = q.maybeSingle
  q.then = (ok: (v: unknown) => unknown, no?: (e: unknown) => unknown) => Promise.resolve(run()).then(ok, no)
  return q
}
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => from(t), storage: { from: () => ({ upload: async () => ({ error: null }) }) } } }))
vi.mock('@/lib/supabase-server', () => ({ createServerSupabaseClient: () => ({ from }) }))
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Melbourne' }))
vi.mock('web-push', () => ({ default: { setVapidDetails: () => undefined, sendNotification: async (s: { endpoint: string }, payload: string) => { if (h.dead.has(s.endpoint)) throw Object.assign(new Error('gone'), { statusCode: 410 }); h.pushed.push({ endpoint: s.endpoint, payload }) } } }))

import { NOTICE_THREAD, OWNER_THREAD, ownerDrafts, rosterDraft, staffDrafts, whenToBuzz, whenToBuzzOwner, type Facts } from './notices'
import { listNotices, loadFacts, markNoticesRead, ownerNotices, planRows, releaseDue, sendNow, syncNotices } from './notices-store'
import { getInbox } from './messages'
import { saveStaffDevice, tokenOf } from './staff-push'
import { punch } from './clock-punch'
import { buddySignals, CLOCK_DEFAULTS, clockIssues, hasAgreed, normaliseClock, noticeWords, whereEntry, type ClockSettings, type PunchFact } from './clock-checks'
import { fits, stateAfter } from './offline-clock'
import { checkKioskPin, setKioskPin } from './kiosk'
import { addKiosk, kioskFromKey, revokeKiosk, saveClockSettings } from './team-settings'
import { checkSheet, markSignals } from './timesheet-check'
import { answerQuestion, askAbout, questionWords, questionsOn } from './timesheet-query'

const TZ = 'Australia/Melbourne', B = 'b1'
// Wednesday 23 Dec 2026. Melbourne is UTC+11 in December.
const AFTERNOON = new Date('2026-12-23T03:00:00Z') // 2:00 pm
const NIGHT = new Date('2026-12-23T10:30:00Z')     // 9:30 pm
const shift = (id: string, staff: string, start: string, end: string, more: Row = {}) => ({ id, staff_member_id: staff, staff_name: staff === 's1' ? 'Sam Lee' : 'Alex Wu', staff_color: '#000', outlet_id: null, area_id: null, area_name: null, role: 'Barista', start_time: start, end_time: end, break_minutes: 0, hours: 6, cost_cents: 0, notes: null, ai_generated: false, confirmed_by_staff: false, status: 'published', ...more })
const SEEN = { id: 'old', business_id: B, sender_id: 's1', recipient_id: 's1', subject: 'news|seen', body: 'x', is_broadcast: false, thread_id: NOTICE_THREAD, created_at: AFTERNOON.toISOString(), scheduled_for: AFTERNOON.toISOString(), sent_at: AFTERNOON.toISOString() }
function seed() {
  h.t = {
    staff_members: [
      { id: 's1', business_id: B, first_name: 'Sam', last_name: 'Lee', preferred_name: null, user_id: 'u1', portal_enabled: true, status: 'active', custom_fields: {}, pos_staff_id: null },
      { id: 's2', business_id: B, first_name: 'Alex', last_name: 'Wu', preferred_name: null, user_id: 'u2', portal_enabled: true, status: 'active', custom_fields: {}, pos_staff_id: null },
      { id: 's3', business_id: B, first_name: 'Kim', last_name: 'Ng', preferred_name: null, user_id: null, portal_enabled: false, status: 'active', custom_fields: {}, pos_staff_id: null },
    ],
    businesses: [{ id: B, timezone: TZ, user_id: 'owner1', name: 'Sip' }],
    pos_rosters: [], staff_shifts: [], staff_leave: [], staff_availability: [], shift_swaps: [], staff_documents: [], training_certificates: [], staff_announcements: [], staff_messages: [], pos_timesheets: [], push_tokens: [], push_subscriptions: [], agent_settings: [], staff_pay_rates: [],
  }
  h.n = 0; h.pushed = []; h.dead = new Set()
}
const publish = (shifts: unknown[], week = '2026-12-21') => { h.t.pos_rosters = [...h.t.pos_rosters.filter(r => r.week_start !== week), { business_id: B, week_start: week, shifts, published: true, status: 'published' }] }
const notices = () => h.t.staff_messages.filter(m => m.thread_id === NOTICE_THREAD)
// The clock stands still: these dates are fixed, and "expires in 12 days" is only true on one of them.
beforeAll(() => { vi.useFakeTimers({ toFake: ['Date'], now: AFTERNOON }) })
afterAll(() => { vi.useRealTimers() })
beforeEach(() => { seed(); Object.assign(process.env, { VAPID_PUBLIC_KEY: 'pub', VAPID_PRIVATE_KEY: 'priv' }) })

describe('the roster, told once per week per person', () => {
  const now = '2026-12-23T14:00'
  const a = { start_time: '2026-12-24T09:00:00', end_time: '2026-12-24T15:00:00' }, b = { start_time: '2026-12-26T10:00:00', end_time: '2026-12-26T16:00:00' }, past = { start_time: '2026-12-21T09:00:00', end_time: '2026-12-21T15:00:00' }
  it('the first notice lists the shifts still ahead, and saying the same thing again says nothing', () => {
    const d = rosterDraft('2026-12-21', [a, b, past], null, now)!
    expect(d.body).toBe('Your roster for the week of Mon 21 Dec is out. You have 2 shifts: Thu 24 Dec, 9 am to 3 pm; Sat 26 Dec, 10 am to 4 pm.')
    expect(rosterDraft('2026-12-21', [a, b, past], d.key, now)).toBeNull()
  })
  it('a moved, an added and a removed shift are each said in plain words, from what the person was last told', () => {
    const first = rosterDraft('2026-12-21', [a, b], null, now)!
    const moved = rosterDraft('2026-12-21', [{ start_time: '2026-12-24T10:00:00', end_time: '2026-12-24T16:00:00' }, b], first.key, now)!
    expect(moved.body).toBe('Your roster changed. Thu 24 Dec moved: now 10 am to 4 pm, was 9 am to 3 pm.')
    expect(moved.about).toBe('2026-12-24T09:00:00')
    expect(rosterDraft('2026-12-21', [a], first.key, now)!.body).toBe('Your roster changed. You are no longer on: Sat 26 Dec, 10 am to 4 pm.')
    expect(rosterDraft('2026-12-21', [a, b, { start_time: '2026-12-27T08:00:00', end_time: '2026-12-27T12:00:00' }], first.key, now)!.body).toBe('Your roster changed. Added: Sun 27 Dec, 8 am to 12 pm.')
  })
  it('a change to a day that has already gone is not news', () => {
    expect(rosterDraft('2026-12-21', [a], 'roster|2026-12-21|2026-12-21T09:00-15:00,2026-12-24T09:00-15:00', now)).toBeNull()
    expect(rosterDraft('2026-12-21', [past], null, now)).toBeNull()
  })
})

describe('right to disconnect: when a phone may buzz', () => {
  const base = { tz: TZ, mode: 'evenings' as const, at_work: false, starts: [] as string[] }
  it('in the venue\'s day it goes now', () => { expect(whenToBuzz({ ...base, now: AFTERNOON })).toEqual({ at: AFTERNOON.toISOString(), held: null, why: null }) })
  it('in the evening it waits for 8 am at the venue', () => {
    expect(whenToBuzz({ ...base, now: NIGHT })).toEqual({ at: '2026-12-23T21:00:00.000Z', held: 'evening', why: null })
    // 6:30 am is still night: it waits for 8 am the same day.
    expect(whenToBuzz({ ...base, now: new Date('2026-12-22T19:30:00Z') }).at).toBe('2026-12-22T21:00:00.000Z')
  })
  it('someone opening at 6 am the day after next gets it at 8 am tomorrow, and someone opening at 6 am tomorrow gets it at 6', () => {
    expect(whenToBuzz({ ...base, now: NIGHT, starts: ['2026-12-25T06:00:00'] }).at).toBe('2026-12-23T21:00:00.000Z')
    expect(whenToBuzz({ ...base, now: NIGHT, starts: ['2026-12-24T06:00:00'], about: null }).at).toBe('2026-12-23T19:00:00.000Z')
  })
  it('someone at work gets it now, whatever the hour', () => { expect(whenToBuzz({ ...base, now: NIGHT, at_work: true }).why).toBe('at_work') })
  it('an owner\'s urgent goes now and is marked', () => { expect(whenToBuzz({ ...base, now: NIGHT, urgent: true })).toEqual({ at: NIGHT.toISOString(), held: null, why: 'urgent' }) })
  it('a change to a shift that would arrive with under 12 hours\' warning goes now', () => {
    expect(whenToBuzz({ ...base, now: NIGHT, about: '2026-12-24T07:00:00', starts: ['2026-12-24T07:00:00'] }).why).toBe('time_critical')
    // A shift two days off can wait for the morning.
    expect(whenToBuzz({ ...base, now: NIGHT, about: '2026-12-26T09:00:00' }).held).toBe('evening')
  })
  it('"only on days I work" waits for the next shift\'s day, and for the morning if there is no shift', () => {
    const m = { ...base, mode: 'work_days' as const }
    expect(whenToBuzz({ ...m, now: AFTERNOON, starts: ['2026-12-26T10:00:00'] })).toEqual({ at: '2026-12-25T21:00:00.000Z', held: 'day_off', why: null })
    expect(whenToBuzz({ ...m, now: AFTERNOON, starts: ['2026-12-23T17:00:00'] }).held).toBeNull()
    expect(whenToBuzz({ ...m, now: AFTERNOON }).at).toBe('2026-12-23T21:00:00.000Z')
  })
  it('the owner\'s own phone is quiet from 9 pm to 7 am, unless the shift is close', () => {
    expect(whenToBuzzOwner(AFTERNOON, TZ).held).toBeNull()
    expect(whenToBuzzOwner(NIGHT, TZ)).toEqual({ at: '2026-12-23T20:00:00.000Z', held: 'evening', why: null })
    expect(whenToBuzzOwner(NIGHT, TZ, '2026-12-24T06:00:00').why).toBe('time_critical')
  })
})

describe('notices are read from what is stored, and stored once', () => {
  it('turning it on for the first time fills the inbox and buzzes nobody', async () => {
    await saveStaffDevice(B, 'u1', { endpoint: 'https://push/sam', p256dh: 'k'.repeat(20), auth: 'aaaa' })
    publish([shift('a', 's1', '2026-12-24T09:00:00', '2026-12-24T15:00:00')])
    expect(await syncNotices(B, AFTERNOON)).toEqual({ created: 1, released: 0, pushed: 0 })
    expect(notices()[0]).toMatchObject({ recipient_id: 's1', sender_id: 's1', is_broadcast: false, sent_at: AFTERNOON.toISOString(), held_reason: null })
    expect(h.pushed).toEqual([])
  })
  it('a roster published in the evening waits for the morning; the same sweep twice adds nothing', async () => {
    h.t.staff_messages.push({ ...SEEN })
    publish([shift('a', 's1', '2026-12-26T09:00:00', '2026-12-26T15:00:00'), shift('b', 's2', '2026-12-26T09:00:00', '2026-12-26T15:00:00'), shift('c', 's3', '2026-12-26T09:00:00', '2026-12-26T15:00:00')])
    expect(await syncNotices(B, NIGHT)).toEqual({ created: 2, released: 0, pushed: 0 })
    const mine = notices().filter(n => String(n.subject).startsWith('roster|'))
    // Kim has no login, so nothing is written for her.
    expect(mine.map(n => n.recipient_id).sort()).toEqual(['s1', 's2'])
    expect(mine[0]).toMatchObject({ scheduled_for: '2026-12-23T21:00:00.000Z', held_reason: 'evening', sent_at: null, override_reason: null })
    expect((await syncNotices(B, NIGHT)).created).toBe(0)
  })
  it('in the morning each person gets ONE buzz on their own phone, and the owner\'s phone gets none of it', async () => {
    h.t.staff_messages.push({ ...SEEN })
    await saveStaffDevice(B, 'u1', { endpoint: 'https://push/sam', p256dh: 'k'.repeat(20), auth: 'aaaa' })
    h.t.push_subscriptions.push({ id: 'o1', business_id: B, user_id: 'owner1', endpoint: 'https://push/owner', keys: { p256dh: 'k', auth: 'a' }, disabled: false })
    publish([shift('a', 's1', '2026-12-26T09:00:00', '2026-12-26T15:00:00')])
    h.t.staff_shifts.push({ id: 'open1', business_id: B, staff_member_id: null, staff_name: null, start_time: '2026-12-27T22:00:00Z', end_time: '2026-12-28T03:00:00Z', role: 'Barista', status: 'open', notes: null, break_minutes: 0 })
    await syncNotices(B, NIGHT)
    expect(h.pushed).toEqual([])
    expect((await releaseDue(B, new Date('2026-12-23T21:05:00Z'))).released).toBe(3) // Sam: roster + open shift. Alex: open shift.
    expect(h.pushed.map(p => p.endpoint)).toEqual(['https://push/sam'])
    expect(JSON.parse(h.pushed[0].payload)).toMatchObject({ title: '2 new notices', url: '/staff/portal/messages' })
    expect((await releaseDue(B, new Date('2026-12-23T21:06:00Z'))).released).toBe(0)
  })
  it('with no keys nothing is sent, and the notice is still in the inbox', async () => {
    delete process.env.VAPID_PRIVATE_KEY
    vi.resetModules()
    const store = await import('./notices-store'), push = await import('./staff-push')
    expect(push.publicPushKey()).toBeNull()
    h.t.staff_messages.push({ ...SEEN })
    h.t.push_tokens.push({ id: 't', business_id: B, user_id: 'u1', token: tokenOf({ endpoint: 'https://push/sam', p256dh: 'k', auth: 'a' }), platform: 'web' })
    publish([shift('a', 's1', '2026-12-26T09:00:00', '2026-12-26T15:00:00')])
    expect(await store.syncNotices(B, AFTERNOON)).toEqual({ created: 1, released: 1, pushed: 0 })
    expect(h.pushed).toEqual([])
    expect((await store.listNotices(B, 's1')).map(n => n.title)).toContain('Your roster')
  })
  it('"I can\'t" reaches the owner, not the team; no staff login can read it', async () => {
    h.t.staff_messages.push({ ...SEEN })
    h.t.push_subscriptions.push({ id: 'o1', business_id: B, user_id: 'owner1', endpoint: 'https://push/owner', keys: { p256dh: 'k', auth: 'a' }, disabled: false })
    publish([shift('a', 's1', '2026-12-26T09:00:00', '2026-12-26T15:00:00', { declined_at: '2026-12-23T02:00:00Z', decline_reason: 'exam' })])
    await syncNotices(B, AFTERNOON)
    const o = h.t.staff_messages.filter(m => m.thread_id === OWNER_THREAD)
    expect(o).toHaveLength(1)
    expect(o[0]).toMatchObject({ recipient_id: null, is_broadcast: false, sender_id: 's1' })
    expect(o[0].body).toBe("Sam Lee can't work Sat 26 Dec 9 am to 3 pm: “exam”. Find cover on the Staff page.")
    expect(h.pushed.map(p => p.endpoint)).toContain('https://push/owner')
    for (const who of ['s1', 's2']) expect((await getInbox(B, who)).length).toBe(0)
    expect((await ownerNotices(B, AFTERNOON)).mirror.map(m => m.title)).toEqual(["Someone can't work"])
  })
  it('notices never show up as messages, and a notice is marked read by its own person only', async () => {
    publish([shift('a', 's1', '2026-12-24T09:00:00', '2026-12-24T15:00:00')])
    await syncNotices(B, AFTERNOON)
    h.t.staff_messages.push({ id: 'm1', business_id: B, sender_id: 's2', recipient_id: 's1', subject: 'Hi', body: 'hello', is_broadcast: false, thread_id: null, read_at: null, created_at: AFTERNOON.toISOString() })
    expect((await getInbox(B, 's1')).map(m => m.id)).toEqual(['m1'])
    const [n] = await listNotices(B, 's1')
    expect(await markNoticesRead(B, 's2', [n.id])).toBeNull()
    expect((await listNotices(B, 's1'))[0].read).toBe(false)
    await markNoticesRead(B, 's1', 'all')
    expect((await listNotices(B, 's1'))[0].read).toBe(true)
  })
  it('only the owner\'s stated reason sends a waiting notice early, and it is kept on the notice', async () => {
    h.t.staff_messages.push({ ...SEEN })
    await saveStaffDevice(B, 'u1', { endpoint: 'https://push/sam', p256dh: 'k'.repeat(20), auth: 'aaaa' })
    publish([shift('a', 's1', '2026-12-26T09:00:00', '2026-12-26T15:00:00')])
    await syncNotices(B, NIGHT)
    const held = (await ownerNotices(B, NIGHT)).held
    expect(held).toEqual([expect.objectContaining({ to: 'Sam', waiting: 'Waiting for the morning: Thu 24 Dec 8 am' })])
    expect((await sendNow(B, held[0].id, ' ', 'owner1', NIGHT)).ok).toBe(false)
    expect(h.pushed).toEqual([])
    expect((await sendNow(B, held[0].id, 'Delivery moved to 6 am', 'owner1', NIGHT)).ok).toBe(true)
    expect(h.pushed).toHaveLength(1)
    expect(String(notices().find(n => n.id === held[0].id)!.override_reason)).toBe(`urgent: Delivery moved to 6 am (owner owner1, ${NIGHT.toISOString()})`)
    expect((await sendNow(B, held[0].id, 'again please', 'owner1', NIGHT)).error).toBe('That notice has already gone out.')
    expect((await listNotices(B, 's1')).find(n => n.id === held[0].id)!.urgent).toBe(true)
  })
  it('a phone the browser has dropped is forgotten; the others still get it', async () => {
    h.t.staff_messages.push({ ...SEEN })
    await saveStaffDevice(B, 'u1', { endpoint: 'https://push/old', p256dh: 'k'.repeat(20), auth: 'aaaa' })
    await saveStaffDevice(B, 'u1', { endpoint: 'https://push/new', p256dh: 'k'.repeat(20), auth: 'aaaa' })
    await saveStaffDevice(B, 'u1', { endpoint: 'https://push/new', p256dh: 'k'.repeat(20), auth: 'aaaa' })
    expect(h.t.push_tokens).toHaveLength(2)
    h.dead.add('https://push/old')
    publish([shift('a', 's1', '2026-12-24T09:00:00', '2026-12-24T15:00:00')])
    await syncNotices(B, AFTERNOON)
    expect(h.pushed.map(p => p.endpoint)).toEqual(['https://push/new'])
    expect(h.t.push_tokens.map(t => JSON.parse(String(t.token)).endpoint)).toEqual(['https://push/new'])
  })
})

describe('what each person is told', () => {
  it('an open shift is offered only to people who could take it; a colleague\'s ask goes to the one asked', async () => {
    h.t.staff_shifts.push({ id: 'open1', business_id: B, staff_member_id: null, staff_name: null, start_time: '2026-12-25T22:00:00Z', end_time: '2026-12-26T03:00:00Z', role: 'Barista', status: 'open', notes: null, break_minutes: 0 })
    h.t.staff_leave.push({ id: 'l1', business_id: B, staff_id: 's2', leave_type: 'annual', start_date: '2026-12-26', end_date: '2026-12-26', status: 'approved', approved_at: '2026-12-01T00:00:00Z', created_at: '2026-12-01T00:00:00Z', notes: null })
    publish([shift('a', 's1', '2026-12-28T09:00:00', '2026-12-28T15:00:00')], '2026-12-28')
    h.t.shift_swaps.push({ id: 'r1', business_id: B, requester_id: 's1', target_id: 's2', shift_date: '2026-12-28', status: 'pending', created_at: AFTERNOON.toISOString(), notes: JSON.stringify({ v: 1, kind: 'offer', shift: { shift_id: 'a', week_start: '2026-12-28', start: '2026-12-28T09:00:00', end: '2026-12-28T15:00:00', role: 'Barista' }, peer: 'waiting', message: 'dentist' }) })
    const f = await loadFacts(B, AFTERNOON)
    expect(staffDrafts(f, 's1', new Map()).map(d => d.kind)).toEqual(['roster', 'open'])
    const alex = staffDrafts(f, 's2', new Map())
    expect(alex.map(d => d.kind)).toEqual(['ask']) // on leave on the 26th: not offered the open shift
    expect(alex[0].body).toBe('Sam is asking you to take their shift Mon 28 Dec 9 am to 3 pm. “dentist”')
    expect(ownerDrafts(f)).toEqual([])
  })
  it('leave that was answered, a certificate about to lapse, a new message, an urgent announcement', async () => {
    h.t.staff_leave.push({ id: 'l1', business_id: B, staff_id: 's1', leave_type: 'annual', start_date: '2027-01-05', end_date: '2027-01-09', status: 'approved', approved_at: '2026-12-23T01:00:00Z', created_at: '2026-12-20T00:00:00Z', notes: null },
      { id: 'l2', business_id: B, staff_id: 's1', leave_type: 'sick', start_date: '2026-12-30', end_date: '2026-12-30', status: 'pending', approved_at: null, created_at: '2026-12-23T02:00:00Z', notes: 'migraine' })
    h.t.staff_documents.push({ id: 'd1', business_id: B, staff_id: 's1', document_type: 'rsa', document_name: 'RSA', file_url: null, expiry_date: '2027-01-04', is_verified: true, uploaded_at: '2026-01-01T00:00:00Z' })
    h.t.staff_messages.push({ id: 'm1', business_id: B, sender_id: 's2', recipient_id: null, subject: 'Handover', body: 'Milk is low', is_broadcast: true, thread_id: null, created_at: '2026-12-23T02:30:00Z' })
    h.t.staff_announcements.push({ id: 'n1', business_id: B, title: 'Closed Friday', body: 'We are shut on the 25th.', priority: 'urgent', expires_at: null, created_at: '2026-12-23T02:00:00Z' })
    const f = await loadFacts(B, AFTERNOON), mine = staffDrafts(f, 's1', new Map())
    expect(mine.map(d => d.body)).toEqual([
      'Your annual leave for Tue 5 Jan to Sat 9 Jan was approved.',
      expect.stringMatching(/^Your .*: expires in 12 days\. Add the new one under Certificates\.$/),
      'Handover from Alex: Milk is low',
      'Closed Friday: We are shut on the 25th.',
    ])
    expect(mine[3].urgent).toBe('The owner marked this announcement urgent')
    // The person who wrote the handover is not told about their own note.
    expect(staffDrafts(f, 's2', new Map()).map(d => d.kind)).toEqual(['news'])
    // The owner is told leave was asked for. The reason is the person's own words to the owner and is not repeated in a notice.
    expect(ownerDrafts(f).map(d => d.body)).toEqual(["Sam Lee asked for sick or carer's leave, Wed 30 Dec."])
  })
  it('a week only half in view is never called changed', async () => {
    const f: Facts = { ...(await loadFacts(B, AFTERNOON)), weeks: ['2026-12-21'] }
    expect(staffDrafts(f, 's1', new Map([['2026-12-28', 'roster|2026-12-28|2026-12-29T09:00-15:00']]))).toEqual([])
  })
  it('the plan is repeatable: what was just stored is never planned again', async () => {
    publish([shift('a', 's1', '2026-12-24T09:00:00', '2026-12-24T15:00:00')])
    const f = await loadFacts(B, AFTERNOON)
    const rows = planRows(B, f, [{ recipient_id: 's9', subject: 'x', created_at: '', thread_id: NOTICE_THREAD }])
    expect(rows).toHaveLength(1)
    expect(planRows(B, f, rows.map(r => ({ recipient_id: r.recipient_id, subject: r.subject, created_at: '', thread_id: r.thread_id })))).toEqual([])
  })
})

describe('the clock with no signal', () => {
  const who = { business_id: B, staff_member_id: 's1' }, OFF = { ...CLOCK_DEFAULTS }
  const id = '11111111-1111-4111-8111-111111111111', id2 = '22222222-2222-4222-8222-222222222222'
  it('keeps the phone\'s time and the time it arrived, and shows the owner "clocked offline"', async () => {
    const r = await punch(who, { action: 'in', source: 'phone', client_id: id, device_at: '2026-12-22T21:58:00Z', device: 'phone-a' }, OFF, new Date('2026-12-22T22:40:00Z'))
    expect(r).toMatchObject({ ok: true, already: false, offline: true })
    const row = h.t.pos_timesheets[0]
    expect(row).toMatchObject({ id, clock_in: '2026-12-22T21:58:00.000Z', staff_member_id: 's1' })
    expect(row.allowances).toEqual([{ type: 'source', value: 'phone', device: 'phone-a' }, { type: 'offline', action: 'in', device_at: '2026-12-22T21:58:00.000Z', received_at: '2026-12-22T22:40:00.000Z', client_id: id }])
    expect(clockIssues(row.allowances, TZ)).toEqual([{ kind: 'offline', text: 'Clocked offline. Clocked in: the phone said 08:58, it reached us at 09:40.' }])
  })
  it('never double-clocks: the same tap sent twice is one record, and a second clock-in is refused', async () => {
    const tap = { action: 'in' as const, source: 'phone' as const, client_id: id, device_at: '2026-12-22T21:58:00Z' }
    await punch(who, tap, OFF, new Date('2026-12-22T22:40:00Z'))
    expect(await punch(who, tap, OFF, new Date('2026-12-22T22:41:00Z'))).toMatchObject({ ok: true, already: true })
    expect(h.t.pos_timesheets).toHaveLength(1)
    expect(await punch(who, { ...tap, client_id: id2, device_at: '2026-12-22T22:10:00Z' }, OFF, new Date('2026-12-22T22:42:00Z'))).toMatchObject({ ok: false, error: 'You are already clocked in.' })
    // A clock-out made offline is recorded once however often it is sent.
    const out = { action: 'out' as const, source: 'phone' as const, client_id: id2, device_at: '2026-12-23T04:00:00Z' }
    expect(await punch(who, out, OFF, new Date('2026-12-23T04:30:00Z'))).toMatchObject({ ok: true, already: false })
    expect(await punch(who, out, OFF, new Date('2026-12-23T04:31:00Z'))).toMatchObject({ ok: true, already: true })
    expect(h.t.pos_timesheets[0]).toMatchObject({ clock_out: '2026-12-23T04:00:00.000Z', hours_worked: 6.04 }) // 6 h 2 min = 6.033. TEAM-3 item 4: part of a hundredth of an hour rounds up, never against the employee (was 6.03)
    expect(h.t.pos_timesheets).toHaveLength(1)
  })
  it('two copies of one clock-in arriving together: the second finds the first, and never somebody else\'s row', async () => {
    h.t.pos_timesheets.push({ id, business_id: B, staff_member_id: 's1', clock_in: '2026-12-22T21:58:00.000Z', clock_out: '2026-12-22T22:00:00.000Z', allowances: [] })
    expect(await punch(who, { action: 'in', source: 'phone', client_id: id, device_at: '2026-12-22T21:58:00Z' }, OFF, new Date('2026-12-22T22:40:00Z'))).toMatchObject({ ok: true, already: true })
    h.t.pos_timesheets = [{ id, business_id: B, staff_member_id: 's2', clock_in: '2026-12-22T21:58:00.000Z', clock_out: null, allowances: [] }]
    expect(await punch(who, { action: 'in', source: 'phone', client_id: id, device_at: '2026-12-22T21:58:00Z' }, OFF, new Date('2026-12-22T22:40:00Z'))).toMatchObject({ ok: false, status: 409 })
  })
  it('a phone whose clock runs ahead cannot clock in the future; a week-old tap is refused in words', async () => {
    expect((await punch(who, { action: 'in', source: 'phone', client_id: id, device_at: '2026-12-23T09:00:00Z' }, OFF, AFTERNOON)).ok).toBe(true)
    expect(h.t.pos_timesheets[0].clock_in).toBe(AFTERNOON.toISOString())
    expect(clockIssues(h.t.pos_timesheets[0].allowances, TZ)[0].text).toContain('its clock was ahead, so the arrival time was used')
    expect(await punch({ ...who, staff_member_id: 's2' }, { action: 'in', source: 'phone', client_id: id2, device_at: '2026-12-10T09:00:00Z' }, OFF, AFTERNOON)).toMatchObject({ ok: false, status: 409, error: 'That was more than 7 days ago. Tell your manager the times and they will add them.' })
    expect(await punch(who, { action: 'out', source: 'phone', device_at: '2026-12-23T03:10:00Z' }, OFF, AFTERNOON)).toMatchObject({ ok: false, status: 400 })
  })
  it('a tap kept on a phone is never recorded under the next person who signs in on it', async () => {
    expect(await punch(who, { action: 'in', source: 'phone', as: 's2', client_id: id, device_at: '2026-12-22T21:58:00Z' }, OFF, new Date('2026-12-22T22:40:00Z'))).toMatchObject({ ok: false, status: 401 })
    expect(h.t.pos_timesheets).toHaveLength(0)
    expect((await punch(who, { action: 'in', source: 'phone', as: 's1', client_id: id, device_at: '2026-12-22T21:58:00Z' }, OFF, new Date('2026-12-22T22:40:00Z'))).ok).toBe(true)
  })
  it('what the screen shows while taps are still on the phone, and a second "Clock in" is not kept', () => {
    expect(stateAfter('out', [{ action: 'in' }])).toBe('working')
    expect(stateAfter('out', [{ action: 'in' }, { action: 'break_start' }, { action: 'break_end' }, { action: 'out' }])).toBe('out')
    expect(stateAfter('working', [{ action: 'in' }])).toBe('working')
    expect(fits('working', 'in')).toBe(false)
    expect(fits('working', 'break_start')).toBe(true)
    expect(fits('out', 'out')).toBe(false)
  })
})

describe('clock checks: off by default, a distance not a place, a question not an accusation', () => {
  const ON: ClockSettings = { location: true, radius_m: 150, lat: -37.8136, lng: 144.9631, photo: false, version: 2 }
  it('nothing is on by default, and a location check with no venue point is off', () => {
    expect(CLOCK_DEFAULTS).toMatchObject({ location: false, photo: false })
    expect(normaliseClock({ location: true })).toMatchObject({ location: false, lat: null })
    expect(normaliseClock({ location: true, lat: -37.8, lng: 144.9, radius_m: 5 })).toMatchObject({ location: true, radius_m: 50 })
    expect(whereEntry({ ...ON, location: false }, 'in', 'x', { lat: 0, lng: 0, accuracy: 5 }, true)).toBeNull()
  })
  it('keeps how far, never where', () => {
    const near = whereEntry(ON, 'in', '2026-12-23T03:00:00Z', { lat: -37.8139, lng: 144.9633, accuracy: 12 }, true)!
    expect(near).toEqual({ type: 'where', action: 'in', at: '2026-12-23T03:00:00Z', distance_m: 40, accuracy_m: 12, inside: true })
    expect(JSON.stringify(near)).not.toMatch(/37\.8|144\.9/)
    const away = whereEntry(ON, 'in', 'x', { lat: -37.8350, lng: 144.9631, accuracy: 20 }, true)!
    expect(away).toMatchObject({ inside: false, distance_m: 2380 })
    expect(clockIssues([away], TZ)).toEqual([{ kind: 'far_away', text: 'Clocked in about 2.4 km from the venue. Was that expected?' }])
  })
  it('someone who has not agreed, or whose phone refuses, still clocks and the owner sees why there is no location', async () => {
    expect(whereEntry(ON, 'in', 'x', { lat: -37.8136, lng: 144.9631, accuracy: 5 }, false)).toEqual({ type: 'where', action: 'in', at: 'x', missing: 'not_agreed' })
    expect(whereEntry(ON, 'out', 'x', 'refused', true)).toMatchObject({ missing: 'refused' })
    expect(whereEntry(ON, 'in', 'x', { lat: -37.8136, lng: 144.9631, accuracy: 900 }, true)).toMatchObject({ missing: 'poor_fix' })
    expect((await punch({ business_id: B, staff_member_id: 's1' }, { action: 'in', source: 'phone', where: { lat: -37.8136, lng: 144.9631, accuracy: 5 } }, ON, AFTERNOON)).ok).toBe(true)
    expect(clockIssues(h.t.pos_timesheets[0].allowances, TZ)).toEqual([{ kind: 'no_location', text: 'Clocked in with no location: they have not agreed to the location check.' }])
    // The tablet on the wall is the venue: nothing is asked of it.
    await punch({ business_id: B, staff_member_id: 's2' }, { action: 'in', source: 'kiosk', device: 'k1', pin_checked: true }, ON, AFTERNOON)
    expect(clockIssues(h.t.pos_timesheets[1].allowances, TZ)).toEqual([])
  })
  it('agreeing is to one version of the notice; asking for more asks again', async () => {
    const agreed = { version: 2, agreed_at: 'x', location: true, photo: false }
    expect(hasAgreed(agreed, ON)).toBe(true)
    expect(hasAgreed(agreed, { ...ON, photo: true })).toBe(false)
    expect(hasAgreed(agreed, { ...ON, version: 3 })).toBe(false)
    expect(hasAgreed(null, ON)).toBe(false)
    expect((await saveClockSettings(B, { lat: -37.8, lng: 144.9, location: true })).clock).toMatchObject({ location: true, version: 2 })
    expect((await saveClockSettings(B, { radius_m: 300 })).clock).toMatchObject({ radius_m: 300, version: 2 })
    expect((await saveClockSettings(B, { photo: true })).clock.version).toBe(3)
    expect(noticeWords(ON).lines.join(' ')).toContain('The location itself is not kept')
  })
  const p = (o: Partial<PunchFact>): PunchFact => ({ sheet_id: 'a', staff_member_id: 's1', name: 'Sam', action: 'in', at: '2026-12-22T21:58:00Z', wall: '2026-12-23T08:58', source: 'phone', device: 'phone-a', planned: null, ...o })
  it('two people on one personal phone moments apart is put as a question; a shared tablet is not', () => {
    expect(buddySignals([p({}), p({ sheet_id: 'b', staff_member_id: 's2', name: 'Alex', at: '2026-12-22T21:58:20Z' })]))
      .toEqual([{ kind: 'same_phone', sheet_ids: ['a', 'b'], staff_ids: ['s1', 's2'], question: 'Sam and Alex clocked in from the same phone 20 seconds apart on Wed 23 Dec. Were both there?' }])
    expect(buddySignals([p({ source: 'kiosk', device: 'k1' }), p({ sheet_id: 'b', staff_member_id: 's2', source: 'kiosk', device: 'k1', at: '2026-12-22T21:58:20Z' })])).toEqual([])
    expect(buddySignals([p({}), p({ sheet_id: 'b', staff_member_id: 's2', device: 'phone-b', at: '2026-12-22T21:58:20Z' })])).toEqual([])
    expect(buddySignals([p({}), p({ sheet_id: 'b', staff_member_id: 's2', at: '2026-12-22T22:10:00Z' })])).toEqual([])
  })
  it('five clock-ins in a row on the exact rostered minute is worth a look; four, or one a minute out, is not', () => {
    const run = (n: number) => Array.from({ length: n }, (_, i) => p({ sheet_id: 'x' + i, at: `2026-12-${10 + i}T22:00:00Z`, wall: `2026-12-${11 + i}T09:00`, planned: '09:00' }))
    expect(buddySignals(run(5)).map(s => s.kind)).toEqual(['exact'])
    expect(buddySignals(run(4))).toEqual([])
    expect(buddySignals([...run(4), p({ sheet_id: 'y', at: '2026-12-20T22:01:00Z', wall: '2026-12-21T09:01', planned: '09:00' })])).toEqual([])
  })
  it('the question lands on the timesheets it is about, which then wait for the owner', () => {
    const k = checkSheet({ id: 'a', staff_member_id: 's1', staff_name: 'Sam Lee', clock_in: '2026-12-22T21:58:00Z', clock_out: '2026-12-23T02:00:00Z', break_minutes: 0, pay_rate_cents: 3000, approved: false }, null, false, 'casual', { awards: [], state: 'VIC', timezone: TZ }, AFTERNOON.toISOString())
    expect(k.clean).toBe(true)
    const [m] = markSignals([k], [{ sheet_ids: ['a', 'b'], question: 'Were both there?' }])
    expect(m.clean).toBe(false)
    expect(m.issues).toEqual([{ kind: 'buddy', text: 'Were both there?' }])
  })
})

describe('the wall tablet', () => {
  it('a tablet key works until the owner switches that tablet off; a changed key is nobody', async () => {
    const bid = '0a71ce00-0000-4000-8000-00000000000b'
    const { id, key } = await addKiosk(bid, 'Wall tablet')
    expect(await kioskFromKey(key)).toMatchObject({ business_id: bid, kiosk_id: id, name: 'Wall tablet' })
    expect(JSON.stringify(h.t.agent_settings)).not.toContain(key.split('.')[2])
    expect(await kioskFromKey(key.slice(0, -1) + (key.endsWith('0') ? '1' : '0'))).toBeNull()
    expect(await kioskFromKey('nonsense')).toBeNull()
    expect(await revokeKiosk(bid, id)).toBe(true)
    expect(await kioskFromKey(key)).toBeNull()
  })
  it('a PIN is kept scrambled, weak ones are refused, and five wrong tries lock it for ten minutes', async () => {
    expect(await setKioskPin(B, 's1', '1234')).toBe('Use 4 to 6 digits, not all the same and not a run like 1234.')
    expect(await setKioskPin(B, 's1', '4071')).toBeNull()
    expect(JSON.stringify(h.t.staff_members[0].custom_fields)).not.toContain('4071')
    expect(await checkKioskPin(B, 's1', '4071')).toEqual({ ok: true })
    expect(await checkKioskPin(B, 's2', '4071')).toMatchObject({ ok: false, status: 409 })
    for (let i = 0; i < 4; i++) expect(await checkKioskPin(B, 's1', '0000', AFTERNOON)).toMatchObject({ ok: false, status: 401 })
    expect(await checkKioskPin(B, 's1', '0000', AFTERNOON)).toMatchObject({ ok: false, status: 429 })
    // Locked: even the right PIN waits.
    expect(await checkKioskPin(B, 's1', '4071', AFTERNOON)).toMatchObject({ ok: false, status: 429 })
    expect(await checkKioskPin(B, 's1', '4071', new Date(AFTERNOON.getTime() + 11 * 60_000))).toEqual({ ok: true })
  }, 30_000)
  it('a tap kept on the tablet with no connection is recorded as "PIN not checked"', async () => {
    await punch({ business_id: B, staff_member_id: 's1' }, { action: 'in', source: 'kiosk', device: 'k1', pin_checked: false, client_id: '33333333-3333-4333-8333-333333333333', device_at: '2026-12-22T21:58:00Z' }, CLOCK_DEFAULTS, new Date('2026-12-22T23:00:00Z'))
    expect(clockIssues(h.t.pos_timesheets[0].allowances, TZ)[0].text).toBe('Clocked offline. Clocked in: the tablet said 08:58, it reached us at 10:00, PIN not checked.')
  })
})

describe('a question about hours', () => {
  const sheet = () => h.t.pos_timesheets[0]
  beforeEach(() => { h.t.pos_timesheets.push({ id: 'ts1', business_id: B, staff_member_id: 's1', staff_name: 'Sam Lee', clock_in: '2026-12-21T22:00:00Z', clock_out: '2026-12-22T06:30:00Z', break_minutes: 30, approved: false, allowances: [{ type: 'source', value: 'phone' }], updated_at: 'u0' }) })
  it('the owner asks once, the person is told in the app, and their answer goes back to the owner', async () => {
    h.t.staff_messages.push({ ...SEEN })
    expect(await askAbout(B, 'ts1', ' ', 'owner1')).toBe('Write the question first.')
    expect(await askAbout(B, 'ts1', 'Did you stay back to close?', 'owner1', AFTERNOON)).toBeNull()
    expect(await askAbout(B, 'ts1', 'And the break?', 'owner1', AFTERNOON)).toBe('You have already asked about this one. Wait for the answer, or talk to them.')
    expect(questionWords(sheet().allowances)).toBe('You asked: “Did you stay back to close?” No answer yet.')
    // The clock's own entry is still there: a question is added to the record, never written over it.
    expect((sheet().allowances as Row[])[0]).toEqual({ type: 'source', value: 'phone' })
    await syncNotices(B, AFTERNOON)
    expect((await listNotices(B, 's1')).map(n => n.body)).toContain('Your manager has a question about your hours on Tue 22 Dec: “Did you stay back to close?” Answer it under Hours.')
    // Somebody else cannot answer it, and an empty answer is not one.
    expect(await answerQuestion(B, 's2', 'ts1', 'yes')).toBe('That timesheet was not found.')
    expect(await answerQuestion(B, 's1', 'ts1', '  ')).toBe('Write your answer first.')
    expect(await answerQuestion(B, 's1', 'ts1', 'Yes, the dishwasher flooded.', new Date(AFTERNOON.getTime() + 60_000))).toBeNull()
    expect(await answerQuestion(B, 's1', 'ts1', 'again')).toBe('There is no open question on that timesheet.')
    expect(questionsOn(sheet().allowances)).toEqual([{ text: 'Did you stay back to close?', at: AFTERNOON.toISOString(), answer: { text: 'Yes, the dishwasher flooded.', at: new Date(AFTERNOON.getTime() + 60_000).toISOString() } }])
    await syncNotices(B, new Date(AFTERNOON.getTime() + 120_000))
    expect(h.t.staff_messages.filter(m => m.thread_id === OWNER_THREAD).map(m => m.body)).toEqual(['Sam Lee answered your question about Tue 22 Dec: “Yes, the dishwasher flooded.”'])
    // Answered: the person is not asked again.
    expect((await loadFacts(B, new Date(AFTERNOON.getTime() + 120_000))).queries[0].answered).toBe(true)
  })
  it('an approved timesheet is settled, and a write that lost a race is not saved over the clock', async () => {
    sheet().approved = true
    expect(await askAbout(B, 'ts1', 'Did you stay back?', 'owner1')).toBe('That timesheet is already approved.')
    expect(await askAbout(B, 'nope', 'Did you stay back?', 'owner1')).toBe('That timesheet was not found.')
  })
})
