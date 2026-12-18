import { describe, it, expect, vi, beforeEach } from 'vitest'

// LIVE-REPAIR-4 C3 — POST must not hand out a share link whose token was never saved; the lookup
// is .maybeSingle() with its error checked.
// MUTATION CHECK: drop the `if (tokenErr) return ... 500` line in route.ts and the first test goes red.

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

describe('POST /api/share', () => {
  it('a failed token write answers 500', async () => {
    resolve = (_t, ops) => (writeOp(ops) ? { data: null, error: { message: 'boom' } } : { data: { share_token: null }, error: null })
    expect((await call('POST', { conversationId: 'c1' })).status).toBe(500)
  })
  it('a failed lookup answers 500', async () => {
    resolve = () => ({ data: null, error: { message: 'read failed' } })
    expect((await call('POST', { conversationId: 'c1' })).status).toBe(500)
  })
  it('a missing conversation answers 404', async () => {
    resolve = () => ({ data: null, error: null })
    expect((await call('POST', { conversationId: 'c1' })).status).toBe(404)
  })
  it('a saved token answers the link', async () => {
    resolve = (_t, ops) => (writeOp(ops) ? { data: null, error: null } : { data: { share_token: null }, error: null })
    const res = await call('POST', { conversationId: 'c1' })
    expect(res.status).toBe(200)
    expect((await res.json()).token).toMatch(/^[0-9a-f]{32}$/)
  })
})

// LIVE-REPAIR-4 follow-up — DELETE must not answer success when the unshare write failed.
// MUTATION CHECK: drop the `if (unshareErr) return ... 500` line and the first test below goes red.
describe('DELETE /api/share', () => {
  it('a failed unshare answers 500', async () => {
    resolve = failWrites
    expect((await call('DELETE', { conversationId: 'c1' })).status).toBe(500)
  })
  it('a working unshare answers success', async () => {
    resolve = () => ({ data: null, error: null })
    expect((await call('DELETE', { conversationId: 'c1' })).status).toBe(200)
  })
})
