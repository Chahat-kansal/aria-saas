import { describe, it, expect } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { resolveCost, resolveCostBatch, resolveCostFor } from '@/lib/inventory/resolve-cost'
import { CAFE_SEED_PRODUCTS } from '@/lib/pos/cafe-seed-products'

// SUBSTRATE move 1 (19 Dec 2026) — a catalogue cost carrying the price × 0.4 signature is UNKNOWN.
// Live, read-only count at fix time: Sip 73 of 95 products have cost_price = round(price*0.4, 2);
// 0 such rows at the other three businesses. The seeders wrote them (seed menu has no costs).
// Before this fix the resolver returned them as a 'catalogue' cost and every margin read 60%.

describe('pure resolver — the fabricated catalogue tier', () => {
  it('Flat White $4.50 / $1.80 (exactly 40%) resolves to unknown, not a 60% margin', () => {
    const r = resolveCost({ cost_price: 1.80, price: 4.50 })
    expect(r.cost).toBeNull()
    expect(r.source).toBe('unknown')
    expect(r.grounding).toBeNull()
  })

  it('the loader wrote price*0.4 unrounded (1.8000000000000003) — still unknown', () => {
    const r = resolveCost({ cost_price: 4.5 * 0.4, price: 4.5 })
    expect(r.source).toBe('unknown')
  })

  it('a real recorded catalogue cost near 40% is still a cost (Apple Juice $2.50 / $6.00)', () => {
    const r = resolveCost({ cost_price: 2.50, price: 6.00 })
    expect(r.cost).toBe(2.50)
    expect(r.source).toBe('catalogue')
  })

  it('recorded transaction tiers are never second-guessed, even at exactly 40%', () => {
    expect(resolveCost({ item_cost: 1.80, price: 4.50 }).source).toBe('outlet')
    expect(resolveCost({ po_confirmed_price: 1.80, price: 4.50 }).source).toBe('purchase_order')
  })

  it('a PO price still beats the fabricated catalogue figure', () => {
    const r = resolveCost({ po_confirmed_price: 2.70, cost_price: 1.80, price: 4.50 })
    expect(r.cost).toBe(2.70)
  })
})

// Minimal chainable fake: every builder method returns the chain; awaiting it (or maybeSingle)
// yields the table's rows. Enough to drive the two orchestrators end to end.
function fakeDb(tables: Record<string, Array<Record<string, unknown>>>): SupabaseClient {
  const from = (t: string) => {
    const rows = tables[t] ?? []
    const filters: Array<[string, unknown]> = []
    const chain: Record<string, unknown> = {}
    const apply = () => rows.filter(r => filters.every(([k, v]) => !(k in r) || r[k] === v))
    for (const m of ['select', 'order', 'limit', 'in', 'gt', 'range']) chain[m] = () => chain
    chain.eq = (k: string, v: unknown) => { if (!k.includes('.')) filters.push([k, v]); return chain }
    chain.maybeSingle = () => Promise.resolve({ data: apply()[0] ?? null, error: null })
    chain.then = (res: (v: unknown) => unknown) => Promise.resolve({ data: apply(), error: null }).then(res)
    return chain
  }
  return { from } as unknown as SupabaseClient
}

const BIZ = 'biz-1'
const db = () => fakeDb({
  pos_products: [
    { id: 'flat-white', business_id: BIZ, price: 4.50, cost_price: 1.80 },   // fabricated
    { id: 'apple-juice', business_id: BIZ, price: 6.00, cost_price: 2.50 },  // real
    { id: 'cortado', business_id: BIZ, price: 4.50, cost_price: 1.80 },      // fabricated, but has a PO
  ],
  pos_outlet_inventory: [],
  pos_purchase_order_lines: [],
  pos_purchase_order_items: [{ product_id: 'cortado', unit_cost: 2.70 }],
})

describe('orchestrators inherit it — every resolver caller', () => {
  it('resolveCostBatch: fabricated → unknown, real catalogue kept, PO wins', async () => {
    const m = await resolveCostBatch(db(), BIZ, null)
    expect(m.get('flat-white')).toEqual({ cost: null, source: 'unknown', grounding: null })
    expect(m.get('apple-juice')?.cost).toBe(2.50)
    expect(m.get('cortado')?.cost).toBe(2.70)
  })

  it('resolveCostFor: fabricated → unknown', async () => {
    const r = await resolveCostFor(db(), BIZ, 'flat-white', null)
    expect(r.source).toBe('unknown')
    expect(r.cost).toBeNull()
  })
})

describe('the cafe seeder no longer writes a fabricated cost forward', () => {
  it('no seeded product carries price × 0.4 (the seed menu has no recorded costs)', () => {
    const fabricated = CAFE_SEED_PRODUCTS.filter(p => p.cost_price != null && Math.abs(p.cost_price - p.price * 0.4) < 0.005)
    expect(fabricated).toEqual([])
    expect(CAFE_SEED_PRODUCTS.length).toBeGreaterThan(0)
  })
})

describe('stock value keeps the MS9 "cost looks derived" flag once the cost is unknown', () => {
  it('Flat White is unknown-cost AND still flagged suspect (the panel filter keeps working)', async () => {
    const { computeStockValue } = await import('@/lib/inventory/stock-value')
    const sb = fakeDb({
      pos_products: [{ id: 'flat-white', business_id: BIZ, price: 4.5, cost_price: 1.8 }],
      pos_outlet_inventory: [{ product_id: 'flat-white', business_id: BIZ, items_on_hand: 10, item_cost: null, last_item_cost: null, pos_products: { name: 'Flat White', price: 4.5, cost_price: 1.8 } }],
      pos_purchase_order_lines: [], pos_purchase_order_items: [],
    })
    const sv = await computeStockValue(sb, BIZ, null)
    const row = sv.products.find(p => p.id === 'flat-white')
    expect(row?.unit_cost).toBeNull()
    expect(row?.cost_price_suspect).toBe(true)
  })
})
