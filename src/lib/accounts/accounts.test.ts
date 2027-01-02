/** MS-BOOK (M103) — trade accounts: a sale counted once, a debt written once, the drawer right, and no sale lost for a limit. */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { memoryDb, type MemoryDb } from '@/lib/aria/test-fakes/memory-db'
const h = vi.hoisted(() => ({ db: null as unknown as MemoryDb, cards: [] as Array<Record<string, unknown>> }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => h.db.client.from(t), rpc: (f: string, a: Record<string, unknown>) => h.db.client.rpc(f, a) } }))
vi.mock('@vercel/functions', () => ({ waitUntil: () => {} }))
vi.mock('@/lib/aria/brain', () => ({ logActivity: async () => {}, ariaObserve: async () => {} }))
vi.mock('@/lib/inventory/outlet-stock', () => ({ resolveOutletId: async () => 'o1', adjustOutletStock: async () => 3 }))
vi.mock('@/lib/inventory/record-sale-movement', () => ({ recordSaleMovements: async () => {}, VOID_MOVEMENT_TYPE: 'void' }))
vi.mock('@/lib/loyalty/reverseEarnOnSale', () => ({ reverseEarnOnSale: async () => {} }))
vi.mock('@/lib/decisions/createDecision', () => ({ createDecision: async (d: Record<string, unknown>) => { h.cards.push(d); return 'card' } }))
import { createSale } from '@/lib/pos/create-sale'
import { readTillMoney } from '@/lib/pos/till-money'
import { processReturn } from '@/lib/pos/return-engine'
import { voidSale } from '@/lib/pos/void-sale'
import { listAccounts, overdueAccounts, setAccount, statement, takePayment, tillAccounts, writeByHand } from './ledger'
import { ageWords, normaliseAccounts, standing, tillAsk, type Entry } from './rules'
import { statementHtml } from './statement-email'

const u = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const B = u(100), K = u(1), KEY = (n: number) => `sale-${B}-${u(9)}-${n}`
const sell = (n: number, total = 60, x: Record<string, unknown> = {}) => createSale(h.db.client as never, { businessId: B, userId: 'u', customerId: K, paymentMethod: 'account', subtotal: total, totalAmount: total, taxAmount: 5, idempotencyKey: KEY(n), items: [{ product_id: 'custom-1', product_name: 'Paint', quantity: 1, unit_price: total, line_total: total }], ...x } as never)
const ledger = () => h.db.tables.pos_customer_transactions, owes = async () => (await listAccounts(B)).rows[0]?.standing.owes
const till = () => readTillMoney(h.db.client as never, B, { id: u(9), opened_at: '2026-01-01T00:00:00Z', opening_float: 100 })
beforeEach(async () => {
  h.cards = []
  h.db = memoryDb({ agent_settings: [], pos_audit_log: [], pos_cash_movements: [], pos_sales: [], pos_sale_items: [], pos_sale_payments: [], pos_customer_transactions: [], gift_card_transactions: [], pos_products: [], pos_cash_sessions: [], businesses: [{ id: B, name: 'Sip', user_id: 'u' }],
    pos_customers: [{ id: K, business_id: B, name: 'Bob Trade', phone: '+61400000000', email: 'bob@x.test', account_number: null, current_balance_cents: 0, credit_limit_cents: 0, deleted_at: null, merged_into: null }] }, { pos_sales: [['business_id', 'idempotency_key']] })
  await setAccount(B, 'u', K, { on: true, limit_cents: 10000, days: null })
})

