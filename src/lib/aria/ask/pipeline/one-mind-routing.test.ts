import { describe, it, expect, vi, beforeEach } from 'vitest'
/** MIND-1 — where the founder's own questions go with one mind on. Both classifiers are pinned to the verdicts that misrouted them. */
const v = vi.hoisted(() => ({ type: 'question', aria: 'analytical' }))
vi.mock('@/lib/aria/ask/intent', () => ({
  classifyIntent: async () => ({ type: v.type, complexity: 'complex', confidence: 'high' }),
  detectOutputFormat: () => ({ wants_download: false, wants_chart: false, wants_table: false, wants_comparison: false }),
}))
vi.mock('@/lib/aria/ask/aria-intent', () => ({ classifyAriaIntent: async () => ({ intent_type: v.aria, comparison_period: null, routing_reason: 'r' }) }))
const { understand, decide } = await import('./run-turn')

const lanes = async (message: string, extra: Record<string, unknown> = {}) => {
  const input = { req: new Request('http://localhost/x', { method: 'POST' }), bid: 'b', userId: 'u', supabase: {}, message, conversationId: null, attachments: [], clientMessages: [], noticeRef: null, branchIntent: { mode: 'append' }, ...extra } as never
  return decide(await understand(input), input).map(c => c.name)
}
beforeEach(() => { delete process.env.ARIA_ONE_MIND; v.type = 'question'; v.aria = 'analytical' })

describe('MIND-1 routing', () => {
  it.each(['What should be our next product?', 'Which 5 items should I reorder first?', 'Any dead stock I should clear?', 'Should I hire another barista or change the roster?', "Why was last week quiet and what's the plan?"])('"%s" goes to the one mind', async q => {
    expect((await lanes(q))[0]).toBe('main')
  })
  it('a follow-up a classifier calls general keeps the business and the thread', async () => {
    v.type = 'general'; v.aria = 'general'
    expect(await lanes("I've confirmed Sip's holiday trading hours", { conversationId: 'c1' })).toEqual(['main'])
    expect(await lanes('What is the capital of France?')).toEqual(['main'])
  })
  it('a plain thank-you stays on the cheap lane', async () => {
    v.type = 'general'; v.aria = 'smalltalk'
    expect((await lanes('thanks'))[0]).toBe('general')
  })
  it('Think it through still opens the four advisers', async () => {
    expect(await lanes('What should be our next product?', { depth: 'think' })).toContain('council')
  })
  it('approving an order keeps its own confirm step', async () => {
    expect(await lanes('approve the oat milk order')).toContain('inventory_agent')
  })
  it('the off switch puts the old routes back', async () => {
    process.env.ARIA_ONE_MIND = 'off'
    expect(await lanes('Which 5 items should I reorder first?')).toContain('inventory_agent')
    expect(await lanes('What should be our next product?')).toContain('council')
  })
})
