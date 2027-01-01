/** M107, M108-2 — the one order of prices. MUTATION CHECKS: docs/aria/RUN-MS-PRICE.md. */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { memoryDb, type MemoryDb } from '@/lib/aria/test-fakes/memory-db'
const h = vi.hoisted(() => ({ db: null as unknown as MemoryDb }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => h.db.client.from(t) } }))
vi.mock('@/lib/aria/brain', () => ({ logActivity: async () => {}, ariaObserve: async () => {} }))
import { priceDifferences, priceFor, reprice, repriceWords, sentPrice, type CartPrice, type PriceRules } from './customer-price'
import { checkSoldPrices, readPriceRules, readStanding } from './customer-price-server'

const RULES: PriceRules = { stack: false, member: { group_id: 'm', percent: 10 }, groups: [{ id: 'g', name: 'Trade', percent: 20 }, { id: 'g2', name: 'Staff', percent: 30 }],
  lists: [{ id: 'own', name: 'Bob’s list', group_ids: [], prices: { p: 4 } }, { id: 'tl', name: 'Trade list', group_ids: ['g'], prices: { p: 3 } }, { id: 'tl2', name: 'Trade two', group_ids: ['g'], prices: { p: 3.5, q: 2 } }], normal: {} }
const P = { product_id: 'p', base: 5, item: 5 }
const who = (groups: string[], list: string | null = null) => ({ groups, list })

describe('which price wins', () => {
  it('own list, then the group’s list, then its percentage, then members; one only', () => {
    expect(priceFor(P, RULES, who(['g', 'm'], 'own'))).toEqual({ price: 4, kind: 'customer', why: 'Bob’s list' }) // not the cheaper group list
    expect(priceFor(P, RULES, who(['g', 'm']))).toEqual({ price: 3, kind: 'group_list', why: 'Trade list' })
    expect(priceFor({ ...P, product_id: 'z' }, RULES, who(['g', 'm']))).toEqual({ price: 4, kind: 'group', why: 'Trade price' })
    expect(priceFor({ ...P, product_id: 'z' }, RULES, who(['m']))).toEqual({ price: 4.5, kind: 'member', why: 'Member price' })
    expect(priceFor({ ...P, product_id: 'z' }, RULES, who(['g', 'g2']))!.price).toBe(3.5) // two groups: the cheaper
    for (const w of [null, who([]), who(['other'])]) expect(priceFor(P, RULES, w)).toBeNull()
    expect(priceFor(P, null, who(['g']))).toBeNull()
  })
  it('options are paid for on top of a list price, and are inside a percentage', () => {
    expect(priceFor({ product_id: 'p', base: 5.9, item: 5 }, RULES, who(['g']))!.price).toBe(3.9)
    expect(priceFor({ product_id: 'z', base: 6, item: 5 }, RULES, who(['m']))!.price).toBe(5.4)
  })
  it('a timed price: the percentage comes off the normal price, never on top of it, and nobody pays more than the shelf', () => {
    const timed = { ...RULES, normal: { z: 5 } }, now = (base: number) => ({ product_id: 'z', base, item: base })
    expect(priceFor(now(4.8), timed, who(['m']))!.price).toBe(4.5)
    expect(priceFor(now(4), timed, who(['m']))).toBeNull() // 4.50 would be dearer than the 4.00 on the shelf
    expect(priceFor(now(4), { ...timed, stack: true }, who(['m']))!.price).toBe(3.6)
  })
  it('a list price above the shelf is not charged; weighed items have no list price', () => {
    expect(priceFor({ product_id: 'p', base: 2.5, item: 2.5 }, RULES, who([], 'own'))).toBeNull()
    expect(priceFor({ ...P, noList: true }, RULES, who(['g']))).toEqual({ price: 4, kind: 'group', why: 'Trade price' })
  })
})

const L = (o: Partial<CartPrice> = {}): CartPrice => ({ product: { id: 'z', price: 5 }, unitPrice: 5, qty: 2, ...o })
describe('the open order', () => {
  it('putting a customer on and taking them off goes there and back, and says so', () => {
    const cart = [L(), L({ product: { id: 'custom-1', price: 9 }, unitPrice: 9 }), L({ price_typed: true, unitPrice: 1 }), L({ bill: { id: 'b' } })]
    const on = reprice(cart, RULES, who(['m']))
    expect(on.map(l => l.unitPrice)).toEqual([4.5, 9, 1, 5]); expect(on[0]).toMatchObject({ price_base: 5, price_why: 'Member price' })
    expect(repriceWords(cart, on, 'Jo')).toBe('1 item re-priced for Jo: A$1.00 less. Items already sent to the table keep their price.')
    expect(reprice(on, RULES, who(['m']))).toBe(on) // nothing to do: the same order, so nothing is drawn again
    const off = reprice(on, RULES, null); expect(off).toEqual(cart); expect('price_base' in off[0]).toBe(false)
    expect(repriceWords(on, off, null)).toContain('back to the normal price: A$1.00 more')
    expect(reprice(on, null, null)).toEqual(cart) // the owner removed every customer price
  })
  it('a shop with none of this: the same order, and nothing extra sent', () => {
    const cart = [L()]; expect(reprice(cart, null, null)).toBe(cart); expect(reprice(cart, null, who(['m']))).toBe(cart); expect(sentPrice(cart[0])).toEqual({})
  })
})

