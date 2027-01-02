/**
 * P2 (and M19E) — a sale takes stock off correctly on EVERY route: till, phone till, online, kiosk, order accepted or picked up by hand,
 * offline replay, refund (both kinds) and void. The real routes, the real stock step, a database that remembers and keeps the live
 * unique index on stock_movements (sale_id, item_id). MUTATION CHECKS: docs/aria/RUN-MS-STOCKBOOK.md.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { memoryDb, type MemoryDb } from '@/lib/aria/test-fakes/memory-db'

const h = vi.hoisted(() => ({ db: null as unknown as MemoryDb, later: [] as Promise<unknown>[] }))
const client = { from: (t: string) => h.db.client.from(t), rpc: (f: string, a: Record<string, unknown>) => h.db.client.rpc(f, a), auth: { getUser: async () => ({ data: { user: { id: 'u1' } }, error: null }) } }
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => h.db.client.from(t), rpc: (f: string, a: Record<string, unknown>) => h.db.client.rpc(f, a) } }))
vi.mock('@/lib/supabase-server', () => ({ createServerSupabaseClient: () => client }))
vi.mock('@supabase/supabase-js', () => ({ createClient: () => client }))
vi.mock('@vercel/functions', () => ({ waitUntil: (p: Promise<unknown>) => { h.later.push(p) } }))
vi.mock('@/lib/aria/brain', () => ({ logActivity: async () => {}, ariaObserve: async () => {} }))
vi.mock('@/lib/aria/snapshot/business-snapshot', () => ({ refreshBusinessSnapshotAfterSale: async () => {} }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, f: unknown) => f, setSentryContext: () => {}, withBusinessContext: (_n: string, f: (r: Request, p: unknown, c: unknown) => unknown) => (r: Request, p: unknown) => f(r, p, { supabase: client, businessId: B, userId: 'u1' }) }))
vi.mock('@/lib/pos/kds-fire', () => ({ fireKdsTickets: async () => ({ fired_count: 0, errors: [] }) }))
vi.mock('@/lib/online-orders/fireKdsForOrder', () => ({ fireKdsForOrder: async () => {} }))
vi.mock('@/lib/notify-ready', () => ({ notifyReady: async () => {} }))
vi.mock('@/lib/pos/manager-token', () => ({ verifyManagerToken: () => 'm1' }))
vi.mock('@/lib/pos/check-permission', () => ({ writeAuditLog: async () => {}, tillStaffId: async () => null }))
vi.mock('@/lib/loyalty/reverseEarnOnSale', () => ({ reverseEarnOnSale: async () => ({}) }))
vi.mock('@/lib/loyalty/earnOnSale', () => ({ earnOnSale: async () => ({}) }))
vi.mock('@/lib/cx/get-cx-session', () => ({ getCxSession: async () => ({ identity_id: 'cx1', phone: null, email: 'guest@example.test' }) }))
vi.mock('@/lib/clicksend', () => ({ normalisePhone: (p: string) => p, sendSMS: async () => { throw new Error('a test must never send') } }))
import { POST as till } from '@/app/api/pos/sale/route'
import { POST as longTill } from '@/app/api/pos/sales/route'
import { POST as sync } from '@/app/api/pos/sync-offline/route'
import { POST as place } from '@/app/api/public/place-order/[business_id]/route'
import { PATCH as order } from '@/app/api/pos/online-orders/[id]/route'
import { POST as refund } from '@/app/api/pos/sales/[id]/refund/route'
import { processReturn } from '@/lib/pos/return-engine'
import { voidSale } from '@/lib/pos/void-sale'

const B = '11111111-1111-4111-8111-111111111111', GIN = '22222222-2222-4222-8222-222222222222', TEA = '55555555-5555-4555-8555-555555555555', REG = '33333333-3333-4333-8333-333333333333'
type Row = Record<string, unknown>
const T = (t: string) => (h.db.tables[t] ?? []) as Row[]
const post = (body: unknown) => new Request('https://x.test/', { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } })
const line = (id: string, qty: number, over: Row = {}) => ({ product_id: id, product_name: id === GIN ? 'Gin' : 'Tea', quantity: qty, unit_price: 5, line_total: qty * 5, tax_rate: 10, ...over })
/** The bill: gin on TWO lines (one gift wrapped), 3 in all, and a tea, which has no stock figure. */
const bill = [line(GIN, 2), line(GIN, 1, { item_notes: 'gift wrap' }), line(TEA, 1)]
const money = { payment_method: 'cash', subtotal: 20, tax_amount: 1.82, total_amount: 20, session_id: REG }

