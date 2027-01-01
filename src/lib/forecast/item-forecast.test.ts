import { describe, it, expect } from 'vitest'
import { accuracyOf, forecastDay, forecastItem, forecastWords, type ForecastInput } from './item-forecast'
import { addDaysYmd } from '@/lib/date-au'

const today = '2026-12-16' // a Wednesday
const dow = (d: string) => new Date(d + 'T12:00:00Z').getUTCDay()
/** A shop that sells 10 a day and 30 on Saturdays, shut on Sundays. */
const shop = (o: Partial<ForecastInput> = {}, sell: (d: string) => number = d => (dow(d) === 6 ? 30 : 10), back = 90): ForecastInput => {
  const units = new Map<string, number>(), takings = new Map<string, number>()
  for (let n = back; n >= 0; n--) { const d = addDaysYmd(today, -n); if (dow(d) === 0) continue; takings.set(d, 1000); units.set(d, sell(d)) }
  return { units, shop: takings, today, holiday: () => false, ...o }
}
describe('M140 a forecast for one item', () => {
  it('a Saturday is forecast from Saturdays, and the last four are shown', () => {
    const f = forecastItem(shop(), '2026-12-19', 1)
    expect(f).toMatchObject({ ok: true, qty: 30, last_four: [{ date: '2026-12-12', qty: 30 }, { qty: 30 }, { qty: 30 }, { qty: 30 }] })
    expect(forecastWords(f, 1, '2026-12-19')).toMatchObject({ expect: 'Expect about 30', before: 'Last four Saturdays: 30, 30, 30, 30' })
  })
  it('a week is five days, a Saturday and a day it is shut', () => expect(forecastItem(shop(), '2026-12-17', 7)).toMatchObject({ ok: true, qty: 80 }))
  it('the test only ever uses what came before each day', () => {
    // It jumps to 20 a day today minus 7: a forecast that peeked would be right about it.
    const i = shop({}, d => (d >= addDaysYmd(today, -7) ? 20 : 10)), a = accuracyOf(i)!
    expect(a.days).toBeGreaterThanOrEqual(23); expect(a.off_by).toBeGreaterThan(1.5)
    expect(forecastDay(i, '2026-12-10', '2026-12-10')!.qty).toBeLessThan(11.5)
  })
  it('cut the later days out of the books and every tested day comes out the same', () => {
    const i = shop({}, d => (d >= addDaysYmd(today, -12) ? 25 : 10 + (Number(d.slice(8)) % 4))), cut = (d: string): ForecastInput => ({ ...i, units: new Map([...i.units].filter(([x]) => x < d)), shop: new Map([...i.shop].filter(([x]) => x < d)) })
    for (const d of ['2026-12-05', '2026-12-10', '2026-12-14']) for (const ahead of [0, 21]) expect(forecastDay(i, addDaysYmd(d, ahead), d)).toEqual(forecastDay(cut(d), addDaysYmd(d, ahead), d))
    const days = [...i.shop.keys()].filter(d => d < today).sort().slice(-28), off = days.reduce((t, d) => t + Math.abs(forecastDay(cut(d), d, d)!.qty - i.units.get(d)!), 0) / 28
    expect(accuracyOf(i)!.off_by).toBe(Math.round(off * 10) / 10)
  })
  it('a steady item is never out', () => expect(accuracyOf(shop())).toMatchObject({ off_by: 0, last_week_off_by: 0 }))
  it('new, or hardly ever sold: not enough sales yet, never a number', () => {
    expect(forecastItem(shop({}, undefined, 20), '2026-12-17', 1)).toMatchObject({ ok: false, why: 'Not enough sales yet' })
    expect(forecastItem(shop({}, d => (d === '2026-11-02' ? 2 : 0)), '2026-12-17', 1)).toMatchObject({ ok: false })
  })
  it('growth is followed, and capped', () => {
    const f = forecastItem(shop({}, d => (d >= addDaysYmd(today, -14) ? 40 : 10)), '2026-12-17', 1)
    expect(f.ok && f.trend_pct).toBe(25)
  })
  it('a public holiday: by past ones, or said to be a guess; and it is never counted as a usual day', () => {
    const quiet = shop({ holiday: d => d === '2026-12-18' || d === '2026-11-03' }); quiet.shop.set('2026-11-03', 500)
    expect(forecastDay(quiet, '2026-12-18', today)).toMatchObject({ qty: 5, holiday: 'adjusted' })
    expect(forecastDay(shop({ holiday: d => d === '2026-12-18' }), '2026-12-18', today)).toMatchObject({ qty: 10, holiday: 'no_past' })
    const spike = shop({ holiday: d => d === '2026-12-10' }, d => (d === '2026-12-10' ? 500 : 10))
    expect(forecastDay(spike, '2026-12-17', today)!.qty).toBeLessThan(13)
  })
  it('weather counts only where it is stored for the day and for enough days like it', () => {
    const hot = ['2026-12-10', '2026-11-26', '2026-11-12'], i = shop({ temps: new Map([['2026-12-17', 35], ...hot.map(d => [d, 34] as [string, number])]) }, d => (hot.includes(d) ? 20 : 10))
    expect(forecastDay(i, '2026-12-17', today)).toMatchObject({ weather: true }); expect(forecastDay(i, '2026-12-17', today)!.qty).toBeGreaterThan(18)
    expect(forecastDay({ ...i, temps: new Map([['2026-12-17', 35]]) }, '2026-12-17', today)).toMatchObject({ weather: false })
  })
})
