/** MB11 and M280 — real fees only, estimates only when asked for and named, and a sale list with no value in it. MUTATION CHECKS: docs/aria/RUN-MS-STOCKBOOK.md. */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { memoryDb, type MemoryDb } from '@/lib/aria/test-fakes/memory-db'
import { isPage } from '@/lib/ui/page-links.test'
const h = vi.hoisted(() => ({ db: null as unknown as MemoryDb, shop: { ok: false, why: '' } as Record<string, unknown>, pages: [] as unknown[], asked: [] as unknown[][], on: true }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => h.db.client.from(t) } }))
vi.mock('@/lib/payments/shop-stripe', () => ({ connectOn: () => h.on, shopAccount: async () => h.shop, stripe: () => ({ balanceTransactions: { list: async (...a: unknown[]) => { h.asked.push(a); const p = h.pages.shift(); if (!p) throw new Error('down'); return p } } }) }))
import { estimate, isCardFee, PUBLISHED, shapeFees } from './payment-fees'
import { askStripe, loadPaymentFees } from './payment-fees-store'
import { saleRecords, type Found } from './sale-records'
import { loadSaleRecords } from './sale-records-store'

const B = 'b1', pay = (sale_id: string, method: string, amount_cents: number, o = {}) => ({ id: sale_id + method, sale_id, method, amount_cents, amount: amount_cents / 100, 'pos_sales.business_id': B, 'pos_sales.status': 'completed', 'pos_sales.created_at': '2026-12-10T01:00:00.000Z', ...o })
beforeEach(() => {
  h.shop = { ok: false, why: '' }; h.pages = []; h.asked = []; h.on = true; vi.spyOn(console, 'error').mockImplementation(() => {})
  h.db = memoryDb({
    businesses: [{ id: B, timezone: 'Australia/Melbourne' }],
    pos_sale_payments: [pay('s1', 'card', 100_00), pay('s2', 'card', 50_00), pay('s3', 'cash', 20_00), pay('s4', 'card', 999_00, { 'pos_sales.status': 'draft' })],
    pos_online_orders: [{ id: 'o', business_id: B, sale_id: 's2', stripe_payment_status: 'succeeded', created_at: '2026-12-10T01:00:00.000Z' }], bank_transactions: [], basiq_connections: [], business_expenses: [],
  })
})
const load = (ask = false) => loadPaymentFees(B, '2026-12-01', '2026-12-31', ask), of = (d: Awaited<ReturnType<typeof load>>, w: string) => d.rows.find(r => r.way === w)!

