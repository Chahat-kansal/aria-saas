// @vitest-environment jsdom
/**
 * M63 — every sale is counted once, whatever the connection does. The till's real queues, the real routes, createSale, the real stock
 * step, and a database that remembers. Sold with no signal, the line dropped while it was being sent, sent twice, the tab closed.
 * Run both ways a sale can be saved (M57). MUTATION CHECKS: docs/aria/RUN-MS-SOLID.md.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { memoryDb, type MemoryDb } from '@/lib/aria/test-fakes/memory-db'

const h = vi.hoisted(() => ({ db: null as unknown as MemoryDb, later: [] as Promise<unknown>[] }))
const client = { from: (t: string) => h.db.client.from(t), rpc: (f: string, a: Record<string, unknown>) => h.db.client.rpc(f, a), auth: { getUser: async () => ({ data: { user: { id: 'u1' } }, error: null }) } }
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => h.db.client.from(t), rpc: (f: string, a: Record<string, unknown>) => h.db.client.rpc(f, a) } }))
vi.mock('@/lib/supabase-server', () => ({ createServerSupabaseClient: () => client }))
vi.mock('@vercel/functions', () => ({ waitUntil: (p: Promise<unknown>) => { h.later.push(p) } }))
vi.mock('@/lib/aria/brain', () => ({ logActivity: async () => {}, ariaObserve: async () => {} }))
vi.mock('@/lib/aria/snapshot/business-snapshot', () => ({ refreshBusinessSnapshotAfterSale: async () => {} }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, f: unknown) => f, withBusinessContext: (_n: string, f: unknown) => f, setSentryContext: () => {} }))
vi.mock('@/lib/pos/kds-fire', () => ({ fireKdsTickets: async () => ({ fired_count: 0, errors: [] }) }))
import { POST as sale } from '@/app/api/pos/sale/route'
import { POST as sync } from '@/app/api/pos/sync-offline/route'
import { createUnsavedSales, toShow, UNSAVED_PREFIX, type AfterSaleContext } from './unsaved-sales'
import { settledQueue, queueSaleV2, readQueue, syncableSales, writeQueue } from '@/lib/pos-offline'

const B = '11111111-1111-4111-8111-111111111111', P = '22222222-2222-4222-8222-222222222222', REG = '33333333-3333-4333-8333-333333333333'
type Row = Record<string, unknown>
const T = (t: string) => h.db.tables[t] as Row[]
const req = (body: string) => new Request('https://x.test/', { method: 'POST', body, headers: { 'Content-Type': 'application/json' } })

/** What the connection does with the next requests, in turn; `ok` when the list is empty. */
let net: Array<'down' | 'answer_lost' | 'twice' | 'ok'>, arrived: number
const through = async (route: (r: Request) => Promise<Response>, body: string): Promise<Response> => {
  const how = net.shift() ?? 'ok'
  if (how === 'down') throw new TypeError('Failed to fetch')
  arrived++
  const r = how === 'twice' ? (await Promise.all([route(req(body)), route(req(body)), arrived++]))[0] as Response : await route(req(body))
  if (how === 'answer_lost') throw new TypeError('network changed')
  return r
}
const till = () => { const u = createUnsavedSales({ send: b => through(sale as never, b), afterSave: async () => {}, currentBusiness: () => B }); u.start(); return u }
const after = (total: number): AfterSaleContext => ({ business_id: B, receipt_id: 'TEMP', total, item_count: 1, payment_method: 'cash', customer: null, served_by: null, outlet_id: null, table_label: null, redemption: null })
const ring = (u: ReturnType<typeof till>, n: number, qty: number, over: Row = {}) => {
  const ref = `sale-${B}-offline-r${n}`, total = qty * 5
  u.add(ref, JSON.stringify({ items: [{ product_id: P, product_name: 'Flat White', quantity: qty, unit_price: 5, line_total: total, tax_rate: 10 }], payment_method: 'cash', subtotal: total, tax_amount: +(total / 11).toFixed(2), total_amount: total, session_id: REG, idempotency_key: ref, ...over }), after(total))
}
const settle = async () => { for (let calm = 0, n = 0; calm < 5 && n < 500; n++) { const was = JSON.stringify(h.db.tables) + arrived; await new Promise(r => setTimeout(r, 1)); calm = JSON.stringify(h.db.tables) + arrived === was ? calm + 1 : 0 } await Promise.allSettled(h.later) }
const kept = () => Object.keys(localStorage).filter(k => k.startsWith(UNSAVED_PREFIX)).length

