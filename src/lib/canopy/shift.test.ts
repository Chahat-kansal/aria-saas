import { describe, it, expect } from 'vitest'
import { curve, daySpan, lightOf, ridge, xOf } from './hills'
import { usualHours } from './shift'
import { breaksDue, notHere, unusual } from './shift-live'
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
describe('the live day', () => {
  const now = new Date('2026-12-26T03:00:00Z'), p = (h: number, allowances: unknown = []) => ({ name: 'Ben', clock_in: new Date(now.getTime() - h * 3_600_000).toISOString(), allowances })
  it('a meal break is asked for half an hour before the award limit, and called late after it', () => {
    expect(breaksDue([p(4.4)], 5, now)).toEqual([]); expect(breaksDue([p(4.6)], 5, now)).toMatchObject([{ name: 'Ben', over: false }]); expect(breaksDue([p(5.5)], 5, now)).toMatchObject([{ over: true }])
  })
  it('someone who has had one, or has no known limit, is left alone', () => {
    expect(breaksDue([p(6, [{ type: 'break', start: now.toISOString(), end: null }])], 5, now)).toEqual([]); expect(breaksDue([p(9)], null, now)).toEqual([])
  })
  it('late is only said once the grace has passed', () => {
    const r = (late_minutes: number | null, group = 'missing') => ({ first: 'Ann', late_minutes, group }) as Parameters<typeof notHere>[0][number]
    expect(notHere([r(1), r(null), r(40, 'in')])).toEqual([]); expect(notHere([r(40)])).toEqual(['Ann is 40 min late'])
  })
  it('unusual is against this shop, and quiet with too little history', () => {
    const i = { back: 6, back_before: 28, days_before: 28, cash: [-2.5], sales: 1000, usual: 1000 }
    expect(unusual(i)).toEqual(['6 refunds and voids. A day here usually has about 1.']); expect(unusual({ ...i, days_before: 3 })).toEqual([])
    expect(unusual({ ...i, back: 0, cash: [-24, null], sales: 500 })).toEqual(['The till was $24.00 short.', 'Sales were well under a usual day like this.']); expect(unusual({ ...i, back: 0, usual: null, sales: 0 })).toEqual([])
  })
})
describe('the parts of a day', () => {
  const c = { phase: 'running', industry: 'liquor' } as PartContext
  it('one that fails says so, and the rest still come', async () => {
    const r = await readParts(c, [{ id: 'a', title: 'A', read: async () => { throw new Error('x') } }, { id: 'b', title: 'B', read: async () => ({ state: 'ok', line: 'Fine.' }) }, { id: 'k', title: 'K', fits: () => false, read: async () => ({ state: 'ok', line: '' }) }])
    expect(r.map(p => [p.id, p.state])).toEqual([['a', 'unknown'], ['b', 'ok']])
  })
  it('names people without a long list', () => { expect(names(['Ann', 'Bo', 'Cy', 'Di'])).toBe('Ann, Bo and 2 others') })
})
