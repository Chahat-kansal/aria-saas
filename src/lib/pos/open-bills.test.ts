/** POS-2 — open tables and tabs on a database that remembers. MUTATION CHECKS: docs/aria/RUN-POS-2.md. */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { memoryDb, type MemoryDb } from '@/lib/aria/test-fakes/memory-db'
const h = vi.hoisted(() => ({ db: null as unknown as MemoryDb, bg: [] as Array<Promise<unknown>> }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => h.db.client.from(t), rpc: (f: string, a: Record<string, unknown>) => h.db.client.rpc(f, a) } }))
vi.mock('@vercel/functions', () => ({ waitUntil: (p: Promise<unknown>) => { h.bg.push(p) } }))
vi.mock('@/lib/aria/brain', () => ({ logActivity: async () => {}, ariaObserve: async () => {} }))
vi.mock('@/lib/aria/snapshot/business-snapshot', () => ({ refreshBusinessSnapshotAfterSale: async () => {} }))
vi.mock('@/lib/inventory/outlet-stock', () => ({ resolveOutletId: async () => 'o1', adjustOutletStock: async () => 3 }))
vi.mock('@/lib/inventory/record-sale-movement', async o => ({ ...(await o<object>()), recordSaleMovements: async () => {} }))
import { createSale } from './create-sale'
import { addToBill, closeUnpaid, fireHeld, joinBills, listBills, moveBill, partBill, payPart, setQuantity, setTables, type NewLine } from './open-bills'
import { readTillMoney } from './till-money'
import { addUp } from './sale-lines'
import { voidSale } from './void-sale'

const u = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const [BILL, BILL2, T4, T5, COFFEE, STEAK] = [u(1), u(2), u(4), u(5), u(10), u(11)]
let send = 500
const L = (n: number, over: Partial<NewLine> = {}): NewLine => ({ id: u(n), product_id: COFFEE, product_name: 'Flat White', quantity: 1, unit_price: 5, ...over })
const add = (lines: NewLine[], over: Record<string, unknown> = {}) => addToBill('b1', { bill_id: BILL, send_id: u(++send), table_id: T4, lines, ...over })
const t = () => h.db.tables
const items = (sale: string) => t().pos_sale_items.filter(i => i.sale_id === sale)
const pay = async (lines: Array<{ id?: string; qty: number; price?: number; product?: string }>, over: Record<string, unknown> = {}) => {
  const total = addUp(lines, l => l.qty * (l.price ?? 5))
  const r = await createSale(h.db.client as never, {
    businessId: 'b1', userId: 'u1', paymentMethod: 'card', subtotal: total, taxAmount: total / 11, totalAmount: total, idempotencyKey: 'k1', openBill: { id: BILL }, tableId: T4,
    items: lines.map(l => ({ line_id: l.id, product_id: l.product ?? COFFEE, product_name: 'Flat White', quantity: l.qty, unit_price: l.price ?? 5, line_total: l.qty * (l.price ?? 5) })), ...over,
  } as never)
  await Promise.all(h.bg); return r
}
beforeEach(() => {
  h.bg.length = 0
  h.db = memoryDb({
    businesses: [{ id: 'b1', industry: 'restaurant' }], pos_sale_items: [], pos_sale_payments: [], pos_kds_orders: [], pos_kds_tickets: [], pos_sales: [], pos_audit_log: [],
    pos_tables: [{ id: T4, business_id: 'b1', name: '4', status: 'available', current_sale_id: null }, { id: T5, business_id: 'b1', name: '5', status: 'available', current_sale_id: null }],
    pos_products: [{ id: COFFEE, business_id: 'b1', name: 'Flat White', is_active: true, track_stock: false, track_inventory: false, kds_station: 'bar' }, { id: STEAK, business_id: 'b1', name: 'Steak', is_active: true, track_stock: true, track_inventory: true, stock_quantity: 1, kds_station: 'grill' }],
  }, { pos_sales: [['business_id', 'idempotency_key']], pos_sale_payments: [['sale_id', 'line_no']] })
})

