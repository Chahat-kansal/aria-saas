import { describe, it, expect, vi, beforeEach } from 'vitest'

/**
 * REPAIR-6 P1 — POST /api/community/live/viewers. Before: no session, no ownership check, any number —
 * anyone with a stream id could set viewer_count/peak_viewers on any active stream. Now the caller must
 * be signed in and able to use the stream's business, the count must be a bounded whole number, the
 * stream is rate-limited, and peak_viewers only rises.
 */

type R = { data: unknown; error: null | { message: string } }
const h = vi.hoisted(() => ({
  user: { id: 'owner-1' } as { id: string } | null,
  stream: { id: 'st-1', business_id: 'biz-1', peak_viewers: 40 } as Record<string, unknown> | null,
  canUse: true,
  rlOk: true,
  updates: [] as Array<Record<string, unknown>>,
  updErr: null as null | { message: string },
}))

function chain() {
  let op = 'select'
  let patch: Record<string, unknown> = {}
  const self: Record<string, unknown> = {}
  for (const m of ['select', 'eq', 'order', 'limit']) self[m] = () => self
  self.update = (p: Record<string, unknown>) => { op = 'update'; patch = p; return self }
  self.maybeSingle = async (): Promise<R> => ({ data: h.stream, error: null })
  self.then = (f: (v: unknown) => unknown) => {
    if (op === 'update') { if (!h.updErr) h.updates.push(patch); return Promise.resolve({ data: null, error: h.updErr }).then(f) }
    return Promise.resolve({ data: h.stream ? [h.stream] : [], error: null }).then(f)
  }
  return self
}
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: () => chain() } }))
vi.mock('@/lib/supabase-server', () => ({ createServerSupabaseClient: () => ({ auth: { getUser: async () => ({ data: { user: h.user }, error: null }) } }) }))
vi.mock('@/lib/auth/get-bid', () => ({ userCanUseBusiness: async () => h.canUse }))
vi.mock('@/lib/rate-limit', () => ({ limit: async () => ({ ok: h.rlOk, remaining: 0, reset: 0, retryAfter: 60 }) }))

const { POST, GET } = await import('./route')

const post = (count: unknown, sid = 'st-1') => POST(new Request(`http://x/api/community/live/viewers?stream_id=${sid}`, {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ count }),
}))

beforeEach(() => {
  h.user = { id: 'owner-1' }
  h.stream = { id: 'st-1', business_id: 'biz-1', peak_viewers: 40 }
  h.canUse = true; h.rlOk = true; h.updates = []; h.updErr = null
})

describe('REPAIR-6 P1 — viewer count cannot be set by anyone', () => {
  it('an anonymous caller is refused and nothing is written (the original abuse)', async () => {
    h.user = null
    const r = await post(999999)
    expect(r.status).toBe(401)
    expect(h.updates).toEqual([])
  })

  it('a signed-in user who cannot use the stream’s business is refused', async () => {
    h.canUse = false
    const r = await post(5)
    expect(r.status).toBe(403)
    expect(h.updates).toEqual([])
  })

  it('a negative, fractional or absurd count is refused', async () => {
    for (const c of [-1, 2.5, 10_000_000, 'lots']) {
      const r = await post(c)
      expect(r.status).toBe(400)
    }
    expect(h.updates).toEqual([])
  })

  it('rate-limited per stream', async () => {
    h.rlOk = false
    const r = await post(3)
    expect(r.status).toBe(429)
    expect(h.updates).toEqual([])
  })

  it('the broadcaster’s legitimate update still works, same { ok: true } body', async () => {
    const r = await post(12)
    expect(r.status).toBe(200)
    expect(await r.json()).toEqual({ ok: true })
    expect(h.updates).toEqual([{ viewer_count: 12, peak_viewers: 40 }])
  })

  it('peak_viewers only ever rises', async () => {
    await post(55)
    expect(h.updates.at(-1)).toEqual({ viewer_count: 55, peak_viewers: 55 })
  })

  it('a failed write is reported, not answered ok (RULE 7)', async () => {
    h.updErr = { message: 'boom' }
    const r = await post(3)
    expect(r.status).toBe(500)
  })

  it('an ended / unknown stream is 404', async () => {
    h.stream = null
    expect((await post(3)).status).toBe(404)
  })

  it('GET is unchanged', async () => {
    h.stream = { viewer_count: 7 }
    const r = await GET(new Request('http://x/api/community/live/viewers?stream_id=st-1'))
    expect(await r.json()).toEqual({ count: 7 })
  })
})
