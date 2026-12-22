import { describe, expect, it } from 'vitest'
import { isFigureComparison, isPleasantry } from './run-turn'

// ASK-LOOK-1 — the founder's own two turns, 23 Dec 2026, plus controls.
describe('only a pleasantry is answered without the business records', () => {
  for (const m of ['hi', 'thanks, that helps', 'Good morning!', 'ok cool', 'how are you?', 'haha love it'])
    it(`pleasantry: ${m}`, () => expect(isPleasantry(m)).toBe(true))
  for (const m of ["I've confirmed Sip's holiday trading hours", "I'm asking every customer for SMS consent at the till",
    "ok I've changed my trading hours", 'thanks, now update my staff', 'We shut early yesterday', 'Morning, we are out of oat milk'])
    it(`needs the records: ${m}`, () => expect(isPleasantry(m)).toBe(false))
})
describe('two of the owner\'s own figures side by side is a lookup, not a council', () => {
  for (const m of ['How does today compare to my average?', 'compare this week to last week', 'coffee sales vs last month', 'Is today up or down on last Tuesday?'])
    it(`lookup: ${m}`, () => expect(isFigureComparison(m)).toBe(true))
  for (const m of ['Why is today down compared to last week?', 'How do I compare to other cafes on average?', 'Should I compare suppliers?', 'What did I take today?', 'compare my growth plan with last year'])
    it(`unchanged: ${m}`, () => expect(isFigureComparison(m)).toBe(false))
})