describe('sending', () => {
  it('opens the bill, seats the table, tells the kitchen, and is not revenue', async () => {
    await add([L(20), L(21, { product_id: STEAK, product_name: 'Steak', unit_price: 30, item_notes: 'no sauce', course: 2 })])
    expect(t().pos_sales).toMatchObject([{ id: BILL, status: 'draft', source: 'open_bill', total_amount: 35 }])
    expect(t().pos_tables[0]).toMatchObject({ status: 'occupied', current_sale_id: BILL })
    expect(t().pos_kds_tickets).toMatchObject([{ station: 'bar', table_label: 'Table 4' }, { station: 'grill', notes: 'no sauce', course: 2 }])
    expect(t().pos_kds_orders).toHaveLength(1)
    // Readers that add up lines by business do not see an unpaid one.
    expect(t().pos_sale_items.filter(i => i.business_id === 'b1')).toEqual([])
  })
  it('later items go to the kitchen alone', async () => {
    await add([L(20)]); await add([L(21)])
    expect(t().pos_kds_tickets).toHaveLength(2)
    expect((t().pos_kds_orders as Array<{ items: Array<{ line_id: string }> }>).map(o => o.items.map(i => i.line_id))).toEqual([[u(20)], [u(21)]])
  })
  it('the same request twice adds and sends once', async () => {
    const o = { bill_id: BILL, send_id: u(900), table_id: T4, lines: [L(20)] }
    await addToBill('b1', o); await addToBill('b1', o)
    expect([items(BILL).length, t().pos_kds_tickets.length, t().pos_kds_orders.length]).toEqual([1, 1, 1])
  })
  it('a send that died before the docket is finished by the retry', async () => {
    h.db.failNext['pos_kds_orders.insert'] = 'down'
    const o = { bill_id: BILL, send_id: u(900), table_id: T4, lines: [L(20)] }
    await expect(addToBill('b1', o)).rejects.toThrow('down')
    await addToBill('b1', o)
    expect([items(BILL).length, t().pos_kds_tickets.length, t().pos_kds_orders.length]).toEqual([1, 1, 1])
  })
  it('two devices opening one table at once end on one bill with everything', async () => {
    await Promise.all([add([L(20)]), add([L(21)], { bill_id: BILL2 })])
    const open = await listBills('b1')
    expect(open).toHaveLength(1)
    expect(open[0].lines.map(l => l.id).sort()).toEqual([u(20), u(21)])
  })
  it('hold keeps it off the kitchen until it is fired, once', async () => {
    await add([L(20), L(21, { hold: true, course: 2 })])
    expect(t().pos_kds_tickets).toHaveLength(1)
    await Promise.all([fireHeld('b1', BILL, u(901), { course: 2 }), fireHeld('b1', BILL, u(902), { course: 2 })])
    expect(t().pos_kds_tickets).toHaveLength(2)
  })
  it('a "+ Item" line that is not in the catalogue still reaches the kitchen', async () => {
    await add([L(20, { product_id: 'custom-1', product_name: 'Soup of the day' })])
    expect(t().pos_kds_tickets).toMatchObject([{ station: 'kitchen' }])
  })
})

