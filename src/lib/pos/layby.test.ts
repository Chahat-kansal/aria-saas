/** POS-2 — layby money: once, in the drawer the day it is taken, a sale only when the goods go. */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { memoryDb, type MemoryDb } from '@/lib/aria/test-fakes/memory-db'
const h = vi.hoisted(() => ({ db: null as unknown as MemoryDb }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => h.db.client.from(t), rpc: (f: string, a: Record<string, unknown>) => h.db.client.rpc(f, a) } }))
vi.mock('@vercel/functions', () => ({ waitUntil: () => {} }))
vi.mock('@/lib/aria/brain', () => ({ logActivity: async () => {}, ariaObserve: async () => {} }))
const moved = vi.hoisted(() => vi.fn(async () => 3))
vi.mock('@/lib/inventory/outlet-stock', () => ({ resolveOutletId: async () => 'o1', adjustOutletStock: moved }))
vi.mock('@/lib/inventory/record-sale-movement', () => ({ recordSaleMovements: async () => {} }))
import { cancelLayby, finishLayby, paymentsOf, payLayby, readLayby, takeDeposit } from './layby'
import { readTillMoney } from './till-money'

const u = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const L = u(1), ses = { id: u(9), opened_at: '2026-01-01T00:00:00Z', opening_float: 100 }
const pay = (n: number, amount_cents: number, method: 'cash' | 'card' = 'cash') => payLayby('b1', { layby_id: L, payment_id: u(n), method, amount_cents, user: 'u' })
const till = () => readTillMoney(h.db.client as never, 'b1', ses)
beforeEach(() => {
  moved.mockClear()
  h.db = memoryDb({ pos_audit_log: [], pos_cash_movements: [], pos_sales: [], pos_sale_payments: [], gift_card_transactions: [], pos_products: [{ id: 'p1', business_id: 'b1', name: 'Coat', is_active: false, track_stock: true, track_inventory: true, stock_quantity: 0 }],
    pos_laybys: [{ id: L, business_id: 'b1', customer_id: 'c1', deposit_cents: 2000, paid_cents: 2000, total_cents: 9000, status: 'active', notes: null, due_date: null, created_at: '2026-12-01T00:00:00Z', items: [{ product_id: 'p1', product_name: 'Coat', qty: 1, unit_price: 100 }] }] }, { pos_sales: [['business_id', 'idempotency_key']] })
})
describe('taking money', () => {
  it('the deposit and a payment are in the history and the drawer, and are not sales', async () => {
    await takeDeposit('b1', await readLayby('b1', L), 'cash', 'u'); expect((await pay(20, 3000)).paid_cents).toBe(5000)
    expect((await paymentsOf('b1', L)).map(p => [p.kind, p.method, p.amount_cents])).toEqual([['deposit', 'cash', 2000], ['payment', 'cash', 3000]])
    expect(await till()).toMatchObject({ expectedCash: 150, takings: 0, laybyByCard: 0 })
  })
  it('a card payment is not in the drawer, and the close page can say where it went', async () => { await pay(20, 3000, 'card'); expect(await till()).toMatchObject({ expectedCash: 100, laybyByCard: 30 }) })
  it('the same press twice is one payment', async () => {
    await pay(20, 3000); await pay(20, 3000)
    expect([(await readLayby('b1', L)).paid_cents, h.db.tables.pos_cash_movements.length]).toEqual([5000, 1])
  })
  it('a press that died half-way is finished by the next one', async () => {
    h.db.failNext['pos_laybys.update'] = 'down'; await expect(pay(20, 3000)).rejects.toThrow('down')
    expect((await pay(20, 3000)).paid_cents).toBe(5000); expect(h.db.tables.pos_cash_movements).toHaveLength(1)
  })
  it('two tills at once: both count', async () => { await Promise.all([pay(20, 1000), pay(21, 1500)]); expect((await readLayby('b1', L)).paid_cents).toBe(4500) })
  it('a slow request cannot put an older figure back', async () => {
    const real = h.db.client.from
    h.db.client.from = t => { const q = real(t) as Record<string, (p: unknown) => unknown>, was = q.update; if (t === 'pos_laybys') q.update = p => { h.db.tables.pos_laybys[0].paid_cents = 8000; return was(p) }; return q } // another till's payment lands first
    expect((await pay(20, 3000)).paid_cents).toBe(8000)
  })
  it('two tills at once for more than is left: one is told to give it back, and the drawer agrees', async () => {
    const r = await Promise.allSettled([pay(20, 5000), pay(21, 5000)])
    expect(r.filter(x => x.status === 'rejected').length).toBeGreaterThan(0)
    expect((await readLayby('b1', L)).paid_cents! <= 9000).toBe(true)
    expect((await till()).expectedCash).toBe(100 + ((await readLayby('b1', L)).paid_cents! - 2000) / 100)
  })
  it('refuses more than is left, and a finished layby', async () => { await expect(pay(20, 7001)).rejects.toThrow('A$70.00 is left'); h.db.tables.pos_laybys[0].status = 'cancelled'; await expect(pay(20, 100)).rejects.toThrow('already finished') })
})
describe('handing over', () => {
  it('needs all of it paid', async () => { await expect(finishLayby(h.db.client as never, 'b1', L, 'u')).rejects.toThrow('not fully paid') })
  it('is one ordinary sale for what was paid, takes the stock down, and pressing twice makes one', async () => {
    await pay(20, 7000); const a = await finishLayby(h.db.client as never, 'b1', L, 'u'), b = await finishLayby(h.db.client as never, 'b1', L, 'u')
    expect(b.sale_id).toBe(a.sale_id); expect(h.db.tables.pos_sales).toHaveLength(1)
    expect(h.db.tables.pos_sales[0]).toMatchObject({ status: 'completed', total_amount: 90, discount_amount: 10, tax_amount: 8.18, payment_method: 'other', payment_subtype: 'layby', customer_id: 'c1' })
    expect(h.db.tables.pos_sale_payments).toMatchObject([{ method: 'layby', amount: 90 }]); expect(moved).toHaveBeenCalledTimes(1)
    // The money came in earlier: the sale adds nothing to the drawer.
    h.db.tables.pos_sales[0].created_at = '2026-12-23T00:00:00Z'; expect(await till()).toMatchObject({ expectedCash: 170, takings: 90 })
  })
})
describe('cancelling', () => {
  it('says what went back, takes it from the drawer once, and the rest is not a sale', async () => {
    await pay(20, 3000); const o = { layby_id: L, give_back_cents: 4500, method: 'cash' as const, user: 'u' }
    expect(await cancelLayby('b1', o)).toMatchObject({ kept_cents: 500, layby: { status: 'cancelled' } }); await cancelLayby('b1', o)
    expect((await till()).expectedCash).toBe(85); expect(h.db.tables.pos_sales).toEqual([])
    expect((await paymentsOf('b1', L)).at(-1)).toMatchObject({ kind: 'given_back', amount_cents: 4500 })
  })
  it('never more than was paid', async () => { await expect(cancelLayby('b1', { layby_id: L, give_back_cents: 2001, method: 'cash', user: 'u' })).rejects.toThrow('A$20.00 can be given back') })
})
