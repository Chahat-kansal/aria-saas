import { describe, expect, it } from 'vitest'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { mergeStocktakeItems } from './stocktake-page'
import type { StocktakeLine } from './stocktake'

const line = (o: Partial<StocktakeLine>): StocktakeLine => ({ product_id: 'p1', product_name: 'Oat milk', expected_qty: 10, counted_qty: 8, variance_qty: -2, variance_cents: null, counted_by: null, counted_at: null, ...o })

describe('the stocktake list the dashboard counts from', () => {
  it('lists every tracked product, counted or not', () => {
    expect(mergeStocktakeItems([line({})], [{ id: 'p1', name: 'Oat milk' }, { id: 'p2', name: 'Beans' }], new Map([['p1', 99], ['p2', 4]]))).toEqual([
      { id: 'p1', product_id: 'p1', product_name: 'Oat milk', expected_qty: 10, counted_qty: 8, variance: -2 }, // expected as it was when counted, not 99
      { id: 'p2', product_id: 'p2', product_name: 'Beans', expected_qty: 4, counted_qty: null, variance: null },
    ])
  })
  it('keeps a counted product that has since been switched off, and a count of zero is a count', () => {
    const [only] = mergeStocktakeItems([line({ counted_qty: 0, variance_qty: -10 })], [], new Map())
    expect(only).toMatchObject({ id: 'p1', counted_qty: 0, variance: -10 })
  })
})
describe('PHONE-PASS — the addresses the page calls exist', () => {
  it.each(['[id]/route.ts', '[id]/items/[itemId]/route.ts'])('%s', f => expect(existsSync(join(__dirname, '../../app/api/pos/stock-takes', f))).toBe(true))
})
