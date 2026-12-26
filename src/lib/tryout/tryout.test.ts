import { describe, it, expect } from 'vitest'
import { best, fallingShort, nameProblem, normaliseTryOuts, plainNames, ready, resultOf, startPrice, toBeat, type Item, type TryOut } from './tryout'

const t: TryOut = {
  id: 't', product_id: 'p', status: 'running', colour: '#E4570B', start: '2027-02-01', end: '2027-02-14',
  was: { name: 'Orange Juice', line: '', price: 6 }, now: { name: 'Fresh Orange & Mint', line: '', price: 7.5 },
  cost: 2.4, extra: 0.35, gst: true, before: { units: 168, profit: 168 * (6 / 1.1 - 2.4), peers: 600 }, claims: [], approved_by: 'u', approved_at: '',
}
const item = (o: Partial<Item>): Item => ({ id: 'a', name: 'Orange Juice', description: null, category_id: 'c', price: 6, cost: 2.4, gst: true, image_url: null, units: 168, revenue: 1008, weeks: 4, ...o })

describe('try-out sums', () => {
  it('the line is the sales that make the same profit, after GST and the extra cost', () => {
    expect(toBeat(t)).toBe(64)
    expect(toBeat({ ...t, now: { ...t.now, price: 6 } })).toBe(95)
    expect(toBeat({ ...t, now: { ...t.now, price: 3 } })).toBeNull()
  })
  it('a price without GST is not divided by 1.1', () => expect(toBeat({ ...t, gst: false, before: { ...t.before, profit: 168 * 3.6 } })).toBe(64))
  it('the result allows for what the items beside it did', () => {
    const r = resultOf(t, { units: 78, revenue: 585 }, 282) // 300 expected, so 6% down
    expect(r).toMatchObject({ sold: 78, units: 79, expected: 241.19, profit: 317.32, diff: 76.13, verdict: 'paid', peers: -6 })
    expect(resultOf(t, { units: 78, revenue: 585 }, 300).expected).toBe(256.58)
  })
  it('a small gap is called too close, a big drop is called a loss', () => {
    expect(resultOf(t, { units: 65, revenue: 487.5 }, 300)).toMatchObject({ verdict: 'close', sure: 'no' })
    expect(resultOf(t, { units: 25, revenue: 187.5 }, 300)).toMatchObject({ verdict: 'lost', sure: 'fairly' })
  })
  it('too few sales beside it: no allowance is made, and that is said', () => expect(resultOf({ ...t, before: { ...t.before, peers: 10 } }, { units: 78, revenue: 585 }, 2)).toMatchObject({ peers: null, units: 84 }))
  it('warns early only when luck would not save it, and never in the first days', () => {
    expect(fallingShort(64, 10, 7)).toBe(true); expect(fallingShort(64, 28, 7)).toBe(false); expect(fallingShort(64, 0, 4)).toBe(false)
  })
})
describe('which item, and when there is not enough to learn from', () => {
  it('says why an item cannot be tried', () => {
    expect(ready(item({}), false)).toBe('ok'); expect(ready(item({ weeks: 1 }), false)).toBe('no_weeks'); expect(ready(item({ units: 12 }), false)).toBe('no_sales')
    expect(ready(item({ cost: null }), false)).toBe('no_cost'); expect(ready(item({ cost: 9 }), false)).toBe('cost_too_high'); expect(ready(item({}), true)).toBe('has_price_plan')
  })
  it('picks the steady seller that keeps less than its neighbours', () => {
    const got = best([item({}), item({ id: 'b', price: 9, cost: 2.5, units: 100 }), item({ id: 'c', category_id: 'x', price: 5, cost: 1, units: 900 })])
    expect(got).toMatchObject({ item: { id: 'a' }, less: true })
    expect(best([])).toBeNull()
  })
  it('starts the slider at a price already on the shelf beside it', () => { expect(startPrice(6, [9])).toBe(7.5); expect(startPrice(6, [6.5])).toBe(6.5); expect(startPrice(6, [])).toBe(6.5) })
})
describe('names a customer would say', () => {
  const facts = 'Orange Juice Fresh squeezed Mint Ice'
  it('keeps plain ones and drops slogans, long ones, diet words and things the shop never mentioned', () => {
    const got = plainNames([{ name: 'Fresh Orange & Mint', line: 'Squeezed orange over ice.', claims: ['The mint is real'] }, { name: 'Squeezed This Morning' }, { name: 'Sunday Orange' }, { name: 'Orange & Ginger' }, { name: 'Iced Orange', line: 'Best in town' }, { name: 'Vegan Orange' }, { name: 'A Very Long Fresh Orange Juice Name' }, { name: 'Iced Orange', line: 'Over ice.' }], 'Orange Juice', facts)
    expect(got.map(g => g.name)).toEqual(['Fresh Orange & Mint', 'Iced Orange'])
    expect(got[1].claims).toEqual(['Everything in the name and the words is true'])
  })
  it('the owner may call it what they like, except allergy and diet words', () => {
    expect(nameProblem('Squeezed This Morning', 'Orange Juice', true)).toBeNull(); expect(nameProblem('Gluten free toast', 'Toast', true)).toMatch(/allergen/); expect(nameProblem(' ', 'Toast', true)).toBe('Type a name.')
  })
})
it('a stored row that cannot be read is dropped', () => expect(normaliseTryOuts({ list: [t, { id: 'x' }, null] }).list).toEqual([t]))
