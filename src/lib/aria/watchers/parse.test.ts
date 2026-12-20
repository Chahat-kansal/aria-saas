import { describe, it, expect } from 'vitest'
import { parseWatchRequest, pickProduct, belowPar } from './parse'

describe('OTHER-AI-45 P2 — watchers from chat', () => {
  it.each([
    ['When oat milk drops below par, tell me', { kind: 'stock_below', term: 'oat milk', threshold: 'par' }],
    ['Tell me when the oat milk is under 5', { kind: 'stock_below', term: 'oat milk', threshold: 5 }],
    ['text me if almond milk goes below the reorder level', { kind: 'stock_below', term: 'almond milk', threshold: 'par' }],
    ['Let me know if voids go over 5 today', { kind: 'voids_above', threshold: 5, period_hours: 24 }],
    ['alert me when voids get above 3 in an hour', { kind: 'voids_above', threshold: 3, period_hours: 1 }],
  ])('%s', (m, want) => expect(parseWatchRequest(m)).toEqual(want))

  it.each([
    'Is oat milk below par?',
    'How many voids today?',
    'Tell me about oat milk',
    'When does oat milk usually drop below par?',
    'Tell me when sales drop below 500',
  ])('control — %s is not a watcher', m => expect(parseWatchRequest(m)).toBeNull())

  it('picks the exact product, asks when ambiguous', () => {
    expect(pickProduct([{ name: 'Oat milk' }, { name: 'Oat milk 2L' }], 'oat milk').pick?.name).toBe('Oat milk')
    expect(pickProduct([{ name: 'Oat milk 1L' }, { name: 'Oat milk 2L' }], 'oat milk').ambiguous).toHaveLength(2)
  })
  it('below par uses the product\'s own par; no par is unknown, never "low"', () => {
    expect(belowPar({ stock_quantity: 3, reorder_point: 6, low_stock_threshold: 2 })).toBe(true)
    expect(belowPar({ stock_quantity: 3, reorder_point: 0, low_stock_threshold: 2 })).toBe(false)
    expect(belowPar({ stock_quantity: 3, reorder_point: null, low_stock_threshold: null })).toBeNull()
  })
})
