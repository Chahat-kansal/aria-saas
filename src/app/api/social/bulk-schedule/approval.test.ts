import { describe, it, expect, vi, beforeEach } from 'vitest'

// Pin the process zone to UTC (Vercel's) so the old server-zone parse is observably wrong here.
process.env.TZ = 'UTC'

// LIVE-REPAIR-3 D5 — rows the owner bulk-schedules himself are approved, so the one publisher
// (status='scheduled' AND approval_status='approved') picks them up.
//
// MUTATION CHECK: delete `approval_status: 'approved',` from the insert → test red.

// Minimal chainable Supabase fake: every builder method chains; awaiting (or .single/.maybeSingle)
// resolves to `resolve(table, ops)`. Records every op so a test can see what was written.
type R = { data: unknown; error: { message: string; code?: string } | null }
const calls: { table: string; ops: string[] }[] = []
let resolve: (table: string, ops: string[]) => R = () => ({ data: null, error: null })
function q(table: string) {
  const ops: string[] = []
  calls.push({ table, ops })
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const p: any = new Proxy({}, {
    get(_t, k) {
      if (k === 'then') return (a: (v: R) => unknown, b?: (e: unknown) => unknown) => Promise.resolve(resolve(table, ops)).then(a, b)
      return () => {
        ops.push(String(k))
        if (k === 'single' || k === 'maybeSingle') return Promise.resolve(resolve(table, ops))
        return p
      }
    },
  })
  return p
}
const fakeClient = {
  from: (t: string) => q(t),
  auth: { getUser: async () => ({ data: { user: { id: 'u1', email: 'admin@aria.test' } }, error: null }) },
}
const writeOp = (ops: string[]) => ops.find((o) => ['update', 'delete', 'insert', 'upsert'].includes(o))
const inserted: Record<string, unknown>[] = []
const origFrom = fakeClient.from
fakeClient.from = (t: string) => {
  const b = origFrom(t)
  return new Proxy(b, { get(target, k) {
    if (k === 'insert') return (r: Record<string, unknown>[]) => { inserted.push(...r); return target.insert(r) }
    return target[k as keyof typeof target]
  } })
}
vi.mock('@/lib/supabase-server', () => ({ createServerSupabaseClient: () => fakeClient }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: fakeClient }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, fn: unknown) => fn }))

beforeEach(() => {
  inserted.length = 0
  // M180 — a row is scheduled only for a platform that is connected, and Instagram needs a picture.
  resolve = (t, ops) => t === 'social_connections' ? { data: [{ platform: 'instagram', is_active: true, instagram_account_id: 'ig' }, { platform: 'facebook', is_active: true, platform_page_id: 'pg' }], error: null } : t === 'user_active_business' ? { data: { business_id: 'b1' }, error: null }
    : writeOp(ops) ? { data: null, error: null, count: 1 } as R : { data: null, error: null }
})

describe('POST /api/social/bulk-schedule', () => {
  it('inserts rows as scheduled AND approved', async () => {
    const { POST } = await import('./route')
    const res = await (POST as unknown as (r: Request) => Promise<Response>)(new Request('http://aria.test/api/social/bulk-schedule', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ rows: [{ date: '2026-12-22', time: '09:00', platform: 'Instagram', caption: 'Hi', image_url: 'https://x/a.jpg' }] }),
    }))
    expect(res.status).toBe(200)
    expect(inserted[0]).toMatchObject({ status: 'scheduled', approval_status: 'approved', platform: 'instagram' })
  })

  // Follow-up: CSV date/time is Australia/Melbourne wall clock (DST-aware), not the server's zone.
  // MUTATION CHECK: put back `new Date(`${r.date}T${r.time || '09:00'}:00`).toISOString()` and this
  // goes red when the test process runs in UTC (as Vercel does) — the test pins TZ=UTC below.
  it('schedules CSV times as Melbourne local time (AEDT and AEST)', async () => {
    const { POST } = await import('./route')
    const res = await (POST as unknown as (r: Request) => Promise<Response>)(new Request('http://aria.test/api/social/bulk-schedule', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ rows: [
        { date: '2026-12-22', time: '09:00', platform: 'instagram', caption: 'summer', image_url: 'https://x/a.jpg' },
        { date: '2026-07-21', time: '17:30', platform: 'facebook', caption: 'winter' },
        { date: '2026-07-21', time: '', platform: 'facebook', caption: 'default time' },
      ] }),
    }))
    expect(res.status).toBe(200)
    expect(inserted.map((r) => r.scheduled_for)).toEqual([
      '2026-12-21T22:00:00.000Z', // 09:00 AEDT (+11)
      '2026-07-21T07:30:00.000Z', // 17:30 AEST (+10)
      '2026-07-20T23:00:00.000Z', // default 09:00 AEST
    ])
  })

  it('M180 — says which rows cannot go, and why, and schedules none of them', async () => {
    const { POST } = await import('./route')
    const res = await (POST as unknown as (r: Request) => Promise<Response>)(new Request('http://aria.test/api/social/bulk-schedule', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ rows: [
        { date: '2026-12-22', time: '09:00', platform: 'facebook', caption: 'fine' },
        { date: '2026-12-22', time: '09:00', platform: 'instagram', caption: 'no picture' },
        { date: '2026-12-22', time: '09:00', platform: 'tiktok', caption: 'not connected' },
      ] }),
    }))
    const d = await res.json()
    expect(inserted.map(r => r.caption)).toEqual(['fine'])
    expect(d.left_out).toEqual(['1 post not scheduled. Instagram needs a picture. Add one, then pick a time.', '1 post not scheduled. TikTok is not connected. Connect it under Social first, then pick a time.'])
  })
})
