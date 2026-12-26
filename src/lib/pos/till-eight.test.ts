import { describe, it, expect } from 'vitest'
import { calculateApplicableDiscounts, type CartItem, type Promotion } from '@/lib/pos/discount-engine'
import { tillPromoPayload, type TillPromoForm } from '@/lib/pos/till-promo'
import { mobileLines, mobileMessage } from '@/lib/inventory/mobile-apply'

// TILL-EIGHT-1 (26 Dec 2026) — faults found by ringing up real sales on the till.
const item = (id: string, price: number, quantity = 1): CartItem => ({ product_id: id, product_name: id, category_id: 'c1', quantity, unit_price: price, line_total: price * quantity } as CartItem)
const promo = (p: Partial<Promotion>): Promotion => ({ id: 'p', name: 'P', promotion_type: 'percent_off', applies_to: 'all', category_id: null, product_id: null, product_ids: null, bundle_price: null, discount_percent: null, discount_amount: null,
  active_days: null, active_hour_start: null, active_hour_end: null, starts_at: null, ends_at: null, requires_code: null, stacks_with_others: false, stack_priority: 100, active: true, min_spend: null, buy_quantity: null, get_quantity: null,
  customer_group_id: null, min_customer_lifetime_spend: null, min_customer_visits: null, max_total_uses: null, current_uses: 0, max_uses_per_customer: null, max_uses_per_day: null, exclude_discounted: false, ...p })
const off = (cart: CartItem[], p: Partial<Promotion>) => { const r = calculateApplicableDiscounts(cart, [promo(p)]); return [...r.auto, ...r.manual][0]?.amount_off ?? 0 }
const cart = [item('coffee', 5), item('cake', 10, 2)]

describe('a promotion for named products', () => {
  it('discounts only those, even when its scope says "all" (the live iced coffee one)', () => {
    expect(off(cart, { promotion_type: 'percentage_discount', discount_percent: 10, product_ids: ['coffee'] })).toBe(0.5)
    expect(off(cart, { applies_to: 'product', discount_percent: 30, product_ids: ['cake'] })).toBe(6)
  })
  it('gives nothing when none of them is in the cart, dollars off included', () => {
    expect(off(cart, { discount_percent: 10, product_ids: ['tea'] })).toBe(0)
    expect(off(cart, { promotion_type: 'amount_off', discount_amount: 3, product_ids: ['tea'] })).toBe(0)
    expect(off(cart, { promotion_type: 'amount_off', discount_amount: 8, product_ids: ['coffee'] })).toBe(5)
  })
  it('an empty list still means everything', () => { expect(off(cart, { discount_percent: 10, product_ids: [] })).toBe(2.5) })
})

describe('buy 3 at 10% off, and any 3 for $20', () => {
  it('needs the quantity, then takes the percentage: never a free item', () => {
    expect(off([item('a', 10, 2)], { promotion_type: 'multibuy', buy_quantity: 3, discount_percent: 10 })).toBe(0)
    expect(off([item('a', 10, 3)], { promotion_type: 'multibuy', buy_quantity: 3, discount_percent: 10 })).toBe(3)
  })
  it('counts whole groups across products and never charges more than their own prices', () => {
    const mix = { promotion_type: 'mix_match', buy_quantity: 3, bundle_price: 20 }
    expect(off([item('a', 10, 2), item('b', 8, 2)], mix)).toBe(8)
    expect(off([item('a', 5, 3)], mix)).toBe(0)
  })
})

const form: TillPromoForm = { name: '', type: 'Percent off', rate: '10', buyQty: '2', getQty: '1', conditions: 'All products', categoryId: '', productIds: [], startsAt: '2026-12-26', endsAt: '', days: [0, 1, 2, 3, 4, 5, 6], customerType: 'All customers', active: true,
  stackPriority: '100', maxTotalUses: '', maxUsesPerCustomer: '', maxUsesPerDay: '', minLifetimeSpend: '', minVisits: '', excludeDiscounted: false, customer_group_id: null }
describe('the till’s New promotion', () => {
  const saved = (f: Partial<TillPromoForm>) => { const r = tillPromoPayload({ ...form, ...f }); if ('error' in r) throw new Error(r.error); return r.payload }
  it('what it saves really discounts', () => {
    expect(off(cart, saved({}) as Partial<Promotion>)).toBe(2.5)
    expect(off(cart, saved({ type: 'Bundle price', rate: '12', productIds: ['coffee', 'cake'] }) as Partial<Promotion>)).toBe(3)
    expect(off(cart, saved({ type: 'Buy X get Y', buyQty: '1', getQty: '1' }) as Partial<Promotion>)).toBe(10)
  })
  it('Monday is 1 and Sunday is 7, and the days cover the whole date', () => {
    const p = saved({ days: [6, 0], endsAt: '2026-12-27' })
    expect(p.active_days).toEqual([1, 7]); expect(new Date(p.ends_at as string).getTime()).toBeGreaterThan(new Date('2026-12-27T00:00:00').getTime())
  })
  it('says what is missing instead of saving a promotion that does nothing', () => {
    for (const [f, step] of [[{ rate: '' }, 1], [{ conditions: 'Category' }, 2], [{ conditions: 'Specific products' }, 2], [{ type: 'Bundle price', productIds: ['a'] }, 2], [{ days: [] }, 3], [{ customerType: 'Group' }, 4]] as Array<[Partial<TillPromoForm>, number]>)
      expect(tillPromoPayload({ ...form, ...f })).toMatchObject({ step })
  })
})

describe('phone stock sessions', () => {
  const a = '11111111-1111-4111-8111-111111111111', b = '22222222-2222-4222-8222-222222222222'
  const scans = [{ product_id: a, product_name: 'A', scanned_qty: 7 }, { product_id: b, product_name: 'B', scanned_qty: 1 }, { product_id: a, product_name: 'A', scanned_qty: 5 }, { product_id: null, product_name: 'Unknown (93)', scanned_qty: 2 }]
  it('a delivery adds every scan; a count keeps the newest', () => {
    expect(mobileLines(scans, 'receive').lines.map(l => l.qty)).toEqual([12, 1]); expect(mobileLines(scans, 'count').lines.map(l => l.qty)).toEqual([7, 1])
    expect(mobileLines(scans, 'count').unknown).toEqual(['Unknown (93)'])
  })
  it('the message names what was not saved', () => {
    expect(mobileMessage('receive', { applied: 1, review: 0, failed: ['Milk'] }, [])).toBe('1 product added to stock. Not saved: Milk.')
    expect(mobileMessage('count', { applied: 0, review: 1, failed: [] }, [])).toContain('waiting for the owner')
  })
})
