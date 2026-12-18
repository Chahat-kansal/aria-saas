import { describe, it, expect, vi, beforeEach } from 'vitest'

// LIVE-REPAIR-5 C1 — inventory PATCH: a failed on-hand read must not be treated as 0 (it overwrote the count with the bare adjustment); the audit insert's returned error is checked (the try never saw it).
// MUTATION CHECK: drop the `if (readErr)` guard (first test goes red: an upsert happens) or the `if (adjErr)` log (second test goes red).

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

const body = { product_id: ID, outlet_id: ID, adjustment: 3 }
describe('PATCH /api/pos/inventory', () => {
  it('answers 500 and writes nothing when the on-hand read errors', async () => {
    resolve = (t, ops) => t === 'pos_outlet_inventory' && !has(ops, 'upsert') ? ERR : OK
    expect((await call('PATCH', '/api/pos/inventory', body)).status).toBe(500)
    expect(writes('upsert')).toHaveLength(0)
  })
  it('logs a failed audit insert and still answers ok (stock already moved)', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    resolve = (t, ops) => t === 'pos_stock_adjustments' ? ERR
      : has(ops, 'upsert') ? { data: { items_on_hand: 8 }, error: null } : { data: { items_on_hand: 5 }, error: null }
    const res = await call('PATCH', '/api/pos/inventory', body)
    expect(res.status).toBe(200)
    expect(spy.mock.calls.some((c) => String(c[0]).includes('audit insert failed'))).toBe(true)
    spy.mockRestore()
  })
})
