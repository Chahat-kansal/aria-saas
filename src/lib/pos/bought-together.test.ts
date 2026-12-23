/** POS-1 — the till's suggestion is counted from this shop's own sales, or it is not shown. */
import { describe, expect, it } from 'vitest'
import { boughtTogether, offerFor } from './bought-together'

const times = (n: number, s: string[]) => Array.from({ length: n }, () => s)
const P = (id: string, over = {}) => ({ id, name: id.toUpperCase(), price: 6.5, is_active: true, status: 'active', stock_quantity: 5, track_stock: true, track_inventory: true, ...over })
const SALES = [...times(12, ['a', 'b']), ...times(28, ['a']), ...times(60, ['c'])]

describe('what counts as bought together', () => {
  it('counts sales, not units, and only completed pairs that happen often enough', () => {
    expect(boughtTogether([...SALES, ['a', 'a', 'a']]).a).toEqual({ sales: 41, with: [{ id: 'b', together: 12 }] })
    expect(boughtTogether([...times(4, ['a', 'b']), ...times(30, ['a']), ...times(60, ['c'])])).toEqual({}) // 4 times is chance
    expect(boughtTogether(times(12, ['a', 'b']))).toEqual({}) // too few sales to say anything
  })
  it('something everybody buys is not a pairing', () => expect(boughtTogether([...times(20, ['a', 'b']), ...times(20, ['a']), ...times(50, ['c', 'b']), ...times(10, ['c'])]).a).toBeUndefined())
})
describe('what the card offers', () => {
  const by = boughtTogether(SALES), cart = [{ product_id: 'a', name: 'A large' }]
  it('the real item, its real price and the real counts', () => expect(offerFor(cart, by, [P('a'), P('b')])).toMatchObject({ product: { id: 'b', price: 6.5 }, because: 'A', together: 12, sales: 40 }))
  it('nothing when it cannot be sold now, is in the cart, or there is no history', () => {
    for (const over of [{ stock_quantity: 0 }, { status: 'sold_out' }, { is_active: false }, { price: 0 }, { status: 'draft' }]) expect(offerFor(cart, by, [P('a'), P('b', over)])).toBeNull()
    expect(offerFor([...cart, { product_id: 'b', name: 'B' }], by, [P('a'), P('b')])).toBeNull(); expect(offerFor(cart, {}, [P('a'), P('b')])).toBeNull(); expect(offerFor(cart, by, [P('a')])).toBeNull()
  })
})