describe('changing', () => {
  it('taking a sent item off tells the kitchen, is logged, and needs someone who can void', async () => {
    await add([L(20, { quantity: 2 })])
    const o = { bill_id: BILL, line_id: u(20), from: 2, to: 0, user_id: 'u1', reason: 'wrong table' }
    await expect(setQuantity('b1', { ...o, may_void: false })).rejects.toThrow('can void')
    await setQuantity('b1', { ...o, may_void: true })
    expect(items(BILL)).toEqual([])
    expect(t().pos_kds_tickets).toMatchObject([{ status: 'voided' }, { status: 'fired', modifiers_summary: '[CANCEL 2 × Flat White]' }])
    expect(t().pos_audit_log.find(a => a.action === 'bill_item_removed')).toMatchObject({ amount: 10, reason_note: 'wrong table' })
  })
  it('two tills changing one line: the second is told, not obeyed', async () => {
    await add([L(20, { quantity: 3 })])
    await setQuantity('b1', { bill_id: BILL, line_id: u(20), from: 3, to: 2, user_id: 'u', may_void: true })
    await expect(setQuantity('b1', { bill_id: BILL, line_id: u(20), from: 3, to: 1, user_id: 'u', may_void: true })).rejects.toThrow('another till')
  })
  it('moves to a free table, and joins the bill of a busy one', async () => {
    await add([L(20)]); await moveBill('b1', BILL, { table_id: T5 })
    expect(t().pos_tables).toMatchObject([{ status: 'available', current_sale_id: null }, { status: 'occupied', current_sale_id: BILL }])
    expect(t().pos_kds_tickets[0].table_label).toBe('Table 5')
    await add([L(21)], { bill_id: BILL2 }); await moveBill('b1', BILL2, { table_id: T5 })
    expect(items(BILL).map(i => i.id)).toEqual([u(20), u(21)])
    // Joining is not voiding: voids are counted against the person who served.
    expect(t().pos_sales.find(s => s.id === BILL2)).toMatchObject({ status: 'draft', source: 'moved_bill', parent_sale_id: BILL, total_amount: 0 })
    // A device still holding the old bill sends more: it arrives on the joined one.
    await add([L(22)], { bill_id: BILL2 })
    expect(items(BILL)).toHaveLength(3)
  })
  it('parts some of a quantity without cooking it twice', async () => {
    await add([L(20, { quantity: 3 }), L(21)])
    const r = await partBill('b1', { bill_id: BILL, new_bill_id: BILL2, name: 'Sam', take: [{ line_id: u(20), from: 3, quantity: 1, new_line_id: u(30) }] })
    expect(items(BILL).map(i => i.quantity)).toEqual([2, 1]); expect(items(r.new_bill_id)).toMatchObject([{ quantity: 1, line_total: 5 }])
    expect(addUp(t().pos_kds_tickets, k => Number(k.quantity))).toBe(4)
  })
  it('the ordinary void does not touch an open bill: it would leave the table busy and the food cooking', async () => {
    await add([L(20)])
    expect(await voidSale(h.db.client as never, { businessId: 'b1', sale: t().pos_sales[0] as never, userId: 'u', reason: 'x', writtenBy: 't' })).toMatchObject({ ok: false, status: 409 })
    expect(t().pos_sales[0].status).toBe('draft')
  })
  it('an unpaid bill is closed with a reason, by someone who can', async () => {
    await add([L(20)])
    await expect(closeUnpaid('b1', { bill_id: BILL, user_id: 'u', may_void: true })).rejects.toThrow('Say why')
    await closeUnpaid('b1', { bill_id: BILL, user_id: 'u', may_void: true, reason: 'walked out' })
    expect(t().pos_sales[0]).toMatchObject({ status: 'voided', void_reason: 'Not paid: walked out', total_amount: 5 })
    expect(t().pos_tables[0].status).toBe('available')
  })
})

