/** POS-1 — tax is worked out on what was paid, and a real zero stays zero. */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { memoryDb, type MemoryDb } from '@/lib/aria/test-fakes/memory-db'
const h = vi.hoisted(() => ({ db: null as unknown as MemoryDb }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => h.db.client.from(t), rpc: (f: string, a: Record<string, unknown>) => h.db.client.rpc(f, a) } }))
vi.mock('@vercel/functions', () => ({ waitUntil: () => {} }))
vi.mock('@/lib/aria/brain', () => ({ logActivity: async () => {}, ariaObserve: async () => {} }))
vi.mock('@/lib/inventory/outlet-stock', () => ({ resolveOutletId: async () => 'o1', adjustOutletStock: async () => 3 }))
vi.mock('@/lib/inventory/record-sale-movement', () => ({ recordSaleMovements: async () => {} }))
vi.mock('@/lib/pos/kds-fire', () => ({ fireKdsTickets: async () => ({ fired_count: 0, errors: [] }) }))
import { createSale } from './create-sale'
import { netLines } from './sale-lines'

const line = (id: string, price: number, over = {}) => ({ product_id: id, product_name: id, quantity: 1, unit_price: price, line_total: price, tax_rate: 10, ...over })
const tax = async (items: unknown[], over: Record<string, unknown> = {}) => {
  const total = (items as Array<{ line_total: number }>).reduce((s, i) => s + i.line_total, 0) - (Number(over.discountAmount) || 0)
  const r = await createSale(h.db.client as never, { businessId: 'b1', userId: 'u1', paymentMethod: 'card', subtotal: total, totalAmount: total, taxAmount: +(total - total / 1.1).toFixed(2), items, ...over } as never)
  expect(r.error).toBeNull()
  return r.sale!.tax_amount
}
beforeEach(() => {
  const p = (id: string, code: string | null, over = {}) => ({ id, business_id: 'b1', name: id, is_active: true, track_stock: false, track_inventory: false, tax_code_id: code, ...over })
  h.db = memoryDb({
    pos_products: [p('coffee', 'gst'), p('milk', 'free'), p('plain', null), p('bread', null, { gst_exempt: true })],
    pos_tax_codes: [{ id: 'gst', business_id: 'b1', is_active: true, code: 'GST', name: 'GST', rate: 10, is_inclusive: true }, { id: 'free', business_id: 'b1', is_active: true, code: 'GST_FREE', name: 'Free', rate: 0, is_inclusive: true }],
    pos_customers: [{ id: 'c1', business_id: 'b1', tax_exempt: true }],
  })
})
describe('GST on a sale', () => {
  it('a discount on the sale lowers it: $110 less $55 carries $5, not $10', async () => { expect(await tax([line('coffee', 110)], { discountAmount: 55 })).toBe(5) })
  it('a discount on the line lowers it', async () => { expect(await tax([line('coffee', 110, { discount_percent: 50, line_total: 55 })])).toBe(5) })
  it('a GST-free sale has none: the till\'s flat 1/11 is not used instead', async () => { expect(await tax([line('milk', 11)])).toBe(0) })
  it('"GST exempt" on the product counts even when the till sends 10%', async () => { expect(await tax([line('bread', 11)])).toBe(0) })
  it('a mixed bill taxes the taxable part, coded or not', async () => {
    expect(await tax([line('milk', 11), line('plain', 11)])).toBe(1)
    expect(await tax([line('coffee', 11), line('bread', 11), line('custom-1', 22, { tax_rate: 0 })])).toBe(1)
  })
  it('each saved line says whether it is taxable, and the till is told', async () => {
    await tax([line('milk', 11), line('coffee', 11), line('bread', 11), line('plain', 11)])
    expect(h.db.tables.pos_sale_items.map(i => i.tax_rate)).toEqual([0, 10, 0, 10])
  })
  it('a tax-exempt customer pays none', async () => { expect(await tax([line('coffee', 11)], { customerId: 'c1' })).toBe(0) })
  it('an ordinary sale keeps the till\'s own figure', async () => { expect(await tax([line('plain', 5)], { taxAmount: 0.45 })).toBe(0.45) })
})
describe('what each line was sold for', () => {
  it('the shares add up to the discount exactly', () => {
    const n = netLines([line('a', 3.33), line('b', 3.33), line('c', 3.34)], 1)
    expect(Math.round(n.reduce((s, x) => s + x, 0) * 100)).toBe(900)
    expect(netLines([line('a', 5)], 9)).toEqual([0])
  })
})