beforeEach(() => {
  h.db = memoryDb({
    businesses: [{ id: 'b1', enterprise_policies: {} }], pos_customer_groups: [{ id: 'm', business_id: 'b1', name: 'Members', discount_percent: 10 }, { id: 'g', business_id: 'b1', name: 'Trade', discount_percent: 0 }],
    pos_price_lists: [], pos_price_list_items: [], pos_promotions: [{ business_id: 'b1', name: 'Member pricing', active: true, customer_group_id: 'm', discount_percent: 10 }], scheduled_price_changes: [], pos_scheduled_price_changes: [],
    pos_products: [{ id: 'z', business_id: 'b1', price: 5 }], pos_customers: [{ id: 'c', business_id: 'b1', customer_group_id: 'm', group_id: null, price_list_id: null }, { id: 'n', business_id: 'b1' }], pos_audit_log: [],
  })
})
const T = () => h.db.tables, db = () => h.db.client as never
describe('read from what the owner set up', () => {
  it('members only while it is switched on, and its group is not a second discount', async () => {
    expect(await readPriceRules(db(), 'b1', {})).toMatchObject({ member: { group_id: 'm', percent: 10 }, groups: [], lists: [], stack: false })
    T().pos_promotions[0].active = false; expect(await readPriceRules(db(), 'b1', {})).toBeNull()
  })
  it('an empty list, a 0% group and a switched-off list are nothing', async () => {
    T().pos_promotions = []; T().pos_customer_groups = [{ id: 'g', business_id: 'b1', name: 'Trade', discount_percent: 0 }]; T().pos_price_lists = [{ id: 'l', business_id: 'b1', name: 'L', is_active: true, customer_group_ids: ['g'] }]
    expect(await readPriceRules(db(), 'b1', {})).toBeNull()
    T().pos_price_list_items = [{ id: '1', price_list_id: 'l', product_id: 'z', price: 3 }]; expect((await readPriceRules(db(), 'b1', { price_stack: { on: true } }))).toMatchObject({ stack: true, lists: [{ group_ids: ['g'], prices: { z: 3 } }] })
    T().pos_price_lists[0].is_active = false; expect(await readPriceRules(db(), 'b1', {})).toBeNull()
  })
  it('a timed price that is on now gives the normal one; not read is an error, not "none"', async () => {
    T().scheduled_price_changes = [{ business_id: 'b1', is_active: true, product_id: 'z', original_price: 7, timed_price: 5 }]
    expect((await readPriceRules(db(), 'b1', {}))!.normal).toEqual({ z: 7 }); T().pos_products[0].price = 7; expect((await readPriceRules(db(), 'b1', {}))!.normal).toEqual({})
    h.db.failNext['pos_price_lists.select'] = 'down'; await expect(readPriceRules(db(), 'b1', {})).rejects.toThrow('down')
  })
  it('both columns that name a group count; another shop’s customer is nobody', async () => {
    T().pos_customers[1].group_id = 'g'; expect(await readStanding(db(), 'b1', 'n')).toEqual({ groups: ['g'], list: null }); expect(await readStanding(db(), 'b2', 'n')).toBeNull()
  })
})
describe('the server’s look at a sale', () => {
  const sold = (unit_price: number, o = {}) => ({ product_id: 'z', product_name: 'Latte', quantity: 2, unit_price, price_kind: 'member', ...o })
  const check = (items: unknown[], o: Record<string, unknown> = {}) => checkSoldPrices(db(), { businessId: 'b1', userId: 'u', saleId: 's', customerId: 'c', items: items as never, queuedAt: null, posUserId: null, ...o })
  it('the right price says nothing', async () => { expect(await check([sold(4.5), { product_id: 'custom-1', unit_price: 2 }])).toBe(0); expect(T().pos_audit_log).toEqual([]) })
  it('sold offline at an older price: kept and flagged, with the gap', async () => {
    T().pos_products[0].price = 6; expect(await check([sold(4.5)], { queuedAt: '2027-01-01T00:00:00Z' })).toBe(1)
    expect(T().pos_audit_log).toMatchObject([{ action: 'price_differs', sale_id: 's', amount: -1.8 }]); expect(T().pos_audit_log[0].reason_note).toContain('no signal')
  })
  it('a price claimed by somebody not entitled, and a member not given theirs, are both flagged; a typed price is not', async () => {
    expect(await check([sold(4.5)], { customerId: 'n' })).toBe(1); expect(await check([sold(5, { price_kind: undefined })])).toBe(1); expect(await check([sold(5, { price_kind: undefined, price_typed: true })])).toBe(0)
    expect(priceDifferences([sold(5, { price_kind: undefined, line_id: 'x' })], RULES, who(['m']), new Map([['z', { price: 5 }]]))).toEqual([])
  })
})
