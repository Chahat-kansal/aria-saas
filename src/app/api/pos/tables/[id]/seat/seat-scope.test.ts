import { describe, it, expect, vi, beforeEach } from 'vitest'

// LIVE-REPAIR-5 follow-up — seating a table: the sale_id must belong to the caller's business (404 otherwise), and the update is scoped by business_id.
// MUTATION CHECK: drop the sale ownership check (first test goes red) or the update's .eq('business_id') (last test goes red).

type Op = { m: string; a: unknown[] }
type R = { data: unknown; error: { message: string } | null }
const calls: { table: string; ops: Op[] }[] = []
let resolve: (table: string, ops: Op[]) => R = () => ({ data: null, error: null })
function q(table: string) {
  const ops: Op[] = []
  calls.push({ table, ops })
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const p: any = new Proxy({}, {
    get(_t, k) {
      if (k === 'then') return (a: (v: R) => unknown, b?: (e: unknown) => unknown) => Promise.resolve(resolve(table, ops)).then(a, b)
      return (...args: unknown[]) => {
        ops.push({ m: String(k), a: args })
        if (k === 'single' || k === 'maybeSingle') return Promise.resolve(resolve(table, ops))
        return p
      }
    },
  })
  return p
}
const fakeClient = {
  from: (t: string) => q(t),
  auth: { getUser: async () => ({ data: { user: { id: 'u1' } }, error: null }) },
}
const has = (ops: Op[], m: string) => ops.some((o) => o.m === m)
const writes = (m: string) => calls.filter((c) => has(c.ops, m))
const ERR = { data: null, error: { message: 'boom' } }
const OK = { data: null, error: null }

vi.mock('@/lib/supabase-server', () => ({ createServerSupabaseClient: () => fakeClient }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: fakeClient }))
vi.mock('@/lib/api/with-error-capture', () => ({
  withErrorCapture: (_n: string, fn: unknown) => fn,
  withBusinessContext: (_n: string, fn: (r: Request, c: unknown, b: unknown) => unknown) =>
    (r: Request, c: unknown) => fn(r, c, { supabase: fakeClient, userId: 'u1', businessId: 'b1' }),
}))

const ID = '11111111-1111-4111-8111-111111111111'
const call = async (method: string, url: string, body?: unknown, ctx: unknown = {}) => {
  const mod = await import('./route') as unknown as Record<string, (r: Request, c: unknown) => Promise<Response>>
  return mod[method](new Request('http://aria.test' + url, {
    method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body),
  }), ctx)
}
beforeEach(() => { calls.length = 0; resolve = () => OK })

const SALE = '22222222-2222-4222-8222-222222222222'
const ctx = { params: Promise.resolve({ id: 't1' }) }
const base = (t: string): R => t === 'user_active_business' ? { data: { business_id: 'b1' }, error: null }
  : t === 'pos_tables' ? { data: { id: 't1' }, error: null } : { data: { id: SALE }, error: null }
describe('POST /api/pos/tables/[id]/seat', () => {
  it('answers 404 and updates nothing when the sale is not this business\'s', async () => {
    resolve = (t) => t === 'pos_sales' ? OK : base(t)
    expect((await call('POST', '/api/pos/tables/t1/seat', { sale_id: SALE }, ctx)).status).toBe(404)
    expect(writes('update')).toHaveLength(0)
  })
  it('checks the sale against the business', async () => {
    resolve = base
    expect((await call('POST', '/api/pos/tables/t1/seat', { sale_id: SALE }, ctx)).status).toBe(200)
    const s = calls.find((c) => c.table === 'pos_sales')!
    expect(s.ops.filter((o) => o.m === 'eq').map((o) => o.a)).toEqual([['id', SALE], ['business_id', 'b1']])
  })
  it('scopes the table update by business_id', async () => {
    resolve = base
    await call('POST', '/api/pos/tables/t1/seat', {}, ctx)
    const u = writes('update')[0]
    expect(u.ops.filter((o) => o.m === 'eq').map((o) => o.a)).toEqual([['id', 't1'], ['business_id', 'b1']])
  })
})
