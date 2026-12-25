import { describe, expect, it } from 'vitest'
import { basketKey, basketLines } from './store-basket'
const size = { id: 'g', name: 'Size', required: true, max_select: 1, pos_modifiers: [{ id: 's', name: 'Small', price_adjustment: 0 }, { id: 'l', name: 'Large', price_adjustment: 0.8 }] }
const products = [{ id: 'p', name: 'Flat White', price: 4.5, options: [size] }, { id: 'q', name: 'Beans', price: 20 }]
describe('the online store basket', () => {
  it('keeps a small and a large apart, with the price of each', () => {
    expect(basketLines({ [basketKey('p', ['l'])]: 2, [basketKey('p', ['s'])]: 1, q: 1 }, products).map(l => [l.product_name, l.modifiers.map(m => m.name).join(), l.quantity, l.unit_price])).toEqual([['Flat White', 'Large', 2, 5.3], ['Flat White', 'Small', 1, 4.5], ['Beans', '', 1, 20]])
  })
  it('leaves out an old line with no size, a gone option or a gone product', () => {
    expect(basketLines({ p: 1, 'p|gone': 1, 'p|s|gone': 1, x: 1, q: 0 }, products)).toEqual([])
  })
  it('names the same choices the same way, whatever order they were tapped in', () => { expect(basketKey('p', ['b', 'a'])).toBe(basketKey('p', ['a', 'b'])) })
})
