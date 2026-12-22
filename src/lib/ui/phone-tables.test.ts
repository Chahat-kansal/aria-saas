import { describe, expect, it } from 'vitest'
import { cellLabels, shouldBecomeCards } from './phone-tables'

const wide = { phone: true, simple: true, columns: 8, tableWidth: 760, boxWidth: 352, optedOut: false }
describe('which tables become cards on a phone', () => {
  it('one that hides columns off the right edge', () => { expect(shouldBecomeCards(wide)).toBe(true) })
  it.each([['a desktop', { phone: false }], ['a table that fits', { tableWidth: 352 }], ['a matrix', { simple: false }], ['a page that keeps its table', { optedOut: true }], ['a hidden tab with no width yet', { boxWidth: 0 }], ['two columns', { columns: 2 }]])('not %s', (_n, change) => {
    expect(shouldBecomeCards({ ...wide, ...change })).toBe(false)
  })
})
describe('each value keeps its own heading', () => {
  it('in order, with an unnamed action column left bare', () => { expect(cellLabels(['', 'Staff', ' Hours ', ''], [1, 1, 1, 1])).toEqual(['', 'Staff', 'Hours', '']) })
  it('after a cell that spans columns', () => { expect(cellLabels(['A', 'B', 'C'], [2, 1])).toEqual(['', 'C']) })
})