/** Money, lines, payments, stock, the drawer: each sale in each of them exactly once. */
const counted = (sales: number, cups: number) => {
  const real = T('pos_sales').filter(s => s.status === 'completed')
  let money = 0; for (const s of real) money += Number(s.total_amount)
  let paid = 0; for (const p of T('pos_sale_payments')) if (real.some(s => s.id === p.sale_id)) paid += Number(p.amount_cents)
  let lines = 0; for (const i of T('pos_sale_items')) if (real.some(s => s.id === i.sale_id)) lines += Number(i.quantity)
  expect({ sales: real.length, money, paid, lines, shelf: T('pos_outlet_inventory')[0].items_on_hand, cache: T('pos_products')[0].stock_quantity, drawer: T('pos_cash_sessions')[0].cash, tx: T('pos_cash_sessions')[0].tx })
    .toEqual({ sales, money: cups * 5, paid: cups * 500, lines: cups, shelf: 100 - cups, cache: 100 - cups, drawer: cups * 5, tx: sales })
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-28T02:00:00Z') })
  localStorage.clear(); net = []; arrived = 0; h.later = []
  h.db = memoryDb({
    businesses: [{ id: B, user_id: 'u1', is_active: true }], user_active_business: [{ user_id: 'u1', business_id: B }],
    pos_products: [{ id: P, business_id: B, name: 'Flat White', is_active: true, track_stock: true, track_inventory: true, stock_quantity: 100 }],
    pos_outlets: [{ id: 'o1', business_id: B, is_default: true, is_active: true }], pos_outlet_inventory: [{ id: 'inv1', business_id: B, product_id: P, outlet_id: 'o1', items_on_hand: 100 }],
    pos_cash_sessions: [{ id: REG, business_id: B, status: 'open', opened_at: '2026-12-28T00:00:00Z', cash: 0, tx: 0 }], pos_sales: [], pos_sale_items: [], pos_sale_payments: [],
  }, { pos_sales: [['business_id', 'idempotency_key']], pos_sale_payments: [['sale_id', 'line_no']] })
  h.db.rpc.decrement_numeric = (a, t) => { const r = t[String(a.p_table)].find(x => x.id === a.p_id)!; r[String(a.p_column)] = Math.max(0, Number(r[String(a.p_column)]) - Number(a.p_amount)); return r[String(a.p_column)] }
  h.db.rpc.decrement_stock_quantity = (a, t) => { const r = t.pos_products.find(x => x.id === a.p_product_id)!; return (r.stock_quantity = Number(r.stock_quantity) - Number(a.p_amount)) }
  h.db.rpc.increment_session_totals = (a, t) => { const r = t.pos_cash_sessions.find(x => x.id === a.p_session_id)!; r.cash = Number(r.cash) + Number(a.p_cash_delta); r.tx = Number(r.tx) + Number(a.p_transaction_delta); return null }
  let n = 0
  h.db.rpc.write_sale_together = ({ p_sale, p_items, p_payments }, t) => {
    const s = p_sale as Row, was = t.pos_sales.find(x => x.idempotency_key === s.idempotency_key && s.idempotency_key != null)
    if (was) return { sale: was, already: true }
    const made = { id: `one-${++n}`, ...s }, own = { sale_id: made.id, business_id: s.business_id }
    t.pos_sales.push(made); t.pos_sale_items.push(...(p_items as Row[]).map(r => ({ ...r, ...own }))); t.pos_sale_payments.push(...(p_payments as Row[]).map(r => ({ ...r, ...own })))
    return { sale: made, already: false }
  }
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => { vi.unstubAllEnvs(); vi.useRealTimers(); vi.restoreAllMocks() })

