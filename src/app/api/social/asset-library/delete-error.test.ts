import { describe, it, expect, vi, beforeEach } from 'vitest'

// LIVE-REPAIR-3 D2 — DELETE must not answer ok:true when the delete failed.
// MUTATION CHECK: drop the `if (error) return ... 500` line in _DELETE and the first test goes red.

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

vi.mock('@/lib/supabase-server', () => ({ createServerSupabaseClient: () => fakeClient }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: fakeClient }))
vi.mock('@/lib/api/with-error-capture', () => ({
  withErrorCapture: (_n: string, fn: unknown) => fn,
  withBusinessContext: (_n: string, fn: (r: Request, c: unknown, b: unknown) => unknown) =>
    (r: Request, c: unknown) => fn(r, c, { supabase: fakeClient, userId: 'u1', businessId: 'b1' }),
}))

const ID = '11111111-1111-4111-8111-111111111111'
const BIZ = '22222222-2222-4222-8222-222222222222'
const del = async () => {
  const { DELETE } = await import('./route')
  return (DELETE as unknown as (r: Request) => Promise<Response>)(new Request('http://aria.test/api/social/asset-library', {
    method: 'DELETE', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: ID, business_id: BIZ }),
  }))
}
beforeEach(() => { calls.length = 0 })

describe('DELETE /api/social/asset-library', () => {
  it('answers 500 when the delete errors', async () => {
    resolve = (t, ops) => t === 'businesses' ? { data: { id: BIZ }, error: null }
      : writeOp(ops) ? { data: null, error: { message: 'boom' } } : { data: null, error: null }
    const res = await del()
    expect(res.status).toBe(500)
  })
  it('answers ok when the delete works', async () => {
    resolve = (t) => t === 'businesses' ? { data: { id: BIZ }, error: null } : { data: null, error: null }
    const res = await del()
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true })
  })
})
