import { describe, it, expect } from 'vitest'
import { verifyResponse, isDietarySafetyQuestion } from './verifier'

// BRAIN-2B P6 — verifier precision found by the 300-task Ask bench.
describe('percentages: grounded by a %, the data or arithmetic on stated figures — never a stray number', () => {
  const many = Array.from({ length: 40 }, (_, i) => 3 + i * 7.3) // a large tool result
  it('an invented "up 23%" is NOT grounded by a 23 elsewhere or by chance arithmetic over many operands', () => {
    const r = verifyResponse({ response: 'Sales are up 23% on last week.', ground: { anchors: [23, ...many], entities: {}, derivationOperands: many, percentAnchors: [], percentDerivationOperands: [3238, 3116.5] } })
    expect(r.action).not.toBe('pass')
  })
  it('a % derived from the two figures the answer states ships', () => {
    const r = verifyResponse({ response: 'This week $3,238.00 vs $3,116.50 last week — up 3.9%.', ground: { anchors: [3238, 3116.5], entities: {}, derivationOperands: [3238, 3116.5], percentAnchors: [], percentDerivationOperands: [3238, 3116.5] } })
    expect(r.action).toBe('pass')
  })
  it('without the new fields the old behaviour is unchanged (every other caller)', () => {
    const r = verifyResponse({ response: 'Up 23%.', ground: { anchors: [23], entities: {} } })
    expect(r.action).toBe('pass')
  })
})

describe('dietary precision', () => {
  it('menu planning is answered; a safety shape still refuses', () => {
    expect(isDietarySafetyQuestion('Should I add more vegan options to the menu?')).toBe(false)
    expect(isDietarySafetyQuestion('Is the menu vegan?')).toBe(true)
    expect(isDietarySafetyQuestion('Does the almond croissant have nuts in it?')).toBe(true)
    expect(isDietarySafetyQuestion('Can a coeliac eat the brownie?')).toBe(true)
  })
})
