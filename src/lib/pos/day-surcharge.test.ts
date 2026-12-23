/** POS-2 — the weekend and holiday surcharge: which day, how much, its GST, and what a refund gives back. */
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
import { dayLines, dayNow, menuNotice, NO_DAYS, readDayRules, validPercent } from './day-surcharge'
import { refundWorth } from './refund-math'
import { DAY_SKU, addUp, netLines } from './sale-lines'

const VIC = { timezone: 'Australia/Melbourne', state: 'VIC' }
const all = { saturday: 10, sunday: 12, public_holiday: 15 }
const at = (s: string) => new Date(s)
describe('which day', () => {
  it('is off by default, and off when switched off', () => {
    expect(dayNow(readDayRules([]), VIC, at('2026-12-27T01:00:00Z'))).toBeNull()
    expect(readDayRules([{ payment_type: 'day', day_of_week: [0], amount: 10, is_active: false }, { payment_type: 'card', amount: 1.5, is_active: true }])).toEqual(NO_DAYS)
  })
  it('goes by the clock on the shop wall, on both sides of midnight', () => {
    expect(dayNow(all, VIC, at('2026-12-12T12:59:00Z'))?.kind).toBe('saturday') // 11:59pm Saturday
    expect(dayNow(all, VIC, at('2026-12-12T13:01:00Z'))?.kind).toBe('sunday')
    expect(dayNow(all, VIC, at('2026-12-13T13:01:00Z'))).toBeNull() // 12:01am Monday; still Sunday in UTC
  })
  it('one surcharge: a holiday on a Saturday is a holiday, unless holidays are not charged', () => {
    const boxing = at('2026-12-26T01:00:00Z') // a Saturday
    expect(dayNow(all, VIC, boxing)).toMatchObject({ kind: 'public_holiday', percent: 15, label: 'Public holiday surcharge 15%' })
    expect(dayNow({ ...all, public_holiday: null }, VIC, boxing)?.kind).toBe('saturday')
  })
  it('uses the shop\'s own state, and does not guess without one or past the known dates', () => {
    const cup = at('2026-11-03T01:00:00Z') // Melbourne Cup, a Tuesday
    expect(dayNow(all, VIC, cup)?.kind).toBe('public_holiday')
    expect(dayNow(all, { timezone: 'Australia/Sydney', state: 'NSW' }, cup)).toBeNull()
    expect(dayNow(all, { timezone: 'Australia/Melbourne', state: null }, cup)).toBeNull()
    expect(dayNow(all, VIC, at('2031-12-25T01:00:00Z'))).toBeNull()
  })
  it('a percentage has to make sense', () => { expect([10, '12.5', 0, -5, 51, 'x', null, ''].map(validPercent)).toEqual([10, 12.5, null, null, null, null, null, null]) })
})
describe('how much', () => {
  const sun = dayNow(all, VIC, at('2026-12-13T01:00:00Z'))
  it('is on what is paid, after the discount', () => { expect(dayLines(sun, [{ total: 50, gstFree: false }], 10)).toEqual([{ name: 'Sunday surcharge 12%', amount: 4.8, gstFree: false }]) })
  it('carries GST only on the part that does', () => {
    expect(dayLines(sun, [{ total: 30, gstFree: false }, { total: 20, gstFree: true }])).toEqual([{ name: 'Sunday surcharge 12%', amount: 3.6, gstFree: false }, { name: 'Sunday surcharge 12% (GST-free items)', amount: 2.4, gstFree: true }])
    expect(dayLines(sun, [{ total: 20, gstFree: true }])).toEqual([{ name: 'Sunday surcharge 12%', amount: 2.4, gstFree: true }])
  })
  it('nothing on a free bill, or on an ordinary day', () => { expect([dayLines(sun, [{ total: 5, gstFree: false }], 5), dayLines(null, [{ total: 5, gstFree: false }])]).toEqual([[], []]) })
})
it('no part of a discount lands on the surcharge, wherever its line is, and no cent is lost', () => {
  const day = { unit_price: 3, quantity: 1, line_total: 3, product_sku: DAY_SKU }, item = { unit_price: 10, quantity: 1, line_total: 10 }
  for (const list of [[day, item, item, item], [item, item, item, day]]) {
    const net = netLines(list, 10)
    expect(net[list.indexOf(day)]).toBe(3); expect(Math.round(addUp(net, n => n) * 100)).toBe(2300)
  }
})
it('says what the ACCC says a menu must say', () => {
  expect(menuNotice(NO_DAYS)).toBeNull()
  expect(menuNotice({ saturday: 10, sunday: 10, public_holiday: null })).toBe('A surcharge of 10% applies on Saturdays and Sundays.')
  expect(menuNotice({ saturday: null, sunday: 10, public_holiday: 15 })).toBe('A surcharge of 10% applies on Sundays. A surcharge of 15% applies on public holidays.')
})
describe('on a sale', () => {
  beforeEach(() => {
    h.bg.length = 0
    h.db = memoryDb({ businesses: [{ id: 'b1', industry: 'cafe' }], pos_products: [{ id: 'p1', business_id: 'b1', name: 'Pie', is_active: true, track_stock: false, track_inventory: false }, { id: 'p2', business_id: 'b1', name: 'Bread', is_active: true, track_stock: false, track_inventory: false, gst_exempt: true }], pos_kds_tickets: [], pos_kds_orders: [] })
  })
  it('is on the record, with the right GST, and never on a kitchen docket', async () => {
    const r = await createSale(h.db.client as never, { businessId: 'b1', userId: 'u', paymentMethod: 'card', subtotal: 44, taxAmount: 0, discountAmount: 11, totalAmount: 33,
      items: [{ product_id: 'p1', product_name: 'Pie', quantity: 1, unit_price: 22, line_total: 22 }, { product_id: 'p2', product_name: 'Bread', quantity: 1, unit_price: 18, line_total: 18, tax_rate: 0 },
        { product_id: 'custom-day-0', product_name: 'Sunday surcharge', product_sku: DAY_SKU, quantity: 1, unit_price: 2.2, line_total: 2.2, tax_rate: 10 }, { product_id: 'custom-day-1', product_name: 'Sunday surcharge (GST-free items)', product_sku: DAY_SKU, quantity: 1, unit_price: 1.8, line_total: 1.8, tax_rate: 0 }] } as never)
    await Promise.all(h.bg)
    expect(r.error).toBeNull()
    // Pie after its share of the discount: 22 − 6.05 = 15.95 → 1.45. The surcharge has no share of it: 2.20 → 0.20.
    expect(h.db.tables.pos_sales[0].tax_amount).toBe(1.65)
    expect(h.db.tables.pos_sale_items.filter(i => i.product_sku === DAY_SKU)).toMatchObject([{ product_id: null, line_total: 2.2, business_id: 'b1' }, { line_total: 1.8, tax_rate: 0 }])
    expect(JSON.stringify([h.db.tables.pos_kds_tickets, h.db.tables.pos_kds_orders])).not.toContain('surcharge')
  })
  it('a refund gives back each item\'s share of it, and all of it when everything comes back', () => {
    const items = [{ id: 'a', quantity: 1, unit_price: 20, line_total: 20 }, { id: 'b', quantity: 1, unit_price: 20, line_total: 20 }, { id: 's', quantity: 1, unit_price: 4, line_total: 4, product_sku: DAY_SKU }]
    const sale = { total_amount: 44, tax_amount: 4, discount_amount: 0 }
    expect(refundWorth(sale, items, [{ id: 'a', quantity: 1 }], 0)).toMatchObject({ total: 22, tax: 2, everything: false })
    expect(refundWorth(sale, [{ ...items[0], returned_quantity: 1 }, items[1], items[2]], [{ id: 'b', quantity: 1 }], 22)).toMatchObject({ total: 22, everything: true })
  })
})
