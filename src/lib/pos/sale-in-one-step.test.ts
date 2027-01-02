/**
 * M57, M56a — a sale saved in one database step is the same sale as one saved in three. The SQL itself is run on a real PostgreSQL by
 * scripts/pos/sale-atomic-proof.mjs; here the function's stand-in does what that file does, and createSale is asked for both.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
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

type Row = Record<string, unknown>
const BILL = '4d5e6f70-1111-4222-8333-444455556666'
const base = { businessId: 'b1', userId: 'u1', paymentMethod: 'card', subtotal: 5, taxAmount: 0.45, totalAmount: 5, idempotencyKey: 'k1', items: [{ product_id: 'p1', product_name: 'Flat White', quantity: 1, unit_price: 5, line_total: 5 }, { product_id: 'custom-1', product_name: 'Candle', quantity: 2, unit_price: 0, line_total: 0, item_notes: 'blue' }] }
const sell = (over: Row = {}) => createSale(h.db.client as never, { ...base, ...over } as Parameters<typeof createSale>[1])
const fresh = () => {
  h.db = memoryDb({ pos_products: [{ id: 'p1', business_id: 'b1', name: 'Flat White', is_active: true, track_stock: true, track_inventory: true, stock_quantity: 9 }], pos_sales: [], pos_sale_items: [], pos_sale_payments: [] },
    { pos_sales: [['business_id', 'idempotency_key']], pos_sale_payments: [['sale_id', 'line_no']] })
  let n = 0
  h.db.rpc.write_sale_together = ({ p_sale, p_items, p_payments }, t) => {
    const s = p_sale as Row, was = t.pos_sales.find(x => s.idempotency_key != null && x.business_id === s.business_id && x.idempotency_key === s.idempotency_key)
    if (was) return { sale: was, already: true }
    const sale = { id: `pos_sales-one-${++n}`, ...s }, own = { sale_id: sale.id, business_id: s.business_id }
    t.pos_sales.push(sale); t.pos_sale_items.push(...(p_items as Row[]).map((r, i) => ({ id: `i${i}`, ...r, ...own }))); t.pos_sale_payments.push(...(p_payments as Row[]).map((r, i) => ({ id: `p${i}`, ...r, ...own })))
    return { sale, already: false }
  }
}
const saved = () => Object.fromEntries(['pos_sales', 'pos_sale_items', 'pos_sale_payments'].map(t => [t, h.db.tables[t].map(({ id: _i, sale_id: _s, price_override_at: _a, ...r }) => r)]))
const on = () => vi.stubEnv('ARIA_SALE_ATOMIC', 'on')
beforeEach(() => { fresh(); vi.mocked(adjustOutletStock).mockClear() })
afterEach(() => vi.unstubAllEnvs())

describe('one step or three, the same rows', () => {
  for (const [name, over] of Object.entries({
    'one card payment': {},
    'cash with change': { paymentMethod: 'cash', cashTendered: 10, changeGiven: 5 },
    'the old cash and card pair, with a tip': { paymentMethod: 'split', splitCash: 2, splitCard: 3, tipAmount: 1 },
    'three people, one tip, one reference': { paymentMethod: 'split', splitPayments: [{ method: 'card', amount: 2, reference: 'pi_1' }, { method: 'cash', amount: 2, tip: 1 }, { method: 'card', amount: 1 }] },
    'sold with no signal': { synced: { fromOffline: true, queuedAt: '2026-12-26T01:02:03.000Z' } },
    'a changed price': { items: [{ ...base.items[0], price_overridden: true, original_unit_price: 6, price_override_reason: 'loyal' }] },
    'a bill the server never heard of': { openBill: { id: BILL } },
    'no key': { idempotencyKey: null },
  } as Record<string, Row>)) it(name, async () => {
    expect((await sell(over)).error).toBeNull()
    const three = saved()
    expect(h.db.rpcs.some(r => r.fn === 'write_sale_together')).toBe(false)
    fresh(); on()
    expect((await sell(over)).error).toBeNull()
    expect(h.db.rpcs.filter(r => r.fn === 'write_sale_together')).toHaveLength(1)
    expect(saved()).toEqual(three)
    expect(three.pos_sale_payments.length).toBeGreaterThan(0)
  })
  it('sent again: one sale, and the stock moves once', async () => {
    on()
    const a = await sell(), b = await sell()
    expect(b.sale?.id).toBe(a.sale?.id)
    expect([h.db.tables.pos_sales.length, h.db.tables.pos_sale_items.length, h.db.tables.pos_sale_payments.length]).toEqual([1, 2, 1])
    expect(adjustOutletStock).toHaveBeenCalledTimes(1)
  })
  it('two at the same moment: one is saved, the other is told to come back', async () => {
    on()
    const r = await Promise.all([sell(), sell()])
    expect(r.map(x => x.status).sort()).toEqual([200, 409])
    expect(h.db.tables.pos_sales.length).toBe(1)
    expect(adjustOutletStock).toHaveBeenCalledTimes(1)
  })
  it('cannot be written: nothing is there, nothing is voided, and the retry makes the sale', async () => {
    on()
    const real = h.db.rpc.write_sale_together
    h.db.rpc.write_sale_together = () => { throw new Error('boom') }
    expect(await sell()).toMatchObject({ sale: null, error: 'boom', status: 500 })
    expect(h.db.tables.pos_sales).toEqual([])
    expect(adjustOutletStock).not.toHaveBeenCalled()
    h.db.rpc.write_sale_together = real
    expect((await sell()).sale?.status).toBe('completed')
  })
})

describe('the number on each payment', () => {
  it('is the order rung up', async () => {
    await sell({ paymentMethod: 'split', splitPayments: [{ method: 'cash', amount: 1 }, { method: 'card', amount: 3 }, { method: 'cash', amount: 1 }] })
    expect(h.db.tables.pos_sale_payments.map(p => [p.line_no, p.method, p.amount])).toEqual([[1, 'cash', 1], [2, 'card', 3], [3, 'cash', 1]])
  })
  it('a bill rung up and paid with no signal, sent twice, is paid once', async () => {
    await sell({ openBill: { id: BILL } }); await sell({ openBill: { id: BILL } })
    expect(h.db.tables.pos_sale_payments).toHaveLength(1)
  })
  it('two repairs of the same sale: the database keeps one, and neither is refused', async () => {
    const at = new Date(Date.now() - 5 * 60_000).toISOString()
    h.db.tables.pos_sales.push({ id: 's0', business_id: 'b1', idempotency_key: 'k1', status: 'completed', total_amount: 5, created_at: at })
    h.db.tables.pos_sale_items.push({ id: 'i', sale_id: 's0' })
    const r = await Promise.all([sell(), sell()])
    expect(r.map(x => x.error)).toEqual([null, null])
    expect(h.db.tables.pos_sale_payments).toHaveLength(1)
  })
})