describe('what taking payments cost', () => {
  it('with no record of a fee, it is not known and says how to find out: never $0, never a guess', async () => {
    const d = await load(); expect(of(d, 'card')).toMatchObject({ taken_cents: 10000, payments: 1, pct: null, fee: { known: false, href: '/dashboard/integrations#bank' } })
    expect(of(d, 'card_online')).toMatchObject({ taken_cents: 5000, fee: { known: false } }); expect(of(d, 'cash').fee.known).toBe(false); expect(d.known_cents).toBe(0); expect(d.unknown).toEqual(['Card at the till', 'Card online'])
    for (const r of d.rows) if (!r.fee.known && r.fee.href) expect(isPage(r.fee.href.split('#')[0])).toBe(true)
  })
  it('the bank feed’s fee is the fee, and the same one typed in is not added on top', async () => {
    h.db.tables.bank_transactions = [{ id: 't1', business_id: B, amount: -1.6, direction: 'debit', description: 'MERCHANT FEE DEC', transaction_date: '2026-12-31' }, { id: 't2', business_id: B, amount: 400, direction: 'credit', description: 'TYRO FEES REFUND', transaction_date: '2026-12-31' }, { id: 't3', business_id: B, amount: -80, direction: 'debit', description: 'MILK CO', transaction_date: '2026-12-31' }]
    h.db.tables.business_expenses = [{ id: 'e', business_id: B, label: 'Card fees', amount: 1.6, expense_date: '2026-12-31' }]
    const d = await load(); expect(of(d, 'card')).toMatchObject({ fee: { known: true, cents: 160, from: 'your bank feed' }, pct: 1.6 }); expect(d.lines).toHaveLength(1); expect(d.not_added).toHaveLength(1)
    h.db.tables.bank_transactions = []; expect(of(await load(), 'card').fee).toMatchObject({ known: true, cents: 160, from: 'the spending you typed in' })
  })
  it('Stripe is asked only when the owner presses, on the shop’s own account, and its figures are its own', async () => {
    h.shop = { ok: true, account: 'acct_1' }; expect((await load()).stripe).toBe('not_asked'); expect(h.asked).toEqual([])
    h.pages = [{ has_more: true, data: [{ id: 'a', currency: 'aud', type: 'charge', fee: 113, amount: 5000 }, { id: 'u', currency: 'usd', type: 'charge', fee: 999, amount: 9999 }] }, { has_more: false, data: [{ id: 'b', currency: 'aud', type: 'stripe_fee', fee: 0, amount: -200 }] }]
    const d = await load(true); expect(d.stripe).toBe('asked'); expect(of(d, 'card_online')).toMatchObject({ fee: { known: true, cents: 113, from: 'Stripe' }, pct: 2.26 }); expect(d.notes.join()).toContain('$2.00')
    expect(h.asked.map(a => [(a[0] as { starting_after?: string }).starting_after, a[1]])).toEqual([[undefined, { stripeAccount: 'acct_1' }], ['u', { stripeAccount: 'acct_1' }]])
    h.pages = []; const f = await load(true); expect(f.stripe).toBe('failed'); expect(of(f, 'card_online').fee.known).toBe(false)
  })
  it('a very busy account stops somewhere, and says so', async () => { h.pages = Array.from({ length: 30 }, (_, i) => ({ has_more: true, data: Array.from({ length: 100 }, (_, k) => ({ id: `${i}-${k}`, currency: 'aud', type: 'charge', fee: 1, amount: 100 })) })); expect(await askStripe('a', '2026-12-01', '2026-12-31')).toMatchObject({ more: true, payments: 2000 }) })
  it('an estimate needs a provider picked, and every price has its page and the day it was read', () => {
    expect(estimate('square', 100_00, 4)).toBe(160); expect(estimate('stripe', 100_00, 4)).toBe(205); expect(estimate('', 100_00, 4)).toBeNull(); expect(estimate('tyro', 100_00, 4)).toBeNull()
    for (const p of PUBLISHED) { expect(p.url).toMatch(/^https:\/\//); expect(p.read_on).toMatch(/\d{4}$/) }
    expect(JSON.stringify(shapeFees({ payments: [{ method: 'card', cents: 100, online: false }], lines: [], bank: 'none', stripe: 'not_connected' }))).not.toMatch(/estimate/i)
  })
  it('knows a card fee by its words', () => { expect(['Merchant service fee', 'TYRO FEES', 'eftpos terminal rental', 'Card fees', 'Square fee'].every(isCardFee)).toBe(true); expect(['Gift card stock', 'Square One Cafe', 'Bank fee', 'School fees'].some(isCardFee)).toBe(false) })
})

describe('if you ever sold the shop', () => {
  const found: Found = { months: 30, spending_months: 14, bas: 4, pay_runs: 9, staff: 3, staff_papers: 1, stock: { total: 10, counted: 10, recent: 10 }, suppliers: 4, supplier_contracts: 0, bills: 8, papers: [{ title: 'Liquor licence', category: 'liquor', has_file: true, expiry: '2028-01-01' }, { title: 'Public liability insurance', category: 'insurance', has_file: false, expiry: null }], customers: 20, reviews: 0 }
  const of = (f: Partial<Found>, id: string) => saleRecords({ ...found, ...f }, '2027-01-02').find(r => r.id === id)!
  it('says what is here, partly here, missing, and what Aria does not keep', () => {
    expect(['sales', 'stock', 'licences', 'suppliers', 'insurance', 'lease', 'reviews', 'tax'].map(i => of({}, i).state)).toEqual(['here', 'here', 'here', 'part', 'part', 'missing', 'missing', 'not_kept'])
    expect(of({ stock: { total: 10, counted: 4, recent: 4 } }, 'stock')).toMatchObject({ state: 'part', says: '4 of 10 products counted in the last 90 days, 6 never counted.' }); expect(of({ papers: [{ title: 'Liquor licence', category: null, has_file: true, expiry: '2026-01-01' }] }, 'licences').says).toContain('Out of date')
  })
  it('what could not be read is never called missing', () => { expect(of({ months: null }, 'sales').state).toBe('unread'); expect(of({ papers: null }, 'lease').state).toBe('unread'); expect(of({ bills: null }, 'costs').state).toBe('unread') })
  it('puts no figure on the shop, and every link opens', () => {
    const all = saleRecords(found, '2027-01-02'); expect(JSON.stringify(all)).not.toMatch(/\$|worth|valuation|multiple|you should/i); for (const r of all) if (r.href) expect(isPage(r.href)).toBe(true)
  })
  it('counts months with sales, in the shop’s own time', async () => {
    h.db.tables.pos_sales = [{ id: 'a', business_id: B, status: 'completed', created_at: new Date().toISOString() }, { id: 'b', business_id: B, status: 'draft', created_at: '2025-11-02T00:00:00.000Z' }]
    h.db.failNext['google_reviews.select'] = 'down'; const { records } = await loadSaleRecords(B); expect(records.find(r => r.id === 'sales')!.says).toContain('1 month with sales'); expect(records.find(r => r.id === 'reviews')!.state).toBe('unread')
  })
})
