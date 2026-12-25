import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { countCash, difference, kindOf, nextDelivery, stockWords, wearsShop } from './words'

const read = (p: string) => readFileSync(p, 'utf8')
describe('the shop look of the POS pages', () => {
  it('leaves the till, its menu, the customer screen and sign-in alone', () => {
    expect(['/pos', '/pos/products', '/pos/settings/tax'].every(wearsShop)).toBe(true)
    expect(['/pos/terminal', '/pos/terminal-next', '/pos/menu', '/pos/display', '/pos/login', '/dashboard', null].some(wearsShop)).toBe(false)
  })
  it('says what the stock is, and never guesses', () => {
    const p = { track_stock: true, stock_quantity: 3, low_stock_threshold: 5, is_active: true }
    expect([stockWords(p), stockWords({ ...p, stock_quantity: 9 }), stockWords({ ...p, stock_quantity: 0 }), stockWords({ ...p, track_stock: false }), stockWords({ ...p, track_stock: false, status: 'sold_out' }), stockWords({ ...p, is_active: false })])
      .toEqual([['3 left', true], ['9 in stock', false], ['None left', true], ['Not counted', false], ['Sold out', true], ['Inactive', false]])
    expect([difference(24, 21), difference(24, 24), difference(2, 5)]).toEqual(['3 short', 'matches', '3 extra'])
  })
  it('draws goods for any kind of shop', () => {
    expect(['Flat White', 'Almond Croissant', 'Sauvignon Blanc 750ml', 'Pale Ale 4-pack', 'Beans 1kg', 'Phone charger'].map(n => kindOf(n))).toEqual(['cup', 'pastry', 'bottle', 'can', 'bag', 'box'])
  })
  it('keeps the plain list and every action on each page', () => {
    const products = read('src/app/pos/products/page.tsx')
    expect(products.match(/rowActions/g)!.length).toBeGreaterThanOrEqual(3); expect(products).toContain('{!shelf && <div className="m-table-scroll m-table-cards"'); for (const w of ['View', 'Edit', 'Variants', 'Resume →', 'deleteProduct(p.id)']) expect(products).toContain(w)
    expect(read('src/app/pos/stocktake/page.tsx')).toContain('{!clip && <div'); expect(read('src/app/pos/online-orders/page.tsx')).toContain('<OrderCard order={o}')
  })
  it('adds up the drawer to the cent', () => {
    expect(countCash({ '50': 2, '20': 4, '10': 3, '5': 6, '2': 4, '1': 7, '50c': 6, '20c': 5, '10c': 3, '5c': 2 })).toBe(259.4)
    expect(countCash({})).toBe(0)
  })
  it('puts a delivery on the van only when an order says so', () => {
    const now = new Date(2026, 11, 26, 9), o = (over: object) => ({ status: 'sent', expected_date: '2026-12-27', pos_suppliers: { name: 'Bidfood' }, ...over })
    expect(nextDelivery([o({ expected_date: '2026-12-29', pos_suppliers: { name: 'Later' } }), o({})], now)).toEqual({ name: 'Bidfood', when: 'Due tomorrow' })
    expect([[], [o({ status: 'draft' })], [o({ status: 'received' })], [o({ expected_date: '2026-12-25' })], [o({ expected_date: null })]].map(l => nextDelivery(l, now))).toEqual([null, null, null, null, null])
  })
  it('keeps the list behind every picture', () => {
    for (const [page, hides] of [['customers', 'hidden={box}'], ['suppliers', 'hidden={bay}'], ['promotions', 'hidden={posters && !loading}'], ['sales-history', 'hidden={roll'], ['settings', 'hidden={shop}']]) expect(read(`src/app/pos/${page}/page.tsx`)).toContain(hides)
  })
})
