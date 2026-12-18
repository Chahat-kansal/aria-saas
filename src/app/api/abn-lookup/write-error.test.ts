import { describe, it, expect, vi, beforeEach } from 'vitest'

// LIVE-REPAIR-4 C3 — saving a verified ABN must answer 500 when the businesses update failed (it
// answered saved:true), the ownership read is .maybeSingle() with its error checked, and saved is
// only true when a row was actually written.
// MUTATION CHECK: drop the `if (saveErr) return ... 500` line in route.ts and the first test goes red.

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
const xml = '<r><identifierValue>51824753556</identifierValue><identifierStatus>Active</identifierStatus><mainName><organisationName>Sip Cafe</organisationName></mainName></r>'
beforeEach(() => {
  process.env.ABN_LOOKUP_GUID = 'test-guid'
  vi.stubGlobal('fetch', vi.fn(async () => new Response(xml, { status: 200 })))
})
const body = { abn: '51 824 753 556', businessId: 'b1' }

describe('POST /api/abn-lookup', () => {
  it('a failed businesses update answers 500', async () => {
    resolve = failWrites
    expect((await call('POST', body)).status).toBe(500)
  })
  it('a failed ownership read answers 500 and writes nothing', async () => {
    resolve = () => ({ data: null, error: { message: 'read failed' } })
    expect((await call('POST', body)).status).toBe(500)
    expect(calls.some((c) => writeOp(c.ops))).toBe(false)
  })
  it('a business the user does not own is not reported saved', async () => {
    resolve = () => ({ data: null, error: null })
    const res = await call('POST', body)
    expect(res.status).toBe(200)
    expect((await res.json()).saved).toBe(false)
  })
  it('a saved ABN answers saved:true', async () => {
    resolve = () => ({ data: { id: 'b1', user_id: 'u1' }, error: null })
    const res = await call('POST', body)
    expect(res.status).toBe(200)
    expect((await res.json()).saved).toBe(true)
  })
})
