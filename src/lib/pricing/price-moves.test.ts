import { describe, expect, it } from 'vitest'
import { addDaysYmd } from '@/lib/date-au'
import { addDecisionFacts, type DecisionSource } from '@/lib/artifacts/mini-app/decision-facts'
import type { ArtifactLedger } from '@/lib/artifacts/types'
import { TurnLedger } from '@/lib/aria/evidence/ledger'
import { moveWords, priceMoves, type SoldLine } from './price-moves'

const START = '2026-03-02', TODAY = '2026-09-01'
/** Each part: this many days at this price, selling this many a day. */
function shop(parts: Array<[days: number, price: number, qty: number]>, more: (day: string, n: number) => SoldLine[] = () => []) {
  const lines: SoldLine[] = [], open = new Map<string, number>(); let n = 0
  for (const [days, unit_price, quantity] of parts) for (let i = 0; i < days; i++, n++) { const date = addDaysYmd(START, n); open.set(date, 100); if (quantity) lines.push({ date, quantity, unit_price, odd: false }); lines.push(...more(date, n)) }
  return { lines, open }
}
const run = (s: ReturnType<typeof shop>) => priceMoves(s.lines, s.open, TODAY)

describe('M214 what past price changes did', () => {
  it('one change: what happened, and no claim about the next', () => {
    const m = run(shop([[28, 5, 20], [28, 5.5, 18]]))
    expect(m.moves).toEqual([{ on: addDaysYmd(START, 28), from: 5, to: 5.5, price_pct: 10, before: 20, after: 18, qty_pct: -10, weeks: 4, shop_pct: 0 }]); expect(m.per_pct).toBeNull()
    expect(moveWords(m, 5.5, 6)).toContain('too few to say')
  })
  it('three changes: the middle and both ends, never one number alone', () => {
    const m = run(shop([[28, 5, 20], [28, 5.5, 18], [28, 6.05, 17], [28, 6.66, 13.6]]))
    expect(m.moves).toHaveLength(3); expect(m.per_pct!.mid).toBeCloseTo(-1, 1); expect(m.per_pct!.low).toBeLessThan(m.per_pct!.mid)
    const w = moveWords(m, 6.66, 7.33); expect(w).toMatch(/3 past price changes.*10% less: between 20% less and [56]% less/); expect(moveWords(m, 6.66, 10)).toContain('bigger change than any')
  })
  it('a weekend special and a discounted line are not price changes', () => {
    expect(run(shop([[28, 5, 20], [3, 4, 30], [28, 5, 20]]))).toMatchObject({ moves: [], not_measured: 0 })
    expect(run(shop([[56, 5, 2]], (date, n) => (n > 27 ? [{ date, quantity: 9, unit_price: 3, odd: true }] : []))).moves).toHaveLength(0)
  })
  it('too little time, or too few sold, is not measured and is counted', () => {
    expect(run(shop([[28, 5, 20], [10, 5.5, 18]]))).toMatchObject({ moves: [], not_measured: 1 })
    expect(run(shop([[28, 5, 0.1], [28, 5.5, 0.1]]))).toMatchObject({ moves: [], not_measured: 1 })
    expect(moveWords(run(shop([[56, 5, 20]])), 5, 6)).toContain('cannot say')
  })
  it('days it was open and sold none count as none', () => {
    const s = shop([[28, 5, 20], [28, 5.5, 20]]); s.lines = s.lines.filter((l, i) => i < 28 || i % 2 === 0); expect(run(s).moves[0].after).toBe(10)
  })
  it('the decision tool gets the measured figure, or a blank that says how many there were', () => {
    const facts = (moves: ReturnType<typeof run>) => { const l = { generated_at: 'x', figures: {}, unknown: [] } as unknown as ArtifactLedger, src: DecisionSource = { window: null, products: [{ id: 'p', name: 'Latte', category: null, price: 5, cost: null, cost_source: 'unknown', units: null, stock: [], per_case: null, moves }] }; addDecisionFacts(l, new TurnLedger('t'), 'should I raise the latte price', src); return l.figures.qty_change_latte! }
    expect(facts(run(shop([[28, 5, 20], [28, 5.5, 18]])))).toMatchObject({ value: null, label: expect.stringContaining('1 past price change measured, 3 needed') })
    expect(facts(run(shop([[28, 5, 20], [28, 5.5, 18], [28, 6.05, 17], [28, 6.66, 13.6]]))).value).toBeCloseTo(-1, 1)
  })
})