const shelf = (id = GIN, outlet = 'o1') => T('pos_outlet_inventory').find(r => r.product_id === id && r.outlet_id === outlet)?.items_on_hand
const moves = (type?: string) => T('stock_movements').filter(m => !type || m.movement_type === type).map(m => ({ item: m.item_id, by: m.quantity_added, left: m.new_stock, outlet: m.outlet_id }))
const settle = async () => { for (let i = 0; i < 20; i++) { await new Promise(r => setTimeout(r, 1)); await Promise.allSettled(h.later) } }
/** Three went (or came): the shelf, the figure the till reads, one movement, and nothing at all for the tea. */
const expectThreeGone = (outlet = 'o1') => {
  expect({ shelf: shelf(GIN, outlet), tillReads: T('pos_products')[0].stock_quantity, tea: shelf(TEA), teaTill: T('pos_products')[1].stock_quantity }).toEqual({ shelf: 7, tillReads: 7, tea: undefined, teaTill: 0 })
  expect(moves('sale')).toEqual([{ item: GIN, by: -3, left: 7, outlet }])
}

beforeEach(() => {
  h.later = []
  h.db = memoryDb({
    businesses: [{ id: B, user_id: 'u1', is_active: true, slug: 'shop', timezone: 'Australia/Melbourne' }], user_active_business: [{ user_id: 'u1', business_id: B }],
    pos_products: [
      { id: GIN, business_id: B, name: 'Gin', price: 5, is_active: true, track_stock: true, track_inventory: true, stock_quantity: 10 },
      { id: TEA, business_id: B, name: 'Tea', price: 5, is_active: true, track_stock: false, track_inventory: false, stock_quantity: 0 },
    ],
    pos_outlets: [{ id: 'o1', business_id: B, is_default: true, is_active: true }], pos_outlet_inventory: [{ id: 'inv1', business_id: B, product_id: GIN, outlet_id: 'o1', items_on_hand: 10 }, { id: 'inv2', business_id: B, product_id: GIN, outlet_id: 'o2', items_on_hand: 10 }],
    pos_cash_sessions: [{ id: REG, business_id: B, status: 'open', opened_at: '2026-12-28T00:00:00Z' }], pos_sales: [], pos_sale_items: [], pos_sale_payments: [], stock_movements: [], pos_online_orders: [],
    pos_online_settings: [{ business_id: B, enabled: true, accept_orders: true, pickup_enabled: true }], pos_customers: [{ id: 'c1', business_id: B, name: 'Guest', loyalty_identity_id: 'cx1' }],
  }, { pos_sales: [['business_id', 'idempotency_key']], pos_sale_payments: [['sale_id', 'line_no']], stock_movements: [['sale_id', 'item_id', 'movement_type']] })
  const add = (a: Row, t: Record<string, Row[]>, by: number) => { const r = t[String(a.p_table)].find(x => x.id === a.p_id)!, c = String(a.p_column); return (r[c] = Math.max(0, Number(r[c]) + by)) }
  h.db.rpc.decrement_numeric = (a, t) => add(a, t, -Number(a.p_amount))
  h.db.rpc.increment_numeric = (a, t) => add(a, t, Number(a.p_amount))
  h.db.rpc.decrement_stock_quantity = (a, t) => { const r = t.pos_products.find(x => x.id === a.p_product_id)!; return (r.stock_quantity = Math.max(0, Number(r.stock_quantity) - Number(a.p_amount))) }
  h.db.rpc.claim_return_qty = (a, t) => { const i = t.pos_sale_items.find(x => x.id === a.p_item_id)!, n = Number(i.returned_quantity ?? 0) + Number(a.p_qty); if (n > Number(i.quantity)) return null; i.returned_quantity = n; return n }
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => { vi.restoreAllMocks() })

describe('a sale takes stock off once, on every route', () => {
  it('the till; and sent twice it is still one sale', async () => {
    const body = { ...money, items: bill, idempotency_key: 'k1' }
    expect((await till(post(body) as never)).status).toBe(200); expectThreeGone()
    await till(post(body) as never); expectThreeGone()
  })
  it('the longer till route (gift cards and split payments)', async () => {
    expect((await longTill(post({ ...money, items: bill }) as never)).ok).toBe(true); expectThreeGone()
  })
  it('sold with no signal, sent later, and sent again', async () => {
    const body = { sales: [{ id: 'off1', offline_id: 'off1', idempotency_key: 'off1', created_at: '2026-12-28T01:00:00Z', queued_at: '2026-12-28T01:00:00Z', ...money, items: bill }] }
    await sync(post(body) as never); await sync(post(body) as never)
    expect(T('pos_sales')).toHaveLength(1); expectThreeGone()
  })
  it.each(['online', 'kiosk'])('an order from %s, and picking it up does not take it a second time', async source => {
    const r = await place(post({ items: bill.map(i => ({ product_id: i.product_id, product_name: i.product_name, quantity: i.quantity })), source, payment_method: 'pay_on_pickup', fulfillment_type: 'pickup' }), { params: { business_id: B } })
    expect({ status: r.status, body: r.ok ? 'ok' : await r.text() }).toEqual({ status: 200, body: 'ok' }); await settle(); expectThreeGone()
    await order(post({ status: 'completed' }), { params: { id: String(T('pos_online_orders')[0].id) } } as never); await settle()
    expectThreeGone()
  })
  const old = (over: Row = {}) => { T('pos_online_orders').push({ id: 'ord1', business_id: B, order_number: 'W-1', total: 20, status: 'new', outlet_id: 'o2', items: [line(GIN, 2), line(GIN, 1), line(TEA, 1)], ...over }) }
  it('an order accepted by hand: out of the shop it is for, the till reads the new figure, and a void puts it back there', async () => {
    old(); await order(post({ status: 'accepted', create_sale: true }), { params: { id: 'ord1' } } as never); await settle()
    expectThreeGone('o2'); expect(shelf()).toBe(10)
    const sale = T('pos_sales')[0]
    expect(await voidSale(client as never, { businessId: B, sale: sale as never, userId: 'u1', reason: 'x', writtenBy: 't' })).toMatchObject({ ok: true })
    expect({ there: shelf(GIN, 'o2'), here: shelf(), tillReads: T('pos_products')[0].stock_quantity }).toEqual({ there: 10, here: 10, tillReads: 10 })
  })
  it('an old order whose stock was never taken is settled at pick-up; one with only uncounted items takes nothing', async () => {
    T('pos_sales').push({ id: 's0', business_id: B, status: 'completed', total_amount: 20 }); old({ sale_id: 's0', status: 'ready' })
    await order(post({ status: 'completed' }), { params: { id: 'ord1' } } as never); await settle(); expectThreeGone('o2')
    T('stock_movements').length = 0
    T('pos_online_orders').push({ id: 'ord2', business_id: B, order_number: 'W-2', total: 5, status: 'ready', sale_id: 's1', outlet_id: 'o1', items: [line(TEA, 1)] })
    await order(post({ status: 'completed' }), { params: { id: 'ord2' } } as never); await settle()
    expect([moves(), shelf(TEA)]).toEqual([[], undefined])
  })
})

describe('what comes back goes back once', () => {
  const sell = async () => { await till(post({ ...money, items: bill, idempotency_key: 'k1' }) as never); return T('pos_sales')[0] }
  it('a void', async () => {
    const sale = await sell(), go = () => voidSale(client as never, { businessId: B, sale: { ...sale } as never, userId: 'u1', reason: 'x', writtenBy: 't' })
    await go(); await go()
    expect([shelf(), T('pos_products')[0].stock_quantity, shelf(TEA)]).toEqual([10, 10, undefined])
    expect(moves('void')).toEqual([{ item: GIN, by: 3, left: 10, outlet: 'o1' }])
  })
  it('a return of one line at the till, and the tea is not given a stock figure', async () => {
    const sale = await sell(), items = T('pos_sale_items')
    const r = await processReturn(client as never, { business_id: B, original_sale_id: sale.id, performed_by_user_id: 'u1', refund_method: 'cash', idempotency_key: 'r1', lines: [items[0], items[1], items[2]].map(i => ({ original_item_id: i.id, product_id: i.product_id, product_name: i.product_name, quantity: i.quantity, unit_price: 5, condition: 'new', restock: true })) } as never)
    expect(r).toMatchObject({ ok: true })
    expect([shelf(), T('pos_products')[0].stock_quantity, shelf(TEA), moves('return')]).toEqual([10, 10, undefined, [{ item: GIN, by: 3, left: 10, outlet: 'o1' }]])
  })
  it('a refund by hand: the same', async () => {
    const sale = await sell()
    const r = await refund(post({ manager_token: 'x', items: bill }), { params: Promise.resolve({ id: String(sale.id) }) })
    expect(r.status).toBe(200)
    expect([shelf(), T('pos_products')[0].stock_quantity, shelf(TEA), moves('refund')]).toEqual([10, 10, undefined, [{ item: GIN, by: 3, left: 10, outlet: 'o1' }]])
  })
  it('a movement is written once however many lines and however many tries', async () => {
    await sell(); await sell(); expect(moves('sale')).toEqual([{ item: GIN, by: -3, left: 7, outlet: 'o1' }])
  })
})
