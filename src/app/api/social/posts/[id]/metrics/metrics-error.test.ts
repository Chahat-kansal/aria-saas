import { describe, it, expect, vi, beforeEach } from 'vitest'

// LIVE-REPAIR-3 D2 — the retry and the outer catch must not answer ok:true on failure.
// MUTATION CHECK: drop the `if (err2) return ... 500` line and the first test goes red; make the
// catch answer { ok: true } again and the second goes red.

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

const patch = async () => {
  const { PATCH } = await import('./route')
  return (PATCH as unknown as (r: Request, c: unknown) => Promise<Response>)(new Request('http://aria.test/x', {
    method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ likes: 3, impressions: 10 }),
  }), { params: { id: 'p1' } })
}
beforeEach(() => { calls.length = 0 })
const reads = (t: string): R => t === 'social_posts' ? { data: { id: 'p1', business_id: 'b1' }, error: null } : { data: { id: 'b1' }, error: null }

describe('PATCH /api/social/posts/[id]/metrics', () => {
  it('answers 500 when the first write and the retry both error', async () => {
    resolve = (t, ops) => writeOp(ops) ? { data: null, error: { message: 'boom' } } : reads(t)
    const res = await patch()
    expect(res.status).toBe(500)
  })
  it('answers 500 when the write throws', async () => {
    resolve = (t, ops) => { if (writeOp(ops)) throw new Error('network'); return reads(t) }
    const res = await patch()
    expect(res.status).toBe(500)
  })
  it('answers ok when the retry works', async () => {
    let n = 0
    resolve = (t, ops) => writeOp(ops) ? (n++ === 0 ? { data: null, error: { message: 'no column' } } : { data: { id: 'p1' }, error: null }) : reads(t)
    const res = await patch()
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true, post: { id: 'p1' } })
  })
})
