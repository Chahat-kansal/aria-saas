/** BEAT-THEM-2 — start small, go lower only when it does not sell, never lower than the item may go. */
import { expect, it } from 'vitest'
import { ladder, nextStep, type Now } from './markdown-steps'
const s = (o: Partial<Now>): Now => ({ minute: 14 * 60, close: 18 * 60, left: 10, usual: 4, usualDays: 6, mark: null, since: 0, most: 50, rule: 16 * 60, ...o }), on = (pct: number, minute: number) => ({ product_id: 'p', date: 'd', pct, minute })
it('a third, two thirds, all', () => { expect(ladder(50)).toEqual([15, 35, 50]); expect(ladder(20)).toEqual([10, 15, 20]); expect(ladder(7)).toEqual([7]); expect(ladder(0)).toEqual([]) })
it('enough usually sells: leave it', () => expect(nextStep(s({ usual: 12 }))).toMatchObject({ do: 'leave', pct: 0 }))
it('too many left: start small, before the shop’s own rule', () => expect(nextStep(s({}))).toMatchObject({ do: 'start', pct: 15, why: expect.stringContaining('About 4 usually sell') }))
it('not six hours before closing, and no small steps in the last hour', () => { expect(nextStep(s({ minute: 12 * 60 }))).toMatchObject({ do: 'leave', again: 13 * 60 }); expect(nextStep(s({ minute: 17 * 60 + 15 }))).toMatchObject({ do: 'start', pct: 50 }) })
it('give it time; enough; not enough; as low as it goes', () => {
  expect(nextStep(s({ mark: on(15, 14 * 60 - 20) }))).toMatchObject({ do: 'keep', pct: 15, again: 14 * 60 + 25 }); expect(nextStep(s({ minute: 15 * 60, mark: on(15, 14 * 60), since: 4 }))).toMatchObject({ do: 'keep', pct: 15 })
  expect(nextStep(s({ minute: 15 * 60, mark: on(15, 14 * 60), since: 1 }))).toMatchObject({ do: 'deepen', pct: 35, why: expect.stringContaining('7 would still be here at 6:00 pm') }); expect(nextStep(s({ minute: 17 * 60 + 30, mark: on(15, 14 * 60), since: 1 }))).toMatchObject({ do: 'deepen', pct: 50 }); expect(nextStep(s({ minute: 16 * 60, mark: on(50, 15 * 60), since: 1 }))).toMatchObject({ do: 'end', pct: 50 })
})
it('never under the floor', () => { for (let m = 0; m < 24; m++) for (const mark of [null, on(10, 700), on(20, 700)]) { const r = nextStep(s({ minute: 780 + m * 12, most: 20, mark, since: 0 })); if (r) expect(r.pct).toBeLessThanOrEqual(20) } })
it('too few weekdays: wait for the rule, then the rule speaks; closed, sold out or no hours: nothing', () => { expect(nextStep(s({ usualDays: 2 }))).toMatchObject({ do: 'rule', pct: 0, again: 960 }); expect(nextStep(s({ usual: null, minute: 16 * 60 }))).toBeNull(); for (const o of [{ close: null }, { left: 0 }, { minute: 18 * 60 }, { most: 0 }]) expect(nextStep(s(o))).toBeNull() })
