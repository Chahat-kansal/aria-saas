import { describe, it, expect, vi, beforeEach } from 'vitest'

// LIVE-REPAIR-5 C1 — binding modifier groups must not answer ok:true when the delete or insert failed.
// MUTATION CHECK: drop the `if (delErr)` guard (delete test goes red) or the `if (insErr)` guard (insert test goes red).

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

const withProduct = (t: string): R => t === 'pos_products' ? { data: { id: ID }, error: null } : OK
const body = { product_id: ID, group_ids: ['g1', 'g2'] }
describe('POST /api/pos/product-modifier-groups', () => {
  it('answers 500 and inserts nothing when the delete errors', async () => {
    resolve = (t, ops) => has(ops, 'delete') ? ERR : withProduct(t)
    expect((await call('POST', '/api/pos/product-modifier-groups', body)).status).toBe(500)
    expect(writes('insert')).toHaveLength(0)
  })
  it('answers 500 when the insert errors', async () => {
    resolve = (t, ops) => has(ops, 'insert') ? ERR : withProduct(t)
    expect((await call('POST', '/api/pos/product-modifier-groups', body)).status).toBe(500)
  })
  it('answers ok when both work', async () => {
    resolve = withProduct
    expect(await (await call('POST', '/api/pos/product-modifier-groups', body)).json()).toEqual({ ok: true, bound: 2 })
  })
})

// LIVE-REPAIR-5 follow-up — GET read errors are 500, not an empty list.
describe('GET /api/pos/product-modifier-groups', () => {
  const biz = (t: string): R => t === 'user_active_business' ? { data: { business_id: 'b1' }, error: null }
    : t === 'pos_product_modifier_groups' ? { data: [{ group_id: 'g1', display_order: 0 }], error: null } : { data: [], error: null }
  for (const table of ['pos_product_modifier_groups', 'pos_modifier_groups', 'pos_modifiers']) {
    it(`answers 500 when the ${table} read errors`, async () => {
      resolve = (t) => t === table ? ERR : biz(t)
      expect((await call('GET', '/api/pos/product-modifier-groups?product_id=' + ID)).status).toBe(500)
    })
  }
})
