import { beforeEach, describe, expect, it, vi } from 'vitest'
import { schemaDb, type SchemaDb } from '@/lib/testing/schema-db'

/**
 * TEAM-7 S0 — what the roster page and the manager app get back from POST /api/staff/roster and /publish when the week moved
 * under them. The store's own rules are in lib/staff/roster-save-guard.test.ts; this is the wire: `base` is read, every field the
 * answer had before is still there, and the new ones (merged, clashes, kept, notice, not_saved, code, stale) are added.
 *
 * MUTATION CHECKS (each turned this file red): R1 the route stops passing `base`; R2 the route stops passing `guarded`;
 * R3 the merged answer returns the list the page sent; R4 the publish route stops passing `base`.
 */
const h = vi.hoisted(() => ({ db: null as unknown as SchemaDb, sms: [] as string[] }))
const client = { from: (t: string) => h.db.from(t), auth: { getUser: async () => ({ data: { user: { id: 'u1' } }, error: null }) } }
vi.mock('@/lib/staff/team-actor', async orig => (await import('@/lib/staff/test-owner')).ownerGates(orig))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: client }))
vi.mock('@/lib/supabase-server', () => ({ createServerSupabaseClient: () => client }))
vi.mock('@/lib/auth/get-bid', () => ({ getBid: async () => 'b1' }))
vi.mock('@/lib/clicksend', () => ({ sendSMS: async (_to: string, m: string) => { h.sms.push(m); return { ok: true } } }))
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Melbourne' }))
vi.mock('@/lib/staff/notices-store', () => ({ syncNotices: async () => undefined }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, f: unknown) => f, withBusinessContext: (_n: string, f: unknown) => f }))
vi.mock('@/lib/staff/roster', async orig => ({ ...(await orig() as Record<string, unknown>), hydrateShiftCosts: async (s: unknown[]) => s }))

type Shift = Record<string, unknown> & { id: string }
const WEEK = '2027-01-04'
const shift = (id: string, who: string, day: string, from = '09:00'): Shift => ({ id, staff_member_id: who, staff_name: who[0].toUpperCase() + who.slice(1), start_time: `${day}T${from}:00`, end_time: `${day}T17:00:00`, break_minutes: 30, role: 'Barista' })
const call = async (path: 'roster' | 'publish', body: unknown) => {
  const mod = path === 'roster' ? await import('./route') : await import('./publish/route')
  const res = await (mod.POST as unknown as (r: Request) => Promise<Response>)(new Request('http://x/y', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }))
  return { status: res.status, body: await res.json() as Record<string, unknown> & { shifts?: Shift[] } }
}
const open = async () => { const mod = await import('./route'); return ((await ((mod.GET as unknown as (r: Request) => Promise<Response>)(new Request(`http://x/y?week_start=${WEEK}`))).then(r => r.json())) as { shifts: Shift[] }).shifts }
const ids = (s: Shift[] | undefined) => (s ?? []).map(x => x.id).sort()
const storedIds = () => ids((h.db.tables.pos_rosters[0].shifts as Shift[]).filter(s => s.id))

beforeEach(async () => {
  h.sms = []
  h.db = schemaDb({ businesses: [{ id: 'b1', name: 'Test Café' }], pos_outlets: [{ id: 'main', business_id: 'b1', name: 'Main' }], staff_members: ['sam', 'tia', 'uma'].map(id => ({ id, business_id: 'b1', first_name: id, last_name: 'T', mobile: '+61400000000', status: 'active' })) })
  expect((await call('roster', { week_start: WEEK, status: 'draft', shifts: [shift('s1', 'sam', '2027-01-04'), shift('s2', 'tia', '2027-01-05')], base: [] })).status).toBe(200)
})

