import { describe, it, expect, vi } from 'vitest'
import { addDaysYmd } from '@/lib/date-au'
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: {} }))
import { lineFor, linesFor, type Day, type Figures, type Yes } from './after-yes'
import { yesesFrom } from './after-yes-load'

const ON = '2026-12-01'
const yes = (x: Partial<Yes> = {}): Yes => ({ id: '1', from: 'decision', title: 'Latte to $5', on: ON, done: true, kind: 'price', product: { id: 'latte', name: 'Latte' }, cost: null, ...x })
const figures = (x: { today?: string; before?: number; after?: number; soldB?: number; soldA?: number } = {}): Figures => {
  const days = new Map<string, Day>(), sold = new Map<string, number>()
  for (let i = 1; i <= 20; i++) {
    if (i <= (x.before ?? 14)) { days.set(addDaysYmd(ON, -i), { revenue: 100, sales: 10 }); sold.set(addDaysYmd(ON, -i), x.soldB ?? 5) }
    if (i <= (x.after ?? 14)) { days.set(addDaysYmd(ON, i), { revenue: 90, sales: 9 }); sold.set(addDaysYmd(ON, i), x.soldA ?? 4) }
  }
  return { today: x.today ?? '2026-12-31', days, sold: new Map([['latte', sold]]) }
}
describe('V20 after the yes', () => {
  it('the 14 days each side, and the day of the yes in neither', () => {
    const f = figures(); f.sold.get('latte')!.set(ON, 999); f.days.set(ON, { revenue: 9999, sales: 99 })
    expect(lineFor(yes(), f, [])).toMatchObject({ measure: 'Latte sold in 14 days', before: '70', after: '56', state: 'known', read_on: '2026-12-16', note: null })
    expect(lineFor(yes({ product: null, kind: 'campaign' }), f, [])).toMatchObject({ measure: 'Takings in 14 days', before: '$1,400.00', after: '$1,260.00' })
  })
  it('the date is fixed: nothing is given before it', () => {
    expect(lineFor(yes(), figures({ today: '2026-12-15' }), [])).toMatchObject({ state: 'waiting', after: null, read_on: '2026-12-16' })
    expect(lineFor(yes(), figures({ today: '2026-12-16' }), []).state).toBe('known')
  })
  it('too few days, or too few sold, is cannot tell with the reason', () => {
    expect(lineFor(yes(), figures({ before: 3 }), [])).toMatchObject({ state: 'cannot_tell', before: null, note: expect.stringContaining('only 3 of the 14 days before') })
    expect(lineFor(yes(), figures({ after: 6 }), []).note).toContain('only 6 of the 14 days after')
    expect(lineFor(yes(), figures({ soldB: 1, soldA: 0 }), []).note).toContain('Only 14 were sold')
    expect(lineFor(yes({ product: null, kind: 'leave_request people' }), figures(), [])).toMatchObject({ state: 'cannot_tell', measure: null })
  })
  it('another yes in the same weeks is said', () => {
    const a = yes(), b = yes({ id: '2', on: '2026-12-05' })
    expect(linesFor([a, b], figures()).find(l => l.id === 'decision:1')!.note).toContain('1 other thing')
    expect(lineFor(a, figures(), [a, yes({ id: '3', product: { id: 'tea', name: null } })]).note).toBeNull()
  })
  it('a roster keeps its own before and after; a missing rate is unknown, not $0', () => {
    expect(lineFor(yes({ cost: { before: 120000, after: 110000, week: '2026-12-07' } }), figures(), [])).toMatchObject({ before: '$1,200.00', after: '$1,100.00' })
    expect(lineFor(yes({ cost: { before: null, after: 110000, week: null } }), figures(), [])).toMatchObject({ state: 'cannot_tell', before: null })
  })
  it('never words it as a cause or a saving', () => {
    const words = JSON.stringify([lineFor(yes(), figures(), []), lineFor(yes(), figures({ before: 1 }), []), linesFor([yes(), yes({ id: '2' })], figures())])
    expect(words).not.toMatch(/because of|caused|thanks to|saved|earned|led to|improved|boost/i)
  })
  it('reads all three records, and leaves out what changed nothing', () => {
    const y = yesesFrom({
      decisions: [{ id: 'd', title: 'New sign-in', kind: 'security_new_sign_in', status: 'approved', created_at: ON }, { id: 'e', title: 'Post', kind: 'reel_schedule', status: 'approved', approved_at: ON, created_at: ON, action_data: null }],
      agents: [{ id: 'g', agent_type: 'pricing', decision_data: { product_id: 'latte', product_name: 'Latte', suggested_price: 5 }, executed_at: ON, created_at: ON }],
      asks: [{ id: 'a', action_type: 'adjust_stock', after_state: { error: 'no' }, executed_at: ON }, { id: 'b', action_type: 'create_promotion', after_state: {}, entity_ids: ['p'], entity_type: 'pos_promotions', executed_at: ON }],
    }, s => s.slice(0, 10))
    expect(y.map(x => [x.id, x.title, x.done])).toEqual([['e', 'Post', false], ['g', 'Price of Latte to $5.00', true], ['b', 'Made an offer', true]])
  })
})
