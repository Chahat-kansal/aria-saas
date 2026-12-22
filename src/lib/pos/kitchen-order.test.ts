/** POS-1 — what the customer asked for reaches the sale, the ticket and the kitchen page, word for word. */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { memoryDb, type MemoryDb } from '@/lib/aria/test-fakes/memory-db'
const h = vi.hoisted(() => ({ db: null as unknown as MemoryDb, bg: [] as Array<Promise<unknown>> }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => h.db.client.from(t), rpc: (f: string, a: Record<string, unknown>) => h.db.client.rpc(f, a) } }))
vi.mock('@vercel/functions', () => ({ waitUntil: (p: Promise<unknown>) => { h.bg.push(p) } }))
vi.mock('@/lib/aria/brain', () => ({ logActivity: async () => {}, ariaObserve: async () => {} }))
vi.mock('@/lib/aria/snapshot/business-snapshot', () => ({ refreshBusinessSnapshotAfterSale: async () => {} }))
vi.mock('@/lib/inventory/outlet-stock', () => ({ resolveOutletId: async () => 'o1', adjustOutletStock: async () => 3 }))
vi.mock('@/lib/inventory/record-sale-movement', () => ({ recordSaleMovements: async () => {} }))
import { createSale } from './create-sale'
import { docketLabel, nameWithoutOptions, optionTexts } from './kitchen-text'

const NOTE = 'Severe nut allergy!! please wipe the bench, thanks 🙏'
beforeEach(() => {
  h.bg.length = 0
  h.db = memoryDb({
    businesses: [{ id: 'b1', industry: 'restaurant' }], pos_tables: [{ id: 't4', business_id: 'b1', status: 'available' }],
    pos_products: [{ id: 'p1', business_id: 'b1', name: 'Flat White', is_active: true, track_stock: false, track_inventory: false, kds_station: 'bar' }],
  })
})
const sell = async (over: Record<string, unknown> = {}) => {
  const r = await createSale(h.db.client as never, { businessId: 'b1', userId: 'u1', paymentMethod: 'card', subtotal: 6, taxAmount: 0.55, totalAmount: 6, orderType: 'dine_in', tableId: 't4', tableLabel: 'Table 4', notes: 'Birthday',
    items: [{ product_id: 'p1', product_name: 'Flat White · Oat milk, Large', quantity: 2, unit_price: 3, line_total: 6, item_notes: NOTE, modifiers: [{ id: 'm1', name: 'Oat milk', price_cents: 50 }, { id: 'm2', name: 'Large', price_cents: 0 }] }], ...over } as never)
  await Promise.all(h.bg); return r
}
describe('an order with options, a note and a table', () => {
  it('is on the sale, the station ticket and the kitchen page', async () => {
    await sell(); const t = h.db.tables
    expect(t.pos_sale_items[0].item_notes).toBe(NOTE)
    expect(t.pos_sales[0]).toMatchObject({ order_type: 'dine_in', notes: 'Birthday' })
    expect(t.pos_kds_tickets).toMatchObject([{ station: 'bar', table_label: 'Table 4', quantity: 2, modifiers_summary: 'Oat milk\nLarge', notes: NOTE + '\nOrder: Birthday' }])
    expect(t.pos_kds_orders).toMatchObject([{ table_number: 'Table 4', notes: 'Birthday', items: [{ name: 'Flat White', qty: 2, modifiers: ['Oat milk', 'Large'], special_instructions: NOTE }] }])
    expect(JSON.stringify(t.pos_kds_orders)).not.toContain('price_cents')
  })
  it('the table shows as seated, with this bill', async () => {
    const r = await sell()
    expect(h.db.tables.pos_tables[0]).toMatchObject({ status: 'occupied', current_sale_id: r.sale!.id })
  })
  it('"+ Note" on the till is a ticket of its own', async () => {
    await sell({ items: [{ product_id: 'custom-1', product_name: '📝 Two cutlery sets', quantity: 1, unit_price: 0, line_total: 0 }, { product_id: 'p1', product_name: 'Flat White', quantity: 1, unit_price: 6, line_total: 6 }] })
    expect(h.db.tables.pos_kds_tickets.map(k => k.station)).toEqual(['kitchen', 'bar'])
  })
})
describe('words for the kitchen', () => {
  it('reads options saved as objects or as text', () => { expect(optionTexts([{ name: 'Oat' }, 'No foam', { modifier_name: 'Shot', quantity: 2 }, null, {}])).toEqual(['Oat', 'No foam', '2× Shot']) })
  it('does not repeat the options in the name, and leaves a size alone', () => {
    expect(nameWithoutOptions('Flat White · Oat, Large', ['Oat', 'Large'])).toBe('Flat White')
    expect(nameWithoutOptions('Shirt · Medium', ['Gift wrap'])).toBe('Shirt · Medium')
  })
  it('names the table, or how it leaves', () => {
    expect(docketLabel({ orderType: 'dine_in', table: 'Table 4' })).toBe('Table 4')
    expect(docketLabel({ orderType: 'pickup', name: 'Jo' })).toBe('Pickup · Jo')
  })
})