describe('POST /api/staff/roster with the week it loaded', () => {
  it('nobody else saved: the answer is as it always was, plus merged:false', async () => {
    const page = await open()
    const r = await call('roster', { week_start: WEEK, status: 'draft', shifts: [...page, shift('n1', 'uma', '2027-01-06')], base: page })
    expect(r.status).toBe(200)
    expect(Object.keys(r.body).sort()).toEqual(['clashes', 'kept', 'merged', 'notice', 'roster', 'shifts', 'summary', 'undo_for', 'undo_id', 'undo_what', 'waiting']) // M90: and how to take it back
    expect(r.body).toMatchObject({ merged: false, clashes: [], kept: 0, notice: null, waiting: false })
    expect(ids(r.body.shifts)).toEqual(['n1', 's1', 's2'])
  })

  it('someone else saved meanwhile: their shift is kept, the page gets the week as saved, and the clash is said in words', async () => {
    const pageA = await open(), pageB = await open()
    await call('roster', { week_start: WEEK, status: 'draft', shifts: [...pageA.map(s => (s.id === 's1' ? { ...s, start_time: '2027-01-04T07:00:00' } : s)), shift('a1', 'uma', '2027-01-06')], base: pageA })
    const r = await call('roster', { week_start: WEEK, status: 'draft', shifts: pageB.map(s => (s.id === 's1' ? { ...s, start_time: '2027-01-04T11:00:00' } : s)), base: pageB })
    expect(r.status).toBe(200)
    expect(ids(r.body.shifts)).toEqual(['a1', 's1', 's2'])
    expect(storedIds()).toEqual(['a1', 's1', 's2'])
    expect(r.body.shifts!.find(s => s.id === 's1')!.start_time).toBe('2027-01-04T07:00:00')
    expect(r.body).toMatchObject({ merged: true, kept: 2, not_saved: [expect.stringContaining("Sam's Mon, 4 Jan shift was changed by someone else")] })
    expect(r.body.notice).toBe("Sam's Mon, 4 Jan shift was changed by someone else while you had this page open, so your change to it was not saved. It is shown as they left it. 2 changes someone else made while this page was open were kept.")
    expect((r.body.summary as { total_hours: number }).total_hours).toBe((h.db.tables.pos_rosters[0] as { total_hours: number }).total_hours)
    expect(h.db.tables.pos_rosters[0].total_hours).toBeGreaterThan(20)   // three shifts, not the two the page sent
  })

  it('a page that sends no `base` (an old one) cannot take a shift off: 409, plain words, nothing changed', async () => {
    const old = await open(), pageA = await open()
    await call('roster', { week_start: WEEK, status: 'draft', shifts: [...pageA, shift('a1', 'uma', '2027-01-06')], base: pageA })
    const r = await call('roster', { week_start: WEEK, status: 'draft', shifts: old })
    expect(r.status).toBe(409)
    expect(r.body).toMatchObject({ code: 'roster_changed', error: expect.stringContaining('Reload the page') })
    expect(String(r.body.error).length).toBeLessThanOrEqual(220)   // saveFetch shows a refusal's own words only up to this length
    expect(storedIds()).toEqual(['a1', 's1', 's2'])
  })
})

describe('POST /api/staff/roster/publish with the week it loaded', () => {
  it('behind the saved week: 409, nobody texted; up to date: published', async () => {
    const pageA = await open(), pageB = await open()
    expect((await call('publish', { week_start: WEEK, shifts: [...pageA, shift('a1', 'uma', '2027-01-06')], base: pageA })).status).toBe(200)
    const sent = h.sms.length
    const r = await call('publish', { week_start: WEEK, shifts: pageB, base: pageB })
    expect(r.status).toBe(409)
    expect(r.body.code).toBe('roster_changed')
    // 'changed', not 'no_version': the route read `base`. (Without this line R4 did not go red: a page with no base is refused here too.)
    expect((r.body.stale as { reason: string }).reason).toBe('changed')
    expect(String(r.body.error).length).toBeLessThanOrEqual(220)
    expect(h.sms.length).toBe(sent)
    expect(storedIds()).toEqual(['a1', 's1', 's2'])
    const fresh = await open()
    expect((await call('publish', { week_start: WEEK, shifts: fresh, base: fresh })).status).toBe(200)
    // Behind by a change only (every shift is on the page, one was moved by someone else): still refused, which a page with no base is not.
    const late = fresh.map(s => (s.id === 's1' ? { ...s, start_time: '2027-01-04T06:00:00' } : s))
    expect((await call('publish', { week_start: WEEK, shifts: late, base: fresh })).status).toBe(200)
    const behind = await call('publish', { week_start: WEEK, shifts: fresh, base: fresh })
    expect(behind.status).toBe(409)
    expect((h.db.tables.pos_rosters[0].shifts as Shift[]).find(s => s.id === 's1')!.start_time).toBe('2027-01-04T06:00:00')
  })
})