describe('paying', () => {
  it('the bill becomes the sale: one row, one kitchen, table free, lines counted from now on', async () => {
    await add([L(20, { quantity: 2 })])
    const r = await pay([{ id: u(20), qty: 2 }])
    expect(r.error).toBeNull(); expect(r.sale!.id).toBe(BILL)
    expect(t().pos_sales).toHaveLength(1)
    expect(t().pos_sales[0]).toMatchObject({ status: 'completed', source: null, total_amount: 10, sale_number: 'POS-0001' })
    expect(items(BILL)).toMatchObject([{ business_id: 'b1', quantity: 2 }])
    expect(t().pos_sale_payments).toMatchObject([{ method: 'card', amount: 10 }])
    expect([t().pos_kds_tickets.length, t().pos_kds_orders.length]).toEqual([1, 1])
    expect(t().pos_tables[0]).toMatchObject({ status: 'available', current_sale_id: null })
  })
  it('sent again: nothing twice', async () => {
    await add([L(20)]); await pay([{ id: u(20), qty: 1 }]); await pay([{ id: u(20), qty: 1 }])
    expect([t().pos_sales.length, t().pos_sale_payments.length, items(BILL).length]).toEqual([1, 1, 1])
  })
  it('paid on two tills: the second is refused and told why', async () => {
    await add([L(20)]); await pay([{ id: u(20), qty: 1 }])
    expect(await pay([{ id: u(20), qty: 1 }], { idempotencyKey: 'k2' })).toMatchObject({ status: 422, sale: null, error: expect.stringContaining('already paid') })
    expect(t().pos_sale_payments).toHaveLength(1)
  })
  it('what another till added while this one took the money stays open on the table', async () => {
    await add([L(20)]); await add([L(21, { unit_price: 7 })])
    await pay([{ id: u(20), qty: 1 }])
    const open = await listBills('b1')
    expect(open).toMatchObject([{ label: 'Table 4', total: 7, lines: [{ id: u(21) }] }])
    expect(t().pos_tables[0].current_sale_id).toBe(open[0].id)
    expect(items(BILL)).toHaveLength(1)
  })
  it('part of a quantity: the rest stays, cooked once', async () => {
    await add([L(20, { quantity: 3 })]); await pay([{ id: u(20), qty: 1 }])
    expect((await listBills('b1'))[0]).toMatchObject({ total: 10, lines: [{ quantity: 2 }] })
    expect(addUp(t().pos_kds_tickets, k => Number(k.quantity))).toBe(3)
  })
  it('a held item left on the bill is not sent because someone else paid', async () => {
    await add([L(20), L(21, { hold: true })]); await pay([{ id: u(20), qty: 1 }])
    expect(t().pos_kds_tickets).toHaveLength(1)
  })
  it('an item added at the till while paying is sold and sent', async () => {
    await add([L(20)]); await pay([{ id: u(20), qty: 1 }, { qty: 2 }])
    expect(items(BILL)).toHaveLength(2); expect(t().pos_kds_tickets).toHaveLength(2); expect(await listBills('b1')).toEqual([])
  })
  it('paid before the server heard of the bill: the late order adds nothing', async () => {
    await pay([{ id: u(20), qty: 1 }]); await add([L(20)])
    expect([t().pos_sales.length, items(BILL).length, t().pos_kds_tickets.length]).toEqual([1, 1, 1])
  })
  it('more items after it was paid go on a new bill, and say so', async () => {
    await add([L(20)]); await pay([{ id: u(20), qty: 1 }])
    const r = await add([L(21)])
    expect(r.on_new_bill).toBe(true); expect(await listBills('b1')).toMatchObject([{ id: r.bill_id, total: 5 }])
    expect(items(BILL)).toHaveLength(1)
  })
  it('a payment that cannot be written leaves the bill open as it was', async () => {
    await add([L(20)]); h.db.failNext['pos_sale_payments.insert'] = 'down'
    expect((await pay([{ id: u(20), qty: 1 }])).error).toBe('down')
    expect(t().pos_sales[0]).toMatchObject({ status: 'draft', source: 'open_bill', idempotency_key: null })
    expect(await listBills('b1')).toHaveLength(1)
    expect((await pay([{ id: u(20), qty: 1 }])).error).toBeNull()
  })
  it('a gift card that cannot pay leaves the bill open and no payment on it', async () => {
    t().pos_gift_cards = [{ id: 'g1', business_id: 'b1', code: 'AAAA-1', balance: 50, redeemed_amount: 0, is_active: true, expires_at: null }]
    await add([L(20)]); h.db.failNext['gift_card_transactions.insert'] = 'down'
    const gift = { paymentMethod: 'gift_card', giftCard: { code: 'AAAA-1', amount: 5 } }
    expect((await pay([{ id: u(20), qty: 1 }], gift)).error).toBeTruthy()
    expect([t().pos_sale_payments.length, (await listBills('b1')).length]).toEqual([0, 1])
    expect((await pay([{ id: u(20), qty: 1 }], gift)).error).toBeNull()
    expect(t().pos_gift_cards[0].balance).toBe(45); expect(t().pos_sale_payments).toMatchObject([{ method: 'gift_card', amount: 5 }])
  })
  it('stock that ran out after it was served does not stop the bill being paid', async () => {
    await add([L(20, { product_id: STEAK, product_name: 'Steak', quantity: 2 })])
    expect((await pay([{ id: u(20), qty: 2, product: STEAK }])).error).toBeNull()
  })
  it('an ordinary sale rung up on a table with a bill does not take the table from it', async () => {
    await add([L(20)]); await pay([{ qty: 1 }], { openBill: null, idempotencyKey: 'k9' })
    expect(t().pos_tables[0].current_sale_id).toBe(BILL)
  })
})

