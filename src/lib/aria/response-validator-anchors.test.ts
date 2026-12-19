import { describe, it, expect, vi } from 'vitest'

/**
 * BRAIN-SUBSTRATE-A P4 — Check 6 reads the council's anchor JSON as numbers, not as prose.
 * Drives the REAL validateAndHeal on the council path with the string answer-council.ts actually
 * sends (`JSON.stringify(_anchor_values)`). Before the fix a fully grounded answer was stripped.
 */
vi.mock('@anthropic-ai/sdk', () => ({ default: class { messages = { create: async () => { throw new Error('no model in this test') } } } }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: () => ({ insert: async () => ({ error: null }) }) } }))
vi.mock('@/lib/aria-tools', () => ({ ARIA_POS_TOOLS: [], executePOSTool: async () => ({}) }))
vi.mock('@/lib/aria/providers/anthropic', () => ({ callAnthropicWithTools: async () => ({ success: false, raw: '', tool_calls: [] }) }))

const { anchorNumbersFrom, extractNumbers, validateAndHeal, NOTHING_VERIFIED_TEXT } = await import('./response-validator')

const ANCHORS = [954, 4446.9, 209.97, 863.2, 34, 12, 68]

describe('anchorNumbersFrom — a JSON anchor array is read as its numbers', () => {
  it('the shape answer-council.ts sends comes back intact', () => {
    expect(anchorNumbersFrom(JSON.stringify(ANCHORS))).toEqual(ANCHORS)
  })
  it('records why it exists: extractNumbers merges array neighbours', () => {
    expect(extractNumbers(JSON.stringify(ANCHORS))).toEqual([9544446.9, 209.97, 863.2, 341268])
  })
  it('three-digit neighbours are not read as one thousands-grouped number', () => {
    expect(anchorNumbersFrom('[100,200,300]')).toEqual([100, 200, 300])
  })
  it('prose and non-JSON still go through extractNumbers, unchanged', () => {
    expect(anchorNumbersFrom('takings $1,240.50 and 34 sales')).toEqual(extractNumbers('takings $1,240.50 and 34 sales'))
    expect(anchorNumbersFrom('[not json')).toEqual(extractNumbers('[not json'))
  })
})

describe('validateAndHeal council Check 6 — grounded figures survive, invented ones do not', () => {
  const run = (raw: string) => validateAndHeal({
    userMessage: 'How did today go?', blocks: [], rawResponse: raw, pipelinePath: 'council', businessId: 'b', toolsUsed: 1,
    groundTruth: JSON.stringify({ available_ground_truth: { _anchor_values: ANCHORS } }),
    groundTruthAnchors: JSON.stringify(ANCHORS),
  })

  it('a fully grounded answer is delivered untouched', async () => {
    const r = await run("Today's takings are $954.00 across 34 sales.")
    expect(r.healedText ?? "Today's takings are $954.00 across 34 sales.").toBe("Today's takings are $954.00 across 34 sales.")
  })

  it('an invented figure beside a grounded one: only the invented sentence goes', async () => {
    const r = await run("Today's takings are $954.00. You are at 0.4% of your $999,999 target.")
    expect(r.healedText).toMatch(/^Today's takings are \$954\.00\./)
    expect(r.healedText).not.toMatch(/999,999/)
  })

  it('ASK-QUALITY-2 P4 — every sentence stripped: the plain "nothing verified" answer, no "confirmed numbers above" tail', async () => {
    const r = await run('Sales are up 18% on last week. Your average ticket rose to $14.20.')
    expect(r.healedText).toBe(NOTHING_VERIFIED_TEXT)
    expect(r.healedText).not.toMatch(/confirmed numbers above/)
    expect(NOTHING_VERIFIED_TEXT).not.toMatch(/\d/) // states no figure of its own
  })

  it('ASK-QUALITY-2 P4 — a PARTIAL strip keeps the existing tail (it points at real figures)', async () => {
    const r = await run("Today's takings are $954.00. Sales are up 18% on last week.")
    expect(r.healedText).toMatch(/\$954\.00.*confirmed numbers above/)
  })
})
