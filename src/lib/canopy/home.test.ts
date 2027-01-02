import { describe, expect, it } from 'vitest'
import type { Find } from '@/lib/aria-live/find-types'
import { byArea } from '@/lib/aria-live/needs'
import { bestDay, dayBars } from './bars'
import { lastDays } from './shift'
import { fitWays, segment, WAYS, type Way } from './ways'

const find = (id: string): Find => ({ id, icon: 'note', weight: 50, title: id, why: '', pages: [], spots: [], fixes: [] })
const sales = (by: Record<number, number>, usual: Record<number, number> = {}, days = 4) => ({ total: 0, count: 1, by_hour: by, usual_by_hour: usual, usual_days: days, usual_total: 0 })
const own = (name: string): Way => ({ id: 'own:' + name, name, say: '', apps: ['till'], at: [{ x: 0, y: 0, w: 1, h: 1 }] })

describe('what needs the owner, by part of the shop', () => {
  it('shows the most pressing of each, and counts every one once', () => {
    const l = byArea(['bill:1', 'clock:1', 'bill:2', 'booking:9:pending', 'sheet:2', 'low:3', 'something:new'].map(find))
    expect(l.map(a => [a.app, a.first.id, a.n])).toEqual([['money', 'bill:1', 2], ['team', 'clock:1', 2], ['bookings', 'booking:9:pending', 1], ['stock', 'low:3', 1], ['aria', 'something:new', 1]])
    expect(l.reduce((n, a) => n + a.n, 0)).toBe(7)
  })
})
describe('the sales card', () => {
  const at = { now_hour: 9.5, phase: 'running' as const, overdue: false }
  it('never more than seven bars, and they add up to the day however long it is', () => {
    for (const [hours, by] of [[{ open: 6, close: 13 }, { 6: 10, 9: 20.1 }], [{ open: 7, close: 22 }, { 7: 5.05, 12: 40, 21: 9.95 }], [null, { 0: 1, 23: 2 }], [{ open: 9, close: 12 }, { 10: 7 }]] as const) {
      const b = dayBars({ ...at, hours, sales: sales(by as Record<number, number>) }); expect(b.length).toBeLessThanOrEqual(7)
      expect(b.reduce((n, x) => n + x.value, 0)).toBeCloseTo(Object.values(by).reduce((n: number, x) => n + Number(x), 0), 2)
    }
  })
  it('a usual day shows only with enough days behind it, and now is marked only on a day that is running', () => {
    const v = { ...at, hours: { open: 6, close: 13 }, sales: sales({ 9: 5 }, { 9: 30 }) }
    expect(dayBars(v).map(b => [b.name, b.usual, b.on])[3]).toEqual(['9 am', 30, true]); expect(dayBars({ ...v, sales: sales({ 9: 5 }, { 9: 30 }, 1) }).every(b => b.usual === 0)).toBe(true); expect(dayBars({ ...v, overdue: true }).some(b => b.on)).toBe(false); expect(dayBars({ ...v, sales: null })).toEqual([])
  })
  it('seven days end today, a day without sales is a zero, and no sales has no best day', () => {
    const w = lastDays([{ date: '2026-12-31', revenue: 90 }, { date: '2026-11-01', revenue: 999 }], '2027-01-02'); expect(w.map(d => d.date)).toEqual(['2026-12-27', '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02']); expect(w.map(d => d.total)).toEqual([0, 0, 0, 0, 90, 0, 0])
    expect(bestDay(w)).toBe('Thursday'); expect(bestDay(w.map(d => ({ ...d, total: 0 })))).toBeNull()
  })
})
describe('the ways of working in the top bar', () => {
  const all = [...WAYS, ...['Friday rush', 'Stocktake night', 'Quiet Monday', 'A', 'B', 'C'].map(own)], wide = (l: Way[]) => 8 + l.reduce((n, w) => n + segment(w.name), 0)
  it('every way is always reachable, and nothing is wider than its room', () => {
    for (let room = 0; room < 1700; room += 7) for (const act of [true, false]) for (const ways of [WAYS, all]) {
      const f = fitWays(ways, room, act); expect([...f.shown, ...f.rest]).toEqual(ways); if (f.shown.length) expect(wide(f.shown) + (f.beside ? 158 : f.rest.length || act ? 46 : 0)).toBeLessThanOrEqual(room); expect(f.shown.length === 0 || f.shown.length >= 4).toBe(true)
    }
  })
  it('with room for all of them there is no extra button, and the layout on screen can be kept right there', () => { expect(fitWays(WAYS, 700, true)).toEqual({ shown: WAYS, rest: [], beside: true }); expect(fitWays(WAYS, 420, false).rest).toEqual([]) })
})
