import { describe, it, expect, vi, beforeEach } from 'vitest'

// LIVE-REPAIR-3 D2 — POST must not answer ok:true when the write failed, and a failed read
// must not fall through to inserting a second config row.
// MUTATION CHECK: drop the update's `if (error) return ... 500` line and the first test goes red.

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
vi.mock('@/lib/admin', () => ({ isAdminEmail: () => true }))

const post = async () => {
  const { POST } = await import('./route')
  return (POST as unknown as (r: Request) => Promise<Response>)(new Request('http://aria.test/api/admin/influencer/config', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ master_image_url: 'https://x/y.png' }),
  }))
}
beforeEach(() => { calls.length = 0 })

describe('POST /api/admin/influencer/config', () => {
  it('answers 500 when the update errors', async () => {
    resolve = (_t, ops) => writeOp(ops) ? { data: null, error: { message: 'boom' } } : { data: { id: 'c1' }, error: null }
    const res = await post()
    expect(res.status).toBe(500)
  })
  it('answers 500 when the insert errors', async () => {
    resolve = (_t, ops) => writeOp(ops) ? { data: null, error: { message: 'boom' } } : { data: null, error: null }
    const res = await post()
    expect(res.status).toBe(500)
  })
  it('a failed read does not insert', async () => {
    resolve = (_t, ops) => writeOp(ops) ? { data: null, error: null } : { data: null, error: { message: 'read failed' } }
    const res = await post()
    expect(res.status).toBe(500)
    expect(calls.some((c) => c.ops.includes('insert'))).toBe(false)
  })
  it('answers ok when the write works', async () => {
    resolve = (_t, ops) => writeOp(ops) ? { data: null, error: null } : { data: { id: 'c1' }, error: null }
    const res = await post()
    expect(res.status).toBe(200)
  })
})
