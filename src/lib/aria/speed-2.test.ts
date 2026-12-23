import { describe, it, expect, vi, beforeEach } from 'vitest'

/** SPEED-2 — founder, 23 Dec 2026: "Aria is again taking too long to answer". 46 s for "How are we tracking this month?". */
const calls = vi.hoisted(() => ({ keys: [] as string[], prompts: [] as string[] }))
vi.mock('@/lib/supabase-lazy', () => ({
  makeLazyServiceRoleClient: () => ({
    from: (table: string) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const self: any = {}
      for (const m of ['select', 'eq', 'gte', 'gt', 'lte', 'lt', 'order', 'limit', 'neq', 'in', 'is', 'not', 'upsert', 'update', 'delete']) self[m] = () => self
      const run = async () => ({ data: table === 'aria_skills' ? [] : null, error: null })
      self.maybeSingle = run; self.single = run; self.insert = async () => ({ error: null })
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      self.then = (res: any, rej: any) => run().then(res, rej)
      return self
    },
  }),
}))
vi.mock('@/lib/ai/gateway', () => ({ callModel: async (p: { agentKey: string; userPrompt: string }) => {
  calls.keys.push(p.agentKey); calls.prompts.push(p.userPrompt)
  const raw = p.agentKey === 'council_synthesis'
    ? JSON.stringify({ final_briefing: 'This month is $1,200.00 so far.', ask_blocks: [
      { type: 'brain_readouts', items: [{ role: 'growth', text: "Christmas Eve is tomorrow. If you're open, this is a $500–800 window." }] },
      { type: 'text', content: 'You took $1,200.00 this month.' },
      { type: 'action_list', items: [{ title: 'Adjust prep', sub: 'Expect 20–40% fewer walk-ins.' }] },
    ] })
    : JSON.stringify({ observations: ['a'], recommendations: ['b'], confidence: 'high' })
  return { raw, truncation: { hitCeiling: false, stopReason: 'end_turn', outputTokens: 10 }, success: true }
} }))
vi.mock('./health-signals', async orig => ({ ...(await orig<typeof import('./health-signals')>()), computeHealthSignals: async () => null }))
vi.mock('./data-quality', () => ({ assessDataQuality: async () => ({ overall_score: 90, hedge_level: 'none', missing_critical: [] }), FALLBACK_QUALITY: { overall_score: 0, hedge_level: 'heavy', missing_critical: [] } }))
vi.mock('./memory/recall', () => ({ recallMemories: async () => [], formatMemoriesForPrompt: () => '', fetchRecentSummaries: async () => [], formatSummariesForPrompt: () => '' }))
vi.mock('./context-brain', () => ({ runContextBrain: async () => null }))
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Melbourne' }))
vi.mock('./log-ai-call', () => ({ logAICallSafe: async () => true }))

const { runAriaCouncil } = await import('./answer-council')
const { gatherAdvisors, isStatusQuestion, periodAsked } = await import('./council-advisors')
const { groundBlocks, cleanSentences } = await import('./block-grounding')

const CTX = JSON.stringify({ available_ground_truth: { _anchor_values: [1200] } })
beforeEach(() => { calls.keys.length = 0; calls.prompts.length = 0; vi.spyOn(console, 'log').mockImplementation(() => {}); vi.spyOn(console, 'error').mockImplementation(() => {}) })

describe('SPEED-2 — which questions need the advisers', () => {
  it('a plain "how are we going" does not; anything asking for a judgement does', () => {
    for (const q of ['How are we tracking this month?', 'how am I going?', "How's my week", 'How did we do last month?', 'how is the shop', 'How is everything going?']) expect(isStatusQuestion(q), q).toBe(true)
    for (const q of ['How is my business doing this week and what should I do next?', 'How are we tracking versus last year?', 'should I raise my coffee prices?', 'How can we improve this month?', 'What should I set up first?', 'health check', 'How are my sales and why are they down?', 'What time do we close?']) expect(isStatusQuestion(q), q).toBe(false)
  })
  it('a status question makes one AI call, and is told so', async () => {
    const out = await runAriaCouncil(CTX, 'b1', 'ask_aria', 'How are we tracking this month?', { status: true })
    expect(calls.keys).toEqual(['council_synthesis'])
    expect(calls.prompts[0]).toContain('THIS IS A STATUS QUESTION')
    expect(calls.prompts[0]).not.toContain('NOT AVAILABLE')
    expect(out?.final_briefing).toContain('$1,200.00')
    expect(out?.advisors_lost).toEqual([])
  })
  it('without the flag all four are still asked', async () => {
    await runAriaCouncil(CTX, 'b1', 'ask_aria', 'How are we tracking this month?')
    expect(calls.keys.sort()).toEqual(['council_context', 'council_growth', 'council_risk', 'council_strategy', 'council_synthesis'])
  })
})

describe('SPEED-2 — one hung adviser does not hold up the answer', () => {
  const after = (ms: number, succeeded = true) => new Promise<{ succeeded: boolean; ms: number }>(r => setTimeout(() => r({ succeeded, ms }), ms))
  const gone = () => ({ succeeded: false, ms: -1 })
  it('leaves shortly after three are in, and marks the fourth missing', async () => {
    const t = Date.now()
    const r = await gatherAdvisors([after(5), after(10), after(3000), after(15)], gone, 3, 40)
    expect(Date.now() - t).toBeLessThan(1500)
    expect(r.map(x => x.ms)).toEqual([5, 10, -1, 15])
  })
  it('keeps a slightly slow fourth, and never leaves early on failures', async () => {
    expect((await gatherAdvisors([after(5), after(5), after(5), after(30)], gone, 3, 400)).map(x => x.ms)).toEqual([5, 5, 5, 30])
    expect((await gatherAdvisors([after(5, false), after(5), after(5), after(120)], gone, 3, 10)).map(x => x.ms)).toEqual([5, 5, 5, 120])
  })
})

describe('SPEED-2 — the answer is about the period asked, and the cards carry no made-up numbers', () => {
  it('"this month" is the month so far against the same days last month', () => {
    expect(periodAsked('How are we tracking this month?', null)).toBe('last_month')
    expect(periodAsked('sales month to date', null)).toBe('last_month')
    expect(periodAsked('How is my week?', null)).toBe(null)
    expect(periodAsked('What will this month and next month look like?', null)).toBe(null)
    expect(periodAsked('How are we tracking this month?', 'last_year')).toBe('last_year')
  })
  it('the invented window and walk-in figures are gone, the rest of each card stays', async () => {
    const out = await runAriaCouncil(CTX, 'b1', 'ask_aria', 'How are we tracking this month?', { status: true })
    const s = JSON.stringify(out?.ask_blocks)
    expect(s).not.toMatch(/500|800|20–40/)
    expect(s).toContain('Christmas Eve is tomorrow.')
    expect(s).toContain('$1,200.00')
    expect(s).toContain('Adjust prep')
  })
  it('keeps the weather, a discount and real figures; drops a card left empty', () => {
    expect(cleanSentences('Rain is 100% likely tomorrow. Offer 10% off.', [])).toBe('Rain is 100% likely tomorrow. Offer 10% off.')
    expect(cleanSentences('You took $1,200.', [1200])).toBe('You took $1,200.')
    expect(groundBlocks([{ type: 'text', content: 'You could make $900 more.' }] as never, [1200])).toEqual([])
  })
})