describe('part payments and the drawer', () => {
  const ses = { id: u(70), opened_at: '2026-01-01T00:00:00Z', opening_float: 100 }
  const part = (amount: number, n = 80) => payPart('b1', { bill_id: BILL, payment_id: u(n), method: 'cash', amount, session_id: ses.id })
  it('is in the drawer at once, is not revenue, and is counted once when the bill is finished', async () => {
    await add([L(20, { quantity: 4 })]); await part(8); await part(8)
    expect((await listBills('b1'))[0]).toMatchObject({ total: 20, paid: 8 })
    expect(await readTillMoney(h.db.client as never, 'b1', ses)).toMatchObject({ expectedCash: 108, takings: 0 })
    const r = await pay([{ id: u(20), qty: 4 }], { paymentMethod: 'split', splitCash: 20, splitCard: 0, splitPayments: [{ method: 'cash', amount: 8, prior: true }, { method: 'cash', amount: 12 }] })
    expect(r.error).toBeNull()
    expect(t().pos_sale_payments.map(p => p.amount)).toEqual([8, 12])
    expect(await readTillMoney(h.db.client as never, 'b1', ses)).toMatchObject({ expectedCash: 120, takings: 20 })
    // Finished on the next day's register: only today's cash is in today's drawer.
    const next = { id: u(71), opened_at: '2026-01-01T00:00:00Z', opening_float: 100 }
    t().pos_sales[0].session_id = next.id
    expect(await readTillMoney(h.db.client as never, 'b1', next)).toMatchObject({ expectedCash: 112 })
  })
  it('a payment taken on another till meanwhile is noticed', async () => {
    await add([L(20, { quantity: 4 })]); await part(8)
    expect(await pay([{ id: u(20), qty: 4 }])).toMatchObject({ status: 422, error: expect.stringContaining('A$8.00 has already been paid') })
  })
  it('refuses more than is left', async () => { await add([L(20)]); await expect(part(5)).rejects.toThrow('A$5.00 is left') })
  it('joining carries the payment over', async () => {
    await add([L(20, { quantity: 4 })]); await part(8); await add([L(21)], { bill_id: BILL2, table_id: T5 })
    await joinBills('b1', BILL, BILL2)
    expect(await listBills('b1')).toMatchObject([{ id: BILL2, total: 25, paid: 8 }])
  })
})

