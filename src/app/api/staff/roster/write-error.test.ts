import { describe, it, expect, vi, beforeEach } from 'vitest'

// LIVE-REPAIR-4 C3 — saving a roster must answer 500 when the pos_rosters write failed (it answered
// 200 with roster:null), and a failed read must not fall through to a duplicate insert.
// MUTATION CHECK: drop the two `if (error) return ... 500` lines in route.ts and the write tests go red.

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
  auth: { getUser: async () => ({ data: { user: { id: 'u1', email: 'owner@aria.test' } }, error: null }) },
}
const writeOp = (ops: string[]) => ops.find((o) => ['update', 'delete', 'insert', 'upsert'].includes(o))

// Who may pass the owner gate is tested in lib/staff/team3-lock.test.ts; here the signed-in user is the owner.
vi.mock('@/lib/staff/team-actor', async orig => (await import('@/lib/staff/test-owner')).ownerGates(orig))
vi.mock('@/lib/supabase-server', () => ({ createServerSupabaseClient: () => fakeClient }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: fakeClient }))
vi.mock('@/lib/api/with-error-capture', () => ({
  withErrorCapture: (_n: string, fn: unknown) => fn,
  withBusinessContext: (_n: string, fn: (r: Request, c: unknown, b: unknown) => unknown) =>
    (r: Request, c: unknown) => fn(r, c, { supabase: fakeClient, userId: 'u1', businessId: 'b1' }),
}))
const call = async (method: string, body: unknown, url = 'http://aria.test/x') => {
  const mod = await import('./route') as Record<string, unknown>
  return (mod[method] as (r: Request) => Promise<Response>)(new Request(url, {
    method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  }))
}
const failWrites: (t: string, ops: string[]) => R = (_t, ops) => (writeOp(ops) ? { data: null, error: { message: 'boom' } } : { data: { id: 'b1' }, error: null })
const failReads: (t: string, ops: string[]) => R = (t, ops) => (t === 'businesses' ? { data: { id: 'b1' }, error: null } : writeOp(ops) ? { data: null, error: null } : { data: null, error: { message: 'read failed' } })
beforeEach(() => { calls.length = 0 })
vi.mock('@/lib/auth/get-bid', () => ({ getBid: async () => 'b1' }))
vi.mock('@/lib/staff/roster', () => ({
  hydrateShiftCosts: async (s: unknown[]) => s,
  summariseRoster: () => ({ total_hours: 0, total_cost_cents: 0, by_day: {}, by_staff: {}, conflicts: [] }),
}))

describe('POST /api/staff/roster', () => {
  it('a failed update answers 500', async () => {
    resolve = failWrites
    expect((await call('POST', { week_start: '2026-12-21', shifts: [] })).status).toBe(500)
  })
  it('a failed insert answers 500', async () => {
    resolve = (_t, ops) => (writeOp(ops) ? { data: null, error: { message: 'boom' } } : { data: null, error: null })
    expect((await call('POST', { week_start: '2026-12-21', shifts: [] })).status).toBe(500)
  })
  it('a failed read answers 500 and inserts nothing', async () => {
    resolve = (_t, ops) => (writeOp(ops) ? { data: null, error: null } : { data: null, error: { message: 'read failed' } })
    expect((await call('POST', { week_start: '2026-12-21', shifts: [] })).status).toBe(500)
    expect(calls.some((c) => c.ops.includes('insert'))).toBe(false)
  })
  it('a working write answers the roster', async () => {
    resolve = () => ({ data: { id: 'r1' }, error: null })
    const res = await call('POST', { week_start: '2026-12-21', shifts: [] })
    expect(res.status).toBe(200)
    expect((await res.json()).roster).toEqual({ id: 'r1' })
  })
})
