/**
 * TILL-FIX-1 P3 — a sale sent twice is recorded once, and a sale that failed half-way is not mistaken
 * for a saved one. MUTATION CHECKS: docs/aria/RUN-TILL-FIX-1.md.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { memoryDb, type MemoryDb } from '@/lib/aria/test-fakes/memory-db'

const h = vi.hoisted(() => ({ db: null as unknown as MemoryDb }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => h.db.client.from(t), rpc: (f: string, a: Record<string, unknown>) => h.db.client.rpc(f, a) } }))
vi.mock('@vercel/functions', () => ({ waitUntil: () => {} }))
vi.mock('@/lib/aria/brain', () => ({ logActivity: async () => {}, ariaObserve: async () => {} }))
vi.mock('@/lib/inventory/outlet-stock', () => ({ resolveOutletId: async () => 'o1', adjustOutletStock: vi.fn(async () => 3) }))
vi.mock('@/lib/inventory/record-sale-movement', () => ({ recordSaleMovements: async () => {} }))
vi.mock('@/lib/pos/kds-fire', () => ({ fireKdsTickets: async () => ({ fired_count: 0, errors: [] }) }))
import { createSale } from './create-sale'
import { adjustOutletStock } from '@/lib/inventory/outlet-stock'

const KEY = 'sale-b1-ses1-r1'
const params = (over: Record<string, unknown> = {}) => ({
  businessId: 'b1', userId: 'u1', paymentMethod: 'card', subtotal: 5, taxAmount: 0.45, totalAmount: 5, idempotencyKey: KEY,
  items: [{ product_id: 'p1', product_name: 'Flat White', quantity: 1, unit_price: 5, line_total: 5 }], ...over,
}) as Parameters<typeof createSale>[1]
const sell = (over?: Record<string, unknown>) => createSale(h.db.client as never, params(over))
const old = new Date(Date.now() - 5 * 60_000).toISOString(), justNow = new Date().toISOString()

beforeEach(() => {
  vi.mocked(adjustOutletStock).mockClear()
  h.db = memoryDb({ pos_products: [{ id: 'p1', business_id: 'b1', name: 'Flat White', is_active: true, track_stock: false, track_inventory: false, stock_quantity: 0 }] },
    { pos_sales: [['business_id', 'idempotency_key']] })
})

describe('a sale sent twice', () => {
  it('is one sale, one line, one payment', async () => {
    const a = await sell(), b = await sell()
    expect(a.sale?.id).toBe(b.sale?.id)
    expect([h.db.tables.pos_sales.length, h.db.tables.pos_sale_items.length, h.db.tables.pos_sale_payments.length]).toEqual([1, 1, 1])
  })
  it('two at the very same moment: one is saved, the other is told to come back, never "refused"', async () => {
    const [a, b] = await Promise.all([sell(), sell()])
    expect([a.status, b.status].sort()).toEqual([200, 409])
    expect(h.db.tables.pos_sales.length).toBe(1)
    expect((await sell()).status).toBe(200)
    expect(h.db.tables.pos_sale_payments.length).toBe(1)
  })
})

describe('a sale that failed half-way', () => {
  for (const [what, t] of [['its items', 'pos_sale_items'], ['its payment', 'pos_sale_payments']] as const) {
    it(`could not write ${what}: the retry makes a real sale instead of answering with the voided one`, async () => {
      h.db.failNext[t + '.insert'] = 'boom'
      const first = await sell()
      expect(first).toMatchObject({ error: 'boom', voided: true })
      const again = await sell()
      expect(again.error).toBeNull()
      expect(again.sale?.status).toBe('completed')
      expect(h.db.tables.pos_sales.map(s => s.status)).toEqual(['voided', 'completed'])
    })
  }
  it('a voided attempt from before this change still holds the key: it is freed', async () => {
    h.db.tables.pos_sales = [{ id: 's0', business_id: 'b1', idempotency_key: KEY, status: 'voided', notes: 'system:items_insert_failed', created_at: old }]
    expect((await sell()).sale?.status).toBe('completed')
  })
  it('a sale a person voided stays the answer: it was saved', async () => {
    const a = await sell(); h.db.tables.pos_sales[0].status = 'voided'; h.db.tables.pos_sales[0].notes = 'wrong table'
    expect((await sell()).sale?.id).toBe(a.sale?.id)
    expect(h.db.tables.pos_sales.length).toBe(1)
  })
  it('died before its items were written: too recent = come back; old = made afresh', async () => {
    h.db.tables.pos_sales = [{ id: 's0', business_id: 'b1', idempotency_key: KEY, status: 'completed', created_at: justNow }]
    expect((await sell()).status).toBe(409)
    h.db.tables.pos_sales[0].created_at = old
    const r = await sell()
    expect(r.sale?.id).not.toBe('s0')
    expect(h.db.tables.pos_sale_items.length).toBe(1)
    expect(h.db.tables.pos_sales[0].status).toBe('voided')
  })
})

describe('what can be sold', () => {
  it('an item that is not counted needs no stock and moves none; either flag is enough', async () => {
    Object.assign(h.db.tables.pos_products[0], { track_stock: true, track_inventory: false })
    expect((await sell()).error).toBeNull()
    expect(adjustOutletStock).not.toHaveBeenCalled()
  })
  it('a counted item with nothing left is refused, with the reason', async () => {
    Object.assign(h.db.tables.pos_products[0], { track_stock: true, track_inventory: true })
    expect(await sell()).toMatchObject({ status: 400, error: 'Insufficient stock for: Flat White' })
  })
  it('sold out does not stop a sale: it was already in the cart', async () => {
    h.db.tables.pos_products[0].status = 'sold_out'
    expect((await sell()).error).toBeNull()
  })
  it('a "+ Item" line has no product: it is saved by name and price', async () => {
    const r = await sell({ items: [{ product_id: 'custom-17', product_name: 'Candle', quantity: 1, unit_price: 9, line_total: 9 }] })
    expect(r.error).toBeNull()
    expect(h.db.tables.pos_sale_items[0]).toMatchObject({ product_id: null, product_name: 'Candle' })
  })
  it('a bill a reward brought to $0 carries no tax, and the reward does not sink the promotions record', async () => {
    await sell({ totalAmount: 0, discountAmount: 5, taxAmount: 0, appliedDiscounts: [{ promotion_id: 'loyalty-redeem-r1', promotion_name: 'Free', type: 'amount_off', amount_off: 5 }, { promotion_id: 'promo-1', promotion_name: 'Happy hour', type: 'amount_off', amount_off: 1 }] })
    expect(h.db.tables.pos_sales[0].tax_amount).toBe(0)
    expect(h.db.tables.pos_promotion_redemptions.map(r => r.promotion_id)).toEqual(['promo-1'])
  })
})
