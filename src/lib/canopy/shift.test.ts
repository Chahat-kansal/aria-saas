import { describe, it, expect } from 'vitest'
import { curve, daySpan, lightOf, ridge, xOf } from './hills'
import { usualHours } from './shift'
import { names, readParts, type PartContext } from './shift-parts'

describe('a usual day', () => {
  it('is the same weekday only, averaged hour by hour, and never includes today', () => {
    const r = usualHours([{ date: '2026-12-12', by_hour: { 9: 100 } }, { date: '2026-12-19', by_hour: { 9: 50, 10: 20 } }, { date: '2026-12-20', by_hour: { 9: 999 } }, { date: '2026-12-26', by_hour: { 9: 999 } }], '2026-12-26')
    expect(r).toEqual({ days: 2, by_hour: { 9: 75, 10: 10 }, total: 85 })
  })
  it('no earlier day like it = no usual, not a zero day', () => { expect(usualHours([], '2026-12-26')).toEqual({ days: 0, by_hour: {}, total: 0 }) })
})
describe('the land', () => {
  it('covers a sale outside opening hours', () => { expect(daySpan({ open: 9, close: 17 }, { 7: 5, 19: 2 }, {})).toEqual({ from: 6, to: 21 }) })
  it('tallest hour touches the top, ends are flat, and the line has no NaN when nothing sold', () => {
    const s = daySpan({ open: 9, close: 12 }, { 10: 40 }), r = ridge({ 10: 40 }, s, 40)
    expect(Math.max(...r.map(p => p[1]))).toBe(1); expect([r[0], r[r.length - 1]]).toEqual([[0, 0], [1, 0]])
    expect(curve(ridge({}, s, 0), 800, 100, 50)).not.toMatch(/NaN|Infinity/); expect(xOf(99, s)).toBe(1)
  })
  it('a closed day is night at any hour', () => { expect(lightOf('closed', 11)).toBe('night'); expect(lightOf('running', 11)).toBe('day') })
})
describe('the parts of a day', () => {
  const c = { phase: 'running', industry: 'liquor' } as PartContext
  it('one that fails says so, and the rest still come', async () => {
    const r = await readParts(c, [{ id: 'a', title: 'A', read: async () => { throw new Error('x') } }, { id: 'b', title: 'B', read: async () => ({ state: 'ok', line: 'Fine.' }) }, { id: 'k', title: 'K', fits: () => false, read: async () => ({ state: 'ok', line: '' }) }])
    expect(r.map(p => [p.id, p.state])).toEqual([['a', 'unknown'], ['b', 'ok']])
  })
  it('names people without a long list', () => { expect(names(['Ann', 'Bo', 'Cy', 'Di'])).toBe('Ann, Bo and 2 others') })
})