describe('a sale on account', () => {
  it('is one ordinary sale, and one line on the ledger, however often the till sends it', async () => {
    const a = await sell(1), b = await sell(1); expect(a.error).toBeNull(); expect(b.sale?.id).toBe(a.sale?.id)
    expect(h.db.tables.pos_sales).toMatchObject([{ status: 'completed', total_amount: 60, payment_method: 'other', payment_subtype: 'account' }]); expect(h.db.tables.pos_sale_payments).toMatchObject([{ method: 'account', amount: 60 }])
    expect(ledger()).toMatchObject([{ transaction_type: 'charge', amount_cents: 6000, sale_id: a.sale!.id }]); expect(h.db.tables.pos_customers[0].current_balance_cents).toBe(6000); expect(h.cards).toEqual([])
  })
  it('needs a customer of this shop, and nothing is written without one', async () => {
    expect(await sell(1, 60, { customerId: null })).toMatchObject({ status: 400 }); expect(await sell(1, 60, { customerId: u(77) })).toMatchObject({ status: 400, error: 'This customer was not found.' }); expect(h.db.tables.pos_sales).toEqual([])
  })
  it('over the limit with no connection: the sale is kept and the owner is told once', async () => {
    await sell(1, 60); const r = await sell(2, 60, { synced: { fromOffline: true, queuedAt: '2026-12-31T00:00:00Z' } }); await sell(2, 60)
    expect(r.error).toBeNull(); expect(await owes()).toBe(12000); expect(h.cards).toHaveLength(1); expect(h.cards[0].title).toBe('Bob Trade is A$20.00 over their account limit'); expect(h.cards[0].subtitle).toContain('no connection')
  })
  it('a manager who said yes is enough; an account that is off is told about', async () => {
    await sell(1, 150, { accountApprovedBy: 'mgr' }); expect(h.cards).toEqual([]); await setAccount(B, 'u', K, { on: false, limit_cents: 10000, days: null }); await sell(2, 10, { accountApprovedBy: 'mgr' }); expect(h.cards[0].title).toContain('has no open account')
  })
  it('the ledger cannot be written: the sale stands, the till is asked to come back, and then it is there', async () => {
    h.db.failNext['pos_customer_transactions.insert'] = 'down'; expect(await sell(1)).toMatchObject({ sale: null, status: 500 }); expect(ledger()).toEqual([])
    for (const s of h.db.tables.pos_sales) s.created_at = '2026-01-01T00:00:00Z'
    expect((await sell(1)).error).toBeNull(); expect(h.db.tables.pos_sales).toHaveLength(1); expect(ledger()).toHaveLength(1)
  })
  it('a void takes it off again, once, from the one who was charged', async () => {
    const s = (await sell(1)).sale!; const r = await voidSale(h.db.client as never, { businessId: B, sale: { ...s, customer_id: null } as never, userId: 'u', reason: null, writtenBy: 't' })
    expect(r).toEqual({ ok: true, warnings: [] }); expect(await owes()).toBe(0); expect(ledger()).toHaveLength(2)
  })
  it('one part of a split bill: only that part is owed, the till count adds up, and a void or refund takes it off again', async () => {
    const split = { paymentMethod: 'split', splitCash: 20, splitCard: 10, splitPayments: [{ method: 'cash', amount: 20 }, { method: 'card', amount: 10 }, { method: 'account', amount: 30 }] }
    const s = (await sell(1, 60, split)).sale!; await sell(1, 60, split); expect(h.db.tables.pos_sales).toHaveLength(1); expect(ledger()).toMatchObject([{ amount_cents: 3000 }]); expect(await owes()).toBe(3000)
    for (const x of h.db.tables.pos_sales) Object.assign(x, { created_at: new Date().toISOString(), session_id: null }); expect(await till()).toMatchObject({ takings: 60, tenders: { cash: 20, card: 10, account: 30 }, expectedCash: 120 })
    expect(await sell(2, 60, { ...split, customerId: null })).toMatchObject({ status: 400 })
    await voidSale(h.db.client as never, { businessId: B, sale: s as never, userId: 'u', reason: null, writtenBy: 't' }); expect(await owes()).toBe(0)
  })
  it('a refund comes off what they owe; cash or a credit note is refused, because nothing was paid', async () => {
    h.db.rpc.claim_return_qty = () => 1; Object.assign(h.db.tables, { pos_returns: [], pos_return_lines: [], pos_return_items: [], pos_return_policies: [], activity_log: [] })
    const s = (await sell(1)).sale!, item = h.db.tables.pos_sale_items[0]; item.id ??= u(70)
    const back = (refund_method: string) => processReturn(h.db.client as never, { business_id: B, original_sale_id: String(s.id), performed_by_user_id: 'u', pos_user_id: null, manager_approved_by: null, reason_code: 'other', refund_method, customer_id: null, idempotency_key: 'r1', lines: [{ original_item_id: String(item.id), product_id: null, product_name: 'Paint', quantity: 1, unit_price: 60, condition: 'good', restock: false }] } as never)
    for (const m of ['cash', 'card', 'store_credit']) expect(await back(m)).toMatchObject({ ok: false, error: expect.stringContaining('comes off what they owe') })
    expect(await back('original_payment')).toMatchObject({ ok: true }); expect(await owes()).toBe(0); expect(ledger().map(r => r.transaction_type)).toEqual(['charge', 'credit'])
  })
})
describe('money in', () => {
  it('cash is in the drawer, is not a sale, and the same press twice is one payment', async () => {
    await sell(1); for (const s of h.db.tables.pos_sales) Object.assign(s, { created_at: new Date().toISOString(), session_id: null })
    const pay = () => takePayment(B, { id: u(50), customerId: K, cents: 2500, how: 'cash', note: null, user: 'u' }); await pay(); await pay()
    expect(await owes()).toBe(3500); expect(await till()).toMatchObject({ takings: 60, cashSales: 0, expectedCash: 125, tenders: { account: 60 }, accountByCard: 0 }); expect(h.db.tables.pos_sales).toHaveLength(1)
  })
  it('a card payment is on the machine and not in the drawer or the takings', async () => {
    await sell(1); await takePayment(B, { id: u(51), customerId: K, cents: 6000, how: 'card', note: null, user: 'u' }); expect(await till()).toMatchObject({ expectedCash: 100, accountByCard: 60 }); expect(await owes()).toBe(0)
  })
  it('never more than is owed, and one id is never two amounts', async () => {
    await sell(1); await expect(takePayment(B, { id: u(52), customerId: K, cents: 6001, how: 'cash', note: null, user: 'u' })).rejects.toThrow('They owe A$60.00')
    await takePayment(B, { id: u(52), customerId: K, cents: 1000, how: 'cash', note: null, user: 'u' }); await expect(takePayment(B, { id: u(52), customerId: K, cents: 2000, how: 'cash', note: null, user: 'u' })).rejects.toThrow('another amount')
  })
  it('a hand-written line needs a reason, and a balance from before is the first line', async () => {
    await expect(writeByHand(B, { id: u(60), customerId: K, type: 'credit', cents: 500, why: '  ', user: 'u' })).rejects.toThrow('Say why')
    h.db.tables.pos_customers[0].current_balance_cents = 4000; await writeByHand(B, { id: u(60), customerId: K, type: 'credit', cents: 500, why: 'Broken tin', user: 'u' })
    const s = await statement(B, K); expect(s.lines.map(l => [l.type, l.cents, l.balance])).toEqual(expect.arrayContaining([['adjustment', 4000, expect.any(Number)], ['credit', -500, expect.any(Number)]])); expect(s.standing.owes).toBe(3500)
    expect(statementHtml(s, 'Sip <b>', 'Australia/Melbourne')).toContain('You owe A$35.00'); expect(statementHtml(s, 'Sip <b>', 'Australia/Melbourne')).not.toContain('Sip <b>')
  })
})
describe('the sums', () => {
  const now = Date.parse('2027-03-01T00:00:00Z'), e = (id: string, cents: number, at: string, sale_id: string | null = null): Entry => ({ id, customer_id: K, type: cents > 0 ? 'charge' : 'payment', cents, what: id, sale_id, at: at + 'T00:00:00Z' })
  it('a payment pays the oldest; a refund pays its own sale', () => {
    const s = standing([e('a', 5000, '2027-01-01', 's1'), e('b', 3000, '2027-02-20', 's2'), e('p', -2000, '2027-02-21'), e('r', -3000, '2027-02-22', 's2')], 30, now)
    expect(s).toMatchObject({ owes: 3000, overdue: 3000, late: 29 }); expect(s.open.map(o => [o.id, o.left])).toEqual([['a', 3000]])
  })
  it('not late on the day it is due', () => expect(standing([e('a', 5000, '2027-01-30')], 30, now)).toMatchObject({ overdue: 0, late: 0 }))
  it('the till counts what it has not sent yet, and says how old its figure is', () => {
    const a = { id: K, name: 'Bob', phone: null, limit_cents: 10000, owes_cents: 5000 }, t = tillAsk(a, 3000, 4000, now - 3 * 3_600_000, false, now)
    expect(t).toMatchObject({ after: 12000, over: 2000, asks: true }); expect(t.old).toContain('3 hours ago'); expect(t.old).toContain('A$40.00 from this till'); expect(tillAsk(a, 5000, 0, now, true, now)).toMatchObject({ asks: false, old: null }); expect(ageWords(now - 60_000, now)).toBe('1 minute ago')
  })
  it('a damaged setting opens no account', () => expect(normaliseAccounts({ accounts: { x: { on: 'yes', limit_cents: 'lots' } }, managers: 1 })).toMatchObject({ managers: false, accounts: { x: { on: false, limit_cents: 0 } } }))
  it('Needs you and the till read the same ledger', async () => {
    await sell(1); ledger()[0].created_at = '2026-01-01T00:00:00Z'; expect(await overdueAccounts(B, Date.parse('2026-03-01T00:00:00Z'))).toMatchObject({ accounts: 1, cents: 6000, worst: 'Bob Trade', late: 29 }); expect(await tillAccounts(B)).toMatchObject([{ id: K, owes_cents: 6000, limit_cents: 10000 }])
  })
})
