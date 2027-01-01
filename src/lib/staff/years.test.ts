/** M150 — thanks to one person, and years here. */
import { describe, expect, it } from 'vitest'
import { yearsNow, type YearsPerson } from './years'
const p = (o: Partial<YearsPerson>): YearsPerson => ({ id: 'a', name: 'Ana', start_date: '2023-12-30', status: 'active', ...o })
describe('years here', () => {
  it('from the day, for a week, over New Year too', () => {
    const on = (today: string) => yearsNow([p({})], today).map(y => y.years)
    expect(['2026-12-29', '2026-12-30', '2027-01-05', '2027-01-06'].map(on)).toEqual([[], [3], [3], []]); expect(on('2023-12-30')).toEqual([])
  })
  it('says nothing for somebody who switched it off, left, or has no date', () => {
    for (const o of [{ custom_fields: { years: { off: true } } }, { status: 'terminated' }, { end_date: '2026-12-01' }, { start_date: null }, { start_date: 'soon' }]) expect(yearsNow([p(o)], '2026-12-30')).toEqual([])
    expect(yearsNow([p({ custom_fields: { years: { off: false } } })], '2026-12-30')).toHaveLength(1)
  })
  it('29 February is kept on the 28th in other years', () => { expect(yearsNow([p({ start_date: '2024-02-29' })], '2027-02-28')[0]).toMatchObject({ years: 3, on: '2027-02-28' }); expect(yearsNow([p({ start_date: '2024-02-29' })], '2028-02-29')[0]).toMatchObject({ on: '2028-02-29' }) })
  it('newest first, and never by how long', () => { expect(yearsNow([p({ id: 'b', name: 'Bo', start_date: '2010-12-28' }), p({ start_date: '2025-12-30' })], '2026-12-30').map(y => y.name)).toEqual(['Ana', 'Bo']) })
})
