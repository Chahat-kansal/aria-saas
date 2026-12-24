import { describe, it, expect, vi, beforeEach } from 'vitest'

// LIVE-REPAIR-5 B14 — (1) getBizId used .maybeSingle() without .limit(1), so an owner with two
// active businesses got a PostgREST error → 404. It now resolves via the canonical getBid() and
// re-checks ownership (the route writes through supabaseAdmin). (2) pos/suppliers "Send PO" posts
// `lines`, which were dropped: they are now inserted into pos_purchase_order_lines, errors checked.
//
// MUTATION CHECK: restore the old getBizId (no getBid, multi-row maybeSingle) → test 1 red; delete
// the lines insert block → test 2 red; drop the lineErr check → test 3 red.

const LINE_COLS = new Set(['id', 'business_id', 'order_id', 'product_id', 'product_name', 'product_sku', 'supplier_id', 'supplier_name', 'quantity_cases', 'quantity_items', 'unit', 'last_purchase_price', 'suggested_price', 'open_market_low', 'open_market_high', 'open_market_source', 'confirmed_price', 'line_total', 'notes', 'sort_order', 'created_at', 'updated_at', 'quantity', 'unit_cost', 'total_cost', 'sku', 'barcode'])
const lineInserts: Array<Array<Record<string, unknown>>> = []
let lineError: { message: string } | null = null
let ownsActive = true

vi.mock('@/lib/auth/get-bid', () => ({ getBid: async () => 'b2' }))
vi.mock('@/lib/supabase-server', () => ({
  createServerSupabaseClient: () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'u1' } }, error: null }) },
    from: (table: string) => {
      const eqs: Record<string, unknown> = {}
      let limited = false
      const q: Record<string, unknown> = {
        select: () => q,
        eq: (k: string, v: unknown) => { eqs[k] = v; return q },
        order: () => q,
        limit: () => { limited = true; return q },
        maybeSingle: async () => {
          if (table !== 'businesses') return { data: null, error: null }
          // two active businesses owned by u1: an unlimited, unfiltered-by-id lookup errors like PostgREST
          if (!eqs.id && !limited) return { data: null, error: { message: 'JSON object requested, multiple (or no) rows returned' } }
          if (eqs.id === 'b2' && ownsActive) return { data: { id: 'b2' }, error: null }
          return { data: null, error: null }
        },
      }
      return q
    },
  }),
}))
vi.mock('@/lib/supabase-admin', () => ({
  supabaseAdmin: {
    from: (table: string) => {
      const q: Record<string, unknown> = {
        select: () => q, eq: () => q, limit: () => q, order: () => q, range: () => q,
        in: (_k: string, ids: string[]) => { const some = { order: () => some, range: async () => ({ data: ids.map(id => ({ id })), error: null }) }; return some },
        maybeSingle: async () => ({ data: { id: 'sup1' }, error: null }),
        insert: (rows: unknown) => {
          if (table === 'pos_purchase_order_lines') {
            const arr = rows as Array<Record<string, unknown>>
            const bad = arr.flatMap(r => Object.keys(r)).find(k => !LINE_COLS.has(k))
            if (!bad && !lineError) lineInserts.push(arr)
            return Promise.resolve({ error: lineError ?? (bad ? { message: `column ${bad} does not exist` } : null) })
          }
          return { select: () => ({ single: async () => ({ data: { id: 'po1' }, error: null }) }) }
        },
      }
      return q
    },
  },
}))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, fn: unknown) => fn }))

const post = async (body: unknown) => {
  const { POST } = await import('./route')
  return (POST as unknown as (r: Request) => Promise<Response>)(new Request('http://t/api/pos/purchase-orders', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  }))
}

beforeEach(() => { lineInserts.length = 0; lineError = null; ownsActive = true })

describe('purchase-orders POST', () => {
  it('works for an owner of two active businesses (active one resolved)', async () => {
    const res = await post({ supplier_id: 'sup1' })
    expect(res.status).toBe(200)
  })

  it('stores the supplier page’s lines in pos_purchase_order_lines', async () => {
    const res = await post({ supplier_id: 'sup1', lines: [
      { product_id: 'p1', name: 'Milk 2L', sku: 'M2', qty: 6, cost: 2.5 },
      { product_id: 'p2', name: 'Cups', sku: null, qty: 2, cost: null },
    ] })
    expect(res.status).toBe(200)
    expect(lineInserts[0]).toHaveLength(2)
    expect(lineInserts[0][0]).toMatchObject({ order_id: 'po1', business_id: 'b2', product_id: 'p1', product_name: 'Milk 2L', quantity: 6, unit_cost: 2.5, line_total: 15 })
    expect(lineInserts[0][1]).toMatchObject({ unit_cost: null, line_total: null })
  })

  it('surfaces a failed line insert', async () => {
    lineError = { message: 'boom' }
    const res = await post({ supplier_id: 'sup1', lines: [{ product_id: 'p1', name: 'Milk', qty: 1, cost: 1 }] })
    expect(res.status).toBe(500)
  })

  it('refuses a business the caller does not own', async () => {
    ownsActive = false
    const res = await post({ supplier_id: 'sup1' })
    expect(res.status).toBe(404)
  })
})