describe('a party over several tables', () => {
  const T6 = u(6), on = (id: string) => t().pos_tables.find(x => x.id === id)!.current_sale_id
  beforeEach(() => { t().pos_tables.push({ id: T6, business_id: 'b1', name: '6', status: 'available', current_sale_id: null }) })
  it('takes them all when the order is sent, and the docket names them all', async () => {
    await add([L(20)], { more_table_ids: [T5, T6] })
    expect([on(T4), on(T5), on(T6)]).toEqual([BILL, BILL, BILL])
    expect(t().pos_kds_tickets[0].table_label).toBe('Tables 4 + 5 + 6')
    expect(await listBills('b1')).toMatchObject([{ label: 'Tables 4 + 5 + 6', table_id: T4, table_ids: [T4, T5, T6] }])
  })
  it('an order from any of them goes on the same bill', async () => {
    await add([L(20)], { more_table_ids: [T5] }); await add([L(21)], { bill_id: BILL2, table_id: T5 })
    expect(await listBills('b1')).toHaveLength(1); expect(items(BILL)).toHaveLength(2)
  })
  it('all are free together when it is paid', async () => {
    await add([L(20)], { more_table_ids: [T5, T6] }); await pay([{ id: u(20), qty: 1 }])
    expect(t().pos_tables.map(x => [x.status, x.current_sale_id])).toEqual([['available', null], ['available', null], ['available', null]])
  })
  it('paying for some items leaves all of them on the rest', async () => {
    await add([L(20), L(21)], { more_table_ids: [T5] }); await pay([{ id: u(20), qty: 1 }])
    const [rest] = await listBills('b1')
    expect(rest).toMatchObject({ label: 'Tables 4 + 5', total: 5 }); expect([on(T4), on(T5)]).toEqual([rest.id, rest.id])
  })
  it('tables can be added, swapped and dropped later, and the kitchen sees it', async () => {
    await add([L(20)]); await setTables('b1', BILL, [T4, T5])
    expect(t().pos_kds_tickets[0].table_label).toBe('Tables 4 + 5')
    await setTables('b1', BILL, [T5, T6])
    expect([on(T4), on(T5), on(T6)]).toEqual([null, BILL, BILL]); expect(t().pos_sales[0].table_id).toBe(T5)
    await setTables('b1', BILL, [T5]); expect((await listBills('b1'))[0].label).toBe('Table 5')
    await expect(setTables('b1', BILL, [])).rejects.toThrow('at least one')
  })
  it('never takes a table that has its own bill', async () => {
    await add([L(20)]); await add([L(21)], { bill_id: BILL2, table_id: T5 })
    await expect(setTables('b1', BILL, [T4, T6, T5])).rejects.toThrow('Table 5 has a bill of its own')
    expect([on(T4), on(T5), on(T6)]).toEqual([BILL, BILL2, null])
    expect(await add([L(22)], { more_table_ids: [T5] })).toMatchObject({ tables_taken: ['Table 5'] }); expect(on(T5)).toBe(BILL2)
  })
  it('moving, joining and closing free every table left behind', async () => {
    await add([L(20)], { more_table_ids: [T5] }); await moveBill('b1', BILL, { table_id: T6 })
    expect([on(T4), on(T5), on(T6)]).toEqual([null, null, BILL])
    await setTables('b1', BILL, [T6, T5]); await add([L(21)], { bill_id: BILL2, table_id: T4 }); await joinBills('b1', BILL, BILL2)
    expect([on(T4), on(T5), on(T6)]).toEqual([BILL2, null, null])
    await setTables('b1', BILL2, [T4, T5]); await closeUnpaid('b1', { bill_id: BILL2, reason: 'left', user_id: 'u1', may_void: true })
    expect([on(T4), on(T5)]).toEqual([null, null])
  })
  it('a sale paid straight away seats them all', async () => {
    await pay([{ qty: 1 }], { openBill: null, moreTableIds: [T5] })
    expect(t().pos_tables.map(x => x.status)).toEqual(['occupied', 'occupied', 'available'])
  })
})
