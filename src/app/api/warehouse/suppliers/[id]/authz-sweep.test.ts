import { describe, it, expect, vi, beforeEach } from 'vitest'

// FIX-AUTHZ-SWEEP-1 P4 — both routes verify the SUPPLIER is the caller's, then trusted the body's
// business_id on the ADMIN client: prices POST inserted into any business; send-order wrote price
// rows for any business and read/updated a PO by po_id alone.
//
// MUTATION CHECK: delete the `business_id !== rec.business_id` refusal from either route → its
// "foreign" case goes red; drop `.eq('business_id', rec.business_id)` from send-order's PO read →
// the "PO scoped" case goes red.

const OWN = '11111111-1111-4111-8111-111111111111'
const FOREIGN = '22222222-2222-4222-8222-222222222222'
type Call = { table: string; op: string; args: unknown[] }
let calls: Call[] = []

function adminChain(table: string) {
  const handler: ProxyHandler<object> = {
    get(_t, prop) {
      if (prop === 'then') return (res: (v: unknown) => unknown) => res({ data: [], error: null })
      if (prop === 'maybeSingle' || prop === 'single') return async () => ({ data: { id: 'po1', po_number: 'PO-1', status: 'draft' }, error: null })
      return (...args: unknown[]) => { calls.push({ table, op: String(prop), args }); return proxy }
    },
  }
  const proxy: object = new Proxy({}, handler)
  return proxy
}

vi.mock('@/lib/supabase-server', () => ({
  createServerSupabaseClient: () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'u1' } }, error: null }) },
    from: () => {
      const q = {
        select: () => q, eq: () => q,
        single: async () => ({ data: { id: 's1', name: 'Sup', email: null, order_email: null, business_id: OWN, businesses: { user_id: 'u1', name: 'Mine' } }, error: null }),
      }
      return q
    },
  }),
}))
vi.mock('@/lib/supabase-admin', () => ({
  supabaseAdmin: { from: (t: string) => { calls.push({ table: t, op: 'from', args: [] }); return adminChain(t) } },
}))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, fn: unknown) => fn }))

beforeEach(() => { calls = [] })
type H = (r: Request, c: { params: { id: string } }) => Promise<Response>
const req = (body: unknown) => new Request('http://t/x', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })

describe('warehouse/suppliers/[id]/prices POST', () => {
  it('foreign business_id → 404, nothing written', async () => {
    const { POST } = await import('./prices/route')
    const res = await (POST as H)(req({ business_id: FOREIGN, product_name: 'Milk', cost_price: 2 }), { params: { id: 's1' } })
    expect(res.status).toBe(404)
    expect(calls).toEqual([])
  })
  it('own / omitted business_id → inserted under the supplier business', async () => {
    const { POST } = await import('./prices/route')
    const res = await (POST as H)(req({ product_name: 'Milk', cost_price: 2 }), { params: { id: 's1' } })
    expect(res.status).toBe(200)
    const ins = calls.find(c => c.op === 'insert')
    expect((ins?.args[0] as { business_id: string }).business_id).toBe(OWN)
  })
})

describe('warehouse/suppliers/[id]/send-order POST', () => {
  const items = [{ product_name: 'Milk', unit_cost: 2, qty: 3 }]
  it('foreign business_id → 404, no PO read or write', async () => {
    const { POST } = await import('./send-order/route')
    const res = await (POST as H)(req({ business_id: FOREIGN, po_id: 'po1', items }), { params: { id: 's1' } })
    expect(res.status).toBe(404)
    expect(calls).toEqual([])
  })
  it('own business_id → PO read and update are scoped to the supplier business', async () => {
    const { POST } = await import('./send-order/route')
    const res = await (POST as H)(req({ business_id: OWN, po_id: 'po1', items }), { params: { id: 's1' } })
    expect(res.status).toBe(200)
    const poEqs = calls.filter(c => c.table === 'warehouse_purchase_orders' && c.op === 'eq').map(c => c.args)
    // one scoped read + one scoped update, each with id AND business_id
    expect(poEqs.filter(a => a[0] === 'business_id' && a[1] === OWN)).toHaveLength(2)
  })
})
