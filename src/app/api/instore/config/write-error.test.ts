import { describe, it, expect, vi, beforeEach } from 'vitest'

// LIVE-REPAIR-4 C3 — POST must not answer ok when the kiosk config write failed, and a failed read
// must not fall through to inserting a second config row.
// MUTATION CHECK: drop the `if (writeErr) return ... 500` line in route.ts and the write tests go red.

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

describe('POST /api/instore/config', () => {
  it('a failed update answers 500', async () => {
    resolve = failWrites
    expect((await call('POST', { greeting: 'hi' })).status).toBe(500)
  })
  it('a failed insert answers 500', async () => {
    resolve = (_t, ops) => (writeOp(ops) ? { data: null, error: { message: 'boom' } } : { data: null, error: null })
    expect((await call('POST', { greeting: 'hi' })).status).toBe(500)
  })
  it('a failed read answers 500 and inserts nothing', async () => {
    resolve = failReads
    expect((await call('POST', { greeting: 'hi' })).status).toBe(500)
    expect(calls.some((c) => c.ops.includes('insert'))).toBe(false)
  })
  it('a working write answers ok', async () => {
    resolve = () => ({ data: { id: 'k1' }, error: null })
    expect((await call('POST', { greeting: 'hi' })).status).toBe(200)
  })
})

// LIVE-REPAIR-4 follow-up — GET must not answer config:null when creating the default row failed.
// MUTATION CHECK: drop the `if (createErr) return ... 500` line and the test below goes red.
describe('GET /api/instore/config', () => {
  it('a failed default-config insert answers 500', async () => {
    resolve = (_t, ops) => (writeOp(ops) ? { data: null, error: { message: 'boom' } } : { data: null, error: null })
    const mod = await import('./route') as Record<string, unknown>
    const res = await (mod.GET as (r: Request) => Promise<Response>)(new Request('http://aria.test/x'))
    expect(res.status).toBe(500)
  })
})
