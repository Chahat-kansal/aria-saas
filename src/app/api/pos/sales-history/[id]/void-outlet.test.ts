import { describe, it, expect, vi, beforeEach } from 'vitest'

// LIVE-REPAIR-5 C2 — voiding from sales history must return stock to the SALE's outlet. The select omitted outlet_id, so it always fell back to the default outlet.
// MUTATION CHECK: remove `, outlet_id` from the _DELETE pos_sales select and the test goes red (stock goes to the default outlet).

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
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { ...fakeClient, rpc: async () => ({ data: null, error: null }) } }))
vi.mock('@/lib/api/with-error-capture', () => ({
  withErrorCapture: (_n: string, fn: unknown) => fn,
  withBusinessContext: (_n: string, fn: (r: Request, c: unknown, b: unknown) => unknown) =>
    (r: Request, c: unknown) => fn(r, c, { supabase: fakeClient, userId: 'u1', businessId: 'b1' }),
}))
const adjust = vi.fn(async (..._a: unknown[]) => 1)
vi.mock('@/lib/loyalty/reverseEarnOnSale', () => ({ reverseEarnOnSale: vi.fn(async () => undefined) }))
vi.mock('@/lib/inventory/record-sale-movement', () => ({ recordSaleMovements: vi.fn(async () => undefined), VOID_MOVEMENT_TYPE: 'void' }))
vi.mock('@/lib/inventory/outlet-stock', () => ({
  resolveOutletId: async (_s: unknown, _b: string, requested: string | null) => requested ?? 'default-outlet',
  adjustOutletStock: (...a: unknown[]) => adjust(...a),
}))
vi.mock('@/lib/aria/brain', () => ({ ariaObserve: vi.fn(async () => undefined) }))

const ID = '11111111-1111-4111-8111-111111111111'
const call = async (method: string, url: string, body?: unknown, ctx: unknown = {}) => {
  const mod = await import('./route') as unknown as Record<string, (r: Request, c: unknown) => Promise<Response>>
  return mod[method](new Request('http://aria.test' + url, {
    method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body),
  }), ctx)
}
beforeEach(() => { calls.length = 0; resolve = () => OK })

// The fake honours the select list for pos_sales, so a column that is not selected is not returned.
const FULL_SALE: Record<string, unknown> = { id: 's1', business_id: 'b1', status: 'completed', total_amount: 10, outlet_id: 'sale-outlet' }
describe('DELETE /api/pos/sales-history/[id] (void)', () => {
  it('returns stock to the outlet the sale was made at', async () => {
    resolve = (t, ops) => {
      if (t === 'pos_users') return { data: { id: 'p1', role: 'owner', permissions: null }, error: null }
      if (t === 'pos_sales' && has(ops, 'select')) {
        const cols = String(ops.find((o) => o.m === 'select')!.a[0]).split(',').map((s) => s.trim())
        return { data: cols[0] === '*' ? FULL_SALE : Object.fromEntries(cols.map((c) => [c, FULL_SALE[c]])), error: null }
      }
      // POS-1: only a counted item goes back on the shelf, so the void now asks which are counted.
      if (t === 'pos_products') return { data: [{ id: 'prod1', track_stock: true, track_inventory: true }], error: null }
      if (t === 'pos_sale_items') return { data: [{ product_id: 'prod1', quantity: 2 }], error: null }
      return OK
    }
    const res = await call('DELETE', '/api/pos/sales-history/s1', { reason: 'mistake' }, { params: { id: 's1' } })
    expect(res.status).toBe(200)
    expect(adjust).toHaveBeenCalledTimes(1)
    expect((adjust.mock.calls[0][1] as { outletId: string }).outletId).toBe('sale-outlet')
  })
})

// LIVE-REPAIR-5 follow-up — fail closed when the void update fails; audit-row errors are logged.
describe('void: fail closed + audit logging', () => {
  const base = (t: string, ops: Op[]): R => {
    if (t === 'pos_users') return { data: { id: 'p1', role: 'owner', permissions: null }, error: null }
    if (t === 'pos_sales' && !has(ops, 'update')) return { data: FULL_SALE, error: null }
    if (t === 'pos_sale_items') return { data: [{ product_id: 'prod1', quantity: 2 }], error: null }
    return OK
  }
  it('answers 500 and reverses nothing when the status update fails', async () => {
    adjust.mockClear()
    const { reverseEarnOnSale } = await import('@/lib/loyalty/reverseEarnOnSale')
    vi.mocked(reverseEarnOnSale).mockClear()
    resolve = (t, ops) => t === 'pos_sales' && has(ops, 'update') ? ERR : base(t, ops)
    const res = await call('DELETE', '/api/pos/sales-history/s1', { reason: 'mistake' }, { params: { id: 's1' } })
    expect(res.status).toBe(500)
    expect(reverseEarnOnSale).not.toHaveBeenCalled()
    expect(adjust).not.toHaveBeenCalled()
    expect(writes('insert')).toHaveLength(0)
  })
  it('logs a failed void audit insert and still answers ok', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    resolve = (t, ops) => t === 'pos_sale_edits' ? ERR : base(t, ops)
    const res = await call('DELETE', '/api/pos/sales-history/s1', { reason: 'mistake' }, { params: { id: 's1' } })
    expect(res.status).toBe(200)
    expect(spy.mock.calls.some((c) => String(c[0]).includes('void] pos_sale_edits insert failed'))).toBe(true)
    spy.mockRestore()
  })
  it('PATCH logs a failed edit audit insert and still answers ok', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    resolve = (t, ops) => t === 'pos_sale_edits' ? ERR : base(t, ops)
    const res = await call('PATCH', '/api/pos/sales-history/s1', { field_changed: 'notes', new_value: 'x', reason: 'r' }, { params: { id: 's1' } })
    expect(res.status).toBe(200)
    expect(spy.mock.calls.some((c) => String(c[0]).includes('edit] pos_sale_edits insert failed'))).toBe(true)
    spy.mockRestore()
  })
})
