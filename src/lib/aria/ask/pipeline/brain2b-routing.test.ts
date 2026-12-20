import { describe, it, expect } from 'vitest'
import { BUSINESS_INTENT_RE } from './run-turn'
import { STRONG_PRICE_MOVE, ACTION_SHAPE } from './features'
import { classifyInventoryIntent } from '@/lib/inventory/owner-agent'

// BRAIN-2B P5 — owner questions the bench found reaching the wrong lane. Each positive is a real owner
// phrasing; each control must keep its old lane.
describe('BUSINESS_INTENT_RE — owner questions about THIS business skip the context-free lane', () => {
  for (const m of ['When is my BAS due?', 'Is my super rate right?', 'What time do we close today?', 'Are we open on Christmas Day?',
    'Is Monday a public holiday?', 'How many days until Christmas?', 'Is this email from the ATO a scam?', 'how we going', 'Numbers?']) {
    it(`business: ${m}`, () => expect(BUSINESS_INTENT_RE.test(m)).toBe(true))
  }
  for (const m of ['What is GST in Australia?', 'Will it rain tomorrow?', 'Tell me a joke', 'What is the capital of France?', 'How do I boil an egg?']) {
    it(`control stays general: ${m}`, () => expect(BUSINESS_INTENT_RE.test(m)).toBe(false))
  }
})

describe('price-move and 2-for-1 requests are action requests', () => {
  it('matches the owner\'s phrasing', () => {
    expect(STRONG_PRICE_MOVE.test('Put all coffee prices up 5%')).toBe(true)
    expect(STRONG_PRICE_MOVE.test('bump the flat white up 50c')).toBe(true)
    expect(ACTION_SHAPE.test('Create a 2-for-1 on muffins this weekend')).toBe(true)
  })
  it('controls', () => {
    expect(STRONG_PRICE_MOVE.test('Why are my prices up on last year?')).toBe(false) // a question about prices, no move verb
    expect(STRONG_PRICE_MOVE.test('What did I take today?')).toBe(false)
  })
})

describe('inventory intent', () => {
  it("'What needs reordering?' is a reorder question", () => {
    expect(classifyInventoryIntent('What needs reordering?')).toBe('reorder_summary')
    expect(classifyInventoryIntent('What should I reorder?')).toBe('reorder_summary')
  })
})