describe.each([['three writes', ''], ['one step', 'on']])('the till, sale saved in %s', (_n, atomic) => {
  beforeEach(() => vi.stubEnv('ARIA_SALE_ATOMIC', atomic))

  it('no signal, a dropped line, sent twice, the tab closed: each sale once, and the device is empty', async () => {
    let u = till()
    net = ['down', 'down', 'down']; ring(u, 1, 1); ring(u, 2, 2); ring(u, 3, 3); await settle()
    expect(T('pos_sales')).toHaveLength(0); expect(toShow(u.all())).toHaveLength(3)
    // Back, and lost again: the first arrives and its answer does not, the second arrives twice at once, the third never leaves.
    net = ['answer_lost', 'twice', 'down']; window.dispatchEvent(new Event('online')); await settle()
    expect(kept()).toBeGreaterThanOrEqual(2)
    u.stop() // the tab is closed
    vi.setSystemTime(new Date('2026-12-28T02:05:00Z'))
    u = till(); await settle(); u.retryNow(true); await settle()
    expect(kept()).toBe(0); expect(arrived).toBeGreaterThan(3)
    counted(3, 6)
    u.stop()
  })
  it('the tab closed while it was on its way: the sale that did arrive is not made again', async () => {
    let u = till(), release: () => void = () => {}
    const stuck = createUnsavedSales({ send: async b => { const r = await through(sale as never, b); await new Promise<void>(go => { release = go }); return r }, afterSave: async () => {}, currentBusiness: () => B })
    u.stop(); stuck.start(); ring(stuck, 1, 4); await settle(); stuck.stop()
    expect(kept()).toBe(1); counted(1, 4)
    vi.setSystemTime(new Date('2026-12-28T02:01:00Z'))
    u = till(); await settle()
    expect(kept()).toBe(0); counted(1, 4)
    release(); await settle(); counted(1, 4); u.stop()
  })
  it('two tabs with the same unsent sale', async () => {
    const a = till(); net = ['down']; ring(a, 1, 2); await settle()
    const b = till(); vi.setSystemTime(new Date('2026-12-28T02:01:00Z'))
    a.retryNow(true); b.retryNow(true); await settle(); a.retryNow(true); b.retryNow(true); await settle()
    expect(kept()).toBe(0); counted(1, 2); a.stop(); b.stop()
  })
  it('the phone till: the same, and a sale rung up while the others were being sent is still there', async () => {
    const body = (qty: number) => ({ items: [{ product_id: P, product_name: 'Flat White', quantity: qty, unit_price: 5, line_total: qty * 5 }], payment_method: 'cash', subtotal: qty * 5, tax_amount: +(qty * 5 / 11).toFixed(2), total_amount: qty * 5, session_id: REG })
    const send = async () => {
      const queue = readQueue(), r = await through(sync as never, JSON.stringify({ sales: syncableSales(queue), business_id: B })).catch(() => null)
      if (!r) return
      const d = await r.json() as { synced: string[]; failed: Array<{ ref: string; reason: string }> }
      writeQueue(settledQueue(queue, d.synced, d.failed))
    }
    queueSaleV2('m1', body(1)); queueSaleV2('m2', body(2))
    net = ['down']; await send(); expect(readQueue()).toHaveLength(2)
    net = ['answer_lost']; await send(); expect(readQueue()).toHaveLength(2)
    const on = send(); queueSaleV2('m3', body(3)); await on
    expect(readQueue().map(q => q.ref)).toEqual(['m3'])
    await send(); await settle()
    expect(readQueue()).toEqual([]); counted(3, 6)
  })
})
