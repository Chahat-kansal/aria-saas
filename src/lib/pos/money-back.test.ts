/**
 * POS-1 — gift cards, credit notes, store credit, refunds, voids and the end-of-day count, against a
 * database that remembers. MUTATION CHECKS: docs/aria/RUN-POS-1.md.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { memoryDb, type MemoryDb } from '@/lib/aria/test-fakes/memory-db'

const h = vi.hoisted(() => ({ db: null as unknown as MemoryDb }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => h.db.client.from(t), rpc: (f: string, a: Record<string, unknown>) => h.db.client.rpc(f, a) } }))
vi.mock('@vercel/functions', () => ({ waitUntil: () => {} }))
vi.mock('@/lib/aria/brain', () => ({ logActivity: async () => {}, ariaObserve: async () => {} }))
vi.mock('@/lib/inventory/outlet-stock', () => ({ resolveOutletId: async () => 'o1', adjustOutletStock: vi.fn(async () => 3) }))
vi.mock('@/lib/inventory/record-sale-movement', async o => ({ ...(await o<object>()), recordSaleMovements: async () => {} }))
vi.mock('@/lib/pos/kds-fire', () => ({ fireKdsTickets: async () => ({ fired_count: 0, errors: [] }) }))
vi.mock('@/lib/loyalty/reverseEarnOnSale', () => ({ reverseEarnOnSale: async () => ({}) }))
vi.mock('@/lib/pos/check-permission', () => ({ writeAuditLog: async () => {} }))
import { createSale } from './create-sale'
import { chargeGiftCard, giftCardProblem } from './gift-card'
import { processReturn } from './return-engine'
import { refundWorth, splitRefund } from './refund-math'
import { countTill, readTillMoney } from './till-money'
import { voidSale } from './void-sale'
import { saleMethod } from './tenders'

const db = () => h.db.client as never
const T = () => h.db.tables
const card = () => T().pos_gift_cards[0]
const sell = (over: Record<string, unknown> = {}) => createSale(db(), {
  businessId: 'b1', userId: 'u1', subtotal: 20, taxAmount: 1.82, totalAmount: 20, idempotencyKey: 'k1', paymentMethod: 'gift_card',
  items: [{ product_id: 'p1', product_name: 'Gin', quantity: 2, unit_price: 10, line_total: 20 }], giftCard: { code: 'AAAA-1', amount: 20 }, ...over,
} as never)
const balance = (r: Record<string, unknown>) => Number(r.balance)

beforeEach(() => {
  h.db = memoryDb({
    pos_products: [{ id: 'p1', business_id: 'b1', name: 'Gin', is_active: true, track_stock: true, track_inventory: true, stock_quantity: 50 }],
    pos_gift_cards: [{ id: 'g1', business_id: 'b1', code: 'AAAA-1', balance: 50, redeemed_amount: 0, is_active: true, expires_at: null, created_at: '2026-01-01' }],
    pos_cash_sessions: [{ id: 'ses1', business_id: 'b1', status: 'open', opened_at: '2026-01-01', opening_float: 100 }],
    loyalty_preload_accounts: [{ business_id: 'b1', customer_id: 'c1', balance: 30 }], spent: [],
  }, { pos_sales: [['business_id', 'idempotency_key']], gift_card_transactions: [['gift_card_id', 'sale_id', 'type']] })
  h.db.rpc.claim_return_qty = (a, t) => {
    const i = t.pos_sale_items.find(x => x.id === a.p_item_id)!, n = Number(i.returned_quantity ?? 0) + Number(a.p_qty)
    if (n > Number(i.quantity)) return null
    i.returned_quantity = n; return n
  }
  h.db.rpc.loyalty_preload_spend = (a, t) => {
    const acc = t.loyalty_preload_accounts.find(x => x.customer_id === a.p_customer)
    if (!acc) throw new Error('no preload account')
    if (t.spent.some(s => s.sale === a.p_sale)) return acc.balance
    if (Number(acc.balance) < Number(a.p_amount)) throw new Error('insufficient preload balance')
    t.spent.push({ sale: a.p_sale }); acc.balance = Number(acc.balance) - Number(a.p_amount); return acc.balance
  }
  h.db.rpc.loyalty_preload_refund = (a, t) => { const acc = t.loyalty_preload_accounts[0]; if (!t.spent.some(s => s.pi === a.p_pi)) { t.spent.push({ pi: a.p_pi }); acc.balance = Number(acc.balance) + Number(a.p_amount) } return acc.balance }
})

describe('paying with a gift card', () => {
  it('takes the money off once, and says so in the history', async () => {
    const r = await sell()
    expect(r.error).toBeNull()
    expect(balance(card())).toBe(30)
    expect(T().gift_card_transactions).toMatchObject([{ type: 'redeem', amount: 20, balance_after: 30, sale_id: r.sale!.id }])
    expect(T().pos_sale_payments).toMatchObject([{ method: 'gift_card', amount: 20 }])
  })
  it('the same sale sent again does not take it twice', async () => {
    const a = await sell(), b = await sell()
    expect(b.sale?.id).toBe(a.sale?.id)
    expect(balance(card())).toBe(30)
  })
  it.each([['short', { balance: 5 }, 'only A$5.00 left'], ['expired', { expires_at: '2020-01-01' }, 'expired'], ['cancelled', { is_active: false }, 'cancelled'], ['empty', { balance: 0 }, 'no remaining']])('%s: refused, nothing saved', async (_w, over, why) => {
    Object.assign(card(), over)
    const r = await sell()
    expect(r).toMatchObject({ status: 402, sale: null }); expect(r.error).toContain(why)
    expect(T().pos_sales ?? []).toEqual([])
    expect(balance(card())).toBe((over as { balance?: number }).balance ?? 50)
  })
  it('two tills, one card: together they cannot spend more than it holds', async () => {
    card().balance = 30
    const [a, b] = await Promise.all([sell(), sell({ idempotencyKey: 'k2' })])
    expect([a.error, b.error].filter(e => !e).length).toBe(1)
    expect(balance(card())).toBe(10)
    expect(T().gift_card_transactions.length).toBe(1)
    expect(T().pos_sales.filter(s => s.status === 'completed').length).toBe(1)
  })
  it('the server died after the history was written: the retry takes the money, once', async () => {
    const c = { id: 'g1', code: 'AAAA-1', balance: 50, is_active: true, expires_at: null }
    T().gift_card_transactions = [{ id: 't1', gift_card_id: 'g1', business_id: 'b1', sale_id: 's9', type: 'redeem', amount: 20, balance_after: 30, created_at: new Date().toISOString() }]
    expect(await chargeGiftCard(db(), { businessId: 'b1', card: c, saleId: 's9', amount: 20 })).toMatchObject({ ok: false, status: 409 })
    T().gift_card_transactions[0].created_at = '2026-01-01T00:00:00Z'
    expect(await chargeGiftCard(db(), { businessId: 'b1', card: c, saleId: 's9', amount: 20 })).toMatchObject({ ok: true, balance: 30 })
    expect(await chargeGiftCard(db(), { businessId: 'b1', card: c, saleId: 's9', amount: 20 })).toMatchObject({ ok: true, already: true })
    expect(balance(card())).toBe(30)
  })
  it('is good through its expiry day', () => {
    expect(giftCardProblem({ id: 'g', code: 'A', balance: 5, is_active: true, expires_at: '2026-12-23' }, '2026-12-23')).toBeNull()
    expect(giftCardProblem({ id: 'g', code: 'A', balance: 5, is_active: true, expires_at: '2026-12-22' }, '2026-12-23')).toContain('expired')
  })
})

describe('tenders the database used to refuse', () => {
  it('direct deposit and store credit are stored as "other", with their real name kept', async () => {
    expect(saleMethod('direct_deposit')).toEqual({ payment_method: 'other', payment_subtype: 'direct_deposit' })
    const r = await sell({ paymentMethod: 'direct_deposit', giftCard: null, directDepositRef: 'REF-1' })
    expect(r.sale).toMatchObject({ payment_method: 'other', payment_subtype: 'direct_deposit', direct_deposit_ref: 'REF-1' })
    expect(T().pos_sale_payments[0].method).toBe('direct_deposit')
  })
  it('store credit comes from the real balance, once; more than there is = no sale', async () => {
    const credit = () => Number(T().loyalty_preload_accounts[0].balance)
    const pay = { paymentMethod: 'preload', giftCard: null, customerId: 'c1' }
    expect((await sell(pay)).error).toBeNull(); await sell(pay)
    expect(credit()).toBe(10)
    const no = await sell({ ...pay, idempotencyKey: 'k2' })
    expect(no).toMatchObject({ status: 402, sale: null }); expect(credit()).toBe(10)
    expect(T().pos_sales.filter(s => s.status === 'completed').length).toBe(1)
    expect((await sell({ ...pay, customerId: null, idempotencyKey: 'k3' })).status).toBe(402)
  })
  it('a credit note from a return can be spent', async () => {
    T().pos_store_credits = [{ id: 'n1', business_id: 'b1', code: 'SC-ABC', balance: 25, is_active: true, expires_at: null }]
    const r = await sell({ paymentMethod: 'store_credit', giftCard: { code: 'sc-abc', amount: 20 } })
    expect(r.error).toBeNull(); await sell({ paymentMethod: 'store_credit', giftCard: { code: 'sc-abc', amount: 20 } })
    expect(Number(T().pos_store_credits[0].balance)).toBe(5)
  })
})

const back = (over: Record<string, unknown> = {}) => processReturn(db(), {
  business_id: 'b1', original_sale_id: T().pos_sales[0].id, performed_by_user_id: 'u1', pos_user_id: null, manager_approved_by: null,
  reason_code: 'changed_mind', reason_note: null, refund_method: 'original_payment', customer_id: null, idempotency_key: 'r1',
  lines: [{ original_item_id: T().pos_sale_items[0].id, product_id: 'p1', product_name: 'Gin', quantity: 1, unit_price: 999, condition: 'new', restock: true }], ...over,
} as never)
const refunds = () => T().pos_sales.filter(s => s.status === 'refunded')

describe('refunds', () => {
  it('gives back what was PAID, whatever price the till sends, and to the gift card that paid', async () => {
    await sell({ totalAmount: 10, discountAmount: 10, giftCard: { code: 'AAAA-1', amount: 10 } })
    const r = await back()
    expect(r).toMatchObject({ ok: true, result: { total_refund: 5, tenders: { gift_card: 5 } } })
    expect(balance(card())).toBe(45)
    expect(refunds()).toMatchObject([{ total_amount: -5, session_id: 'ses1', payment_method: 'gift_card' }])
    expect(h.db.rpcs.some(c => c.fn === 'increment_numeric' && c.args.p_column === 'stock_quantity' && c.args.p_amount === 1)).toBe(true)
  })
  it('the same press twice is one refund; two at once cannot return the same unit twice', async () => {
    await sell(); const a = await back(), b = await back()
    expect((b as { result: { return_sale_id: string } }).result.return_sale_id).toBe((a as { result: { return_sale_id: string } }).result.return_sale_id)
    expect(refunds().length).toBe(1)
    const two = { lines: [{ original_item_id: T().pos_sale_items[0].id, product_id: 'p1', product_name: 'Gin', quantity: 1, unit_price: 10, condition: 'new', restock: true }] }
    const both = await Promise.all([back({ ...two, idempotency_key: 'r2' }), back({ ...two, idempotency_key: 'r3' })])
    expect(both.filter(x => x.ok).length).toBe(1)
    expect(balance(card())).toBe(50)
  })
  it('over the owner\'s limit: asked with the real amount, and nothing is recorded', async () => {
    await sell(); const approve = vi.fn(async () => ({ ok: false as const, response: new Response(null, { status: 403 }) }))
    const r = await back({ approve })
    expect(approve).toHaveBeenCalledWith(10); expect(r.ok).toBe(false)
    expect(refunds().length).toBe(0); expect(T().pos_sale_items[0].returned_quantity ?? 0).toBe(0)
  })
  it('a refund that cannot be written is not reported as done, and the item can still be returned', async () => {
    await sell(); h.db.failNext['pos_sales.insert'] = 'boom'
    expect(await back()).toMatchObject({ ok: false, error: 'boom' })
    expect(T().pos_sale_items[0].returned_quantity).toBe(0)
    expect((await back({ idempotency_key: 'r2' })).ok).toBe(true)
  })
  it('an item of another sale is not found', async () => {
    await sell(); T().pos_sale_items.push({ id: 'x1', sale_id: 'other', quantity: 1, unit_price: 5 })
    expect((await back({ lines: [{ original_item_id: 'x1', product_id: null, product_name: 'X', quantity: 1, unit_price: 5, condition: 'new', restock: true }] })).ok).toBe(false)
    expect(T().pos_sale_items.at(-1)!.returned_quantity ?? 0).toBe(0)
  })
  it('exchange gives a code for the value instead of nothing', async () => {
    await sell(); const r = await back({ refund_method: 'exchange' })
    expect(r).toMatchObject({ ok: true, result: { total_refund: 10 } })
    expect(T().pos_store_credits).toMatchObject([{ balance: 10 }])
  })
})

describe('refund maths', () => {
  const items = [{ id: 'a', quantity: 3, unit_price: 3.33 }, { id: 'b', quantity: 1, unit_price: 0.01 }]
  it('one unit at a time adds up to exactly what was paid', () => {
    let done = 0; const got = { a: 0, b: 0 } as Record<string, number>
    for (const id of ['a', 'a', 'b', 'a']) {
      const w = refundWorth({ total_amount: 9.1, tax_amount: 0.83, discount_amount: 0.9 }, items.map(i => ({ ...i, returned_quantity: got[i.id] })), [{ id, quantity: 1 }], done)
      done = Math.round((done + w.total) * 100) / 100; got[id]++
    }
    expect(done).toBe(9.1)
  })
  it('gift card first, then card, then the drawer', () => {
    expect(splitRefund(25, { cash: 20, gift_card: 10, card: 5 }, {}, 'original_payment')).toEqual({ gift_card: 10, card: 5, cash: 10 })
    expect(splitRefund(5, { cash: 20, gift_card: 10 }, { gift_card: 10 }, 'original_payment')).toEqual({ cash: 5 })
    expect(splitRefund(5, { card: 20 }, {}, 'cash')).toEqual({ cash: 5 })
  })
})

describe('voiding', () => {
  const v = (sale: Record<string, unknown>) => voidSale(db(), { businessId: 'b1', sale: sale as never, userId: 'u1', reason: 'x', writtenBy: 't' })
  it('puts the money back on the gift card, once', async () => {
    const { sale } = await sell(); const [a, b] = [await v(sale!), await v(sale!)]
    expect([a.ok, b.ok]).toEqual([true, false]); expect(balance(card())).toBe(50)
  })
  it('an online card order that was never paid gives its stock back, and nothing else', async () => {
    const { sale } = await sell({ paymentMethod: 'card', giftCard: undefined, status: 'pending' }); h.db.rpcs.length = 0
    expect(await v(sale!)).toMatchObject({ ok: true })
    expect(h.db.rpcs).toMatchObject([{ fn: 'increment_numeric' }])
  })
  it('a held bill moves no stock; a part-refunded sale cannot be voided', async () => {
    const { sale } = await sell(); await back(); h.db.rpcs.length = 0
    expect(await v(sale!)).toMatchObject({ ok: false, status: 409 })
    T().pos_sales.push({ id: 'd1', business_id: 'b1', status: 'draft', total_amount: 5 })
    expect(await v(T().pos_sales.at(-1)!)).toMatchObject({ ok: true }); expect(h.db.rpcs.length).toBe(0)
  })
})

describe('a bill split between people', () => {
  it('is one sale; each payment keeps its person and tip, and cash tips are in the drawer', async () => {
    const r = await sell({ paymentMethod: 'split', giftCard: null, splitCash: 8, splitCard: 12, splitPayments: [{ method: 'cash', amount: 8, tip: 2, reference: 'Ana' }, { method: 'card', amount: 12, tip: 3, reference: 'Ben' }] })
    expect(r.error).toBeNull()
    expect(T().pos_sale_payments).toMatchObject([{ method: 'cash', amount: 8, tip_amount: 2, reference: 'Ana' }, { method: 'card', amount: 12, tip_amount: 3, reference: 'Ben' }])
    expect(T().pos_sales[0]).toMatchObject({ total_amount: 20, tip_total: 5, status: 'completed' })
    T().pos_sales[0].created_at = '2026-06-01'
    expect(await readTillMoney(db(), 'b1', { id: 'ses1', opened_at: '2026-01-01', opening_float: 100 })).toMatchObject({ expectedCash: 110, cashTips: 2, tips: 5 })
  })
})

describe('the end-of-day count', () => {
  it('cash refunds, the cash half of a split bill and cash moved all count', () => {
    const m = countTill(100, [
      { status: 'completed', total_amount: 50, payment_method: 'cash' }, { status: 'completed', total_amount: 30, payment_method: 'split', split_cash: 10, split_card: 20 },
      { status: 'completed', total_amount: 7, payment_method: 'other', payment_subtype: 'direct_deposit' }, { status: 'refunded', total_amount: -15, payment_method: 'cash' },
      { status: 'refunded', total_amount: -4, payment_method: 'card' }, { status: 'draft', total_amount: 99, payment_method: 'cash' }, { status: 'voided', total_amount: 99, payment_method: 'cash' },
    ], [{ type: 'cash_in', amount: 5 }, { type: 'cash_drop', amount: 40 }])
    expect(m).toMatchObject({ cashSales: 60, cashRefunds: 15, cashMoved: -35, cashTakings: 10, expectedCash: 110, takings: 68, tenders: { cash: 45, card: 16, direct_deposit: 7 } })
  })
  it('a refund made on the till lowers what the drawer should hold', async () => {
    await sell({ paymentMethod: 'cash', giftCard: null }); await back()
    T().pos_sales.forEach(s => { s.created_at = '2026-06-01' })
    expect((await readTillMoney(db(), 'b1', { id: 'ses1', opened_at: '2026-01-01', opening_float: 100 })).expectedCash).toBe(110)
  })
})
