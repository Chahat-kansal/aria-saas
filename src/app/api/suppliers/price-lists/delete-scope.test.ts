import { describe, it, expect, vi, beforeEach } from 'vitest'

// LIVE-REPAIR-4 A3 — DELETE (deactivate) must only touch a price list in a business the caller owns.
// MUTATION CHECK: remove the businesses owner check in _DELETE and the first test goes red.
type R = { data: unknown; error: { message: string; code?: string } | null }
type Call = { table: string; ops: [string, unknown[]][] }
const calls: Call[] = []
let resolve: (c: Call) => R = () => ({ data: null, error: null })
function q(table: string) {
  const c: Call = { table, ops: [] }
  calls.push(c)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const p: any = new Proxy({}, {
    get(_t, k) {
      if (k === 'then') return (a: (v: R) => unknown, b?: (e: unknown) => unknown) => Promise.resolve(resolve(c)).then(a, b)
      return (...args: unknown[]) => {
        c.ops.push([String(k), args])
        if (k === 'single' || k === 'maybeSingle') return Promise.resolve(resolve(c))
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
const has = (c: Call, op: string) => c.ops.some((o) => o[0] === op)
const opArgs = (c: Call, op: string) => c.ops.find((o) => o[0] === op)?.[1]
const eqVal = (c: Call, col: string) => c.ops.find((o) => o[0] === 'eq' && o[1][0] === col)?.[1][1]
vi.mock('@anthropic-ai/sdk', () => ({ default: class { messages = { create: async () => ({ content: [{ type: 'text', text: '[{"product_name":"Wine","unit_price":10}]' }] }) } } }))
vi.mock('@/lib/supabase-server', () => ({ createServerSupabaseClient: () => fakeClient }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: fakeClient }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, fn: unknown) => fn }))

let listBiz = 'b2'
beforeEach(() => {
  calls.length = 0
  resolve = (c) => {
    if (c.table === 'supplier_price_lists' && has(c, 'select') && !has(c, 'update')) return { data: { id: 'l1', business_id: listBiz }, error: null }
    if (c.table === 'businesses') return { data: eqVal(c, 'user_id') === 'u1' && eqVal(c, 'id') === 'b1' ? { id: 'b1' } : null, error: null }
    return { data: null, error: null }
  }
})
const del = async () => {
  const { DELETE } = await import('./route')
  return (DELETE as unknown as (r: Request) => Promise<Response>)(new Request('http://aria.test/api/suppliers/price-lists', {
    method: 'DELETE', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: 'l1' }),
  }))
}
const updates = () => calls.filter((c) => c.table === 'supplier_price_lists' && has(c, 'update'))

describe('DELETE /api/suppliers/price-lists', () => {
  it("cannot deactivate another business's price list", async () => {
    listBiz = 'b2'
    const res = await del()
    expect(res.status).toBe(403)
    expect(updates()).toHaveLength(0)
  })
  it("deactivates the caller's own price list, scoped to its business", async () => {
    listBiz = 'b1'
    const res = await del()
    expect(res.status).toBe(200)
    expect(updates()).toHaveLength(1)
    expect(eqVal(updates()[0], 'business_id')).toBe('b1')
  })
})

// LIVE-REPAIR-4 follow-up — POST must not report success when a supplier_price_items batch fails.
// MUTATION CHECK: drop the `if (itemsErr) return ...` line and the test goes red.
describe('POST /api/suppliers/price-lists item batches', () => {
  it('answers 500 when an items batch insert errors', async () => {
    resolve = (c) => {
      if (c.table === 'businesses') return { data: { id: 'b1' }, error: null }
      if (c.table === 'supplier_price_lists') return { data: { id: 'l1' }, error: null }
      if (c.table === 'supplier_price_items') return { data: null, error: { message: 'boom' } }
      return { data: null, error: null }
    }
    const { POST } = await import('./route')
    const res = await (POST as unknown as (r: Request) => Promise<Response>)(new Request('http://aria.test/api/suppliers/price-lists', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ business_id: 'b1', supplier_name: 'S', content: 'Wine 750ml $10' }),
    }))
    expect(res.status).toBe(500)
  })
})
