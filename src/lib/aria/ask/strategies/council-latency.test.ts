import { describe, it, expect, vi, beforeEach } from 'vitest'

// MIND-1 (24 Dec 2026): this file pins the lanes as they are with one mind OFF, which stays a supported switch and is
// still how "Think it through" runs. The routes with it ON are pinned in src/lib/aria/ask/pipeline/one-mind-routing.test.ts.
process.env.ARIA_ONE_MIND = 'off'


/**
 * ASK-LATENCY-1 item 2 — THE COUNCIL LANE'S PRE-ADVISOR READS OVERLAP, AND HEALTH SIGNALS ARE
 * COMPUTED ONCE PER TURN.
 *
 * Drives the REAL `councilStrategy`. `getBusinessContext` takes 30 ms; the eighteen ground-truth
 * reads record when they start. Before this sprint they could not start until the context had
 * returned (they sat in the `try` after it), and `computeHealthSignals()` ran once here and again
 * inside `runAriaCouncil()`.
 */

const events: string[] = []
const tick = (ms: number) => new Promise(r => setTimeout(r, ms))

const getBusinessContext = vi.fn(async () => {
  events.push('ctx:start'); await tick(30); events.push('ctx:end')
  return JSON.stringify({ business_name: 'Sip Cafe', revenue_today: 22.5, revenue_week: 310.5, customers: 240, outlets: 1 })
})
const runAriaCouncil = vi.fn()
const HEALTH = { _anchor_numbers: [1], pos_health: { status: 'OK' }, day_of_week_context: {}, weather_context: { available: false } }
const computeHealthSignals = vi.fn(async (..._a: unknown[]) => HEALTH)

vi.mock('@/lib/aria/get-business-context', () => ({ getBusinessContext: () => getBusinessContext() }))
vi.mock('@/lib/aria/ask/facts-packet', () => ({ buildFactsPacket: async () => ({ facts: [] }) }))
vi.mock('@/lib/aria/answer-council', () => ({ runAriaCouncil: (...a: unknown[]) => runAriaCouncil(...a) as unknown }))
vi.mock('@/lib/aria/log-ai-call', () => ({ logAICallSafe: async () => true }))
vi.mock('../pipeline/turn-persistence', () => ({ upsertConversation: async () => 'conv-1', provenanceTail: () => [] }))
vi.mock('@/lib/aria/health-signals', () => ({ computeHealthSignals: (...a: unknown[]) => computeHealthSignals(...a) as unknown }))
vi.mock('@/lib/aria/goal-context', () => ({ computeGoalContext: async () => null }))
vi.mock('@/lib/aria/open-loops', () => ({ getOpenLoops: async () => [] }))
vi.mock('@/lib/aria/benchmark-context', () => ({ computeBenchmarkContext: async () => null }))
vi.mock('@/lib/aria/hypothesis-context', () => ({ computeHypothesisContext: async () => null }))
vi.mock('@/lib/aria/memory/extract', () => ({ extractAndStoreMemories: async () => {} }))
vi.mock('@/lib/aria/memory/summarize', () => ({ summariseConversation: async () => {} }))
vi.mock('@/lib/aria/response-validator', () => ({
  validateAndHeal: async (args: { text: string }) => ({ text: args.text, healed: false, healReason: null, blocks: null }),
}))
vi.mock('@/lib/supabase-admin', () => {
  const make = (table: string) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const self: any = {}
    for (const m of ['select', 'eq', 'gte', 'lte', 'lt', 'order', 'limit', 'ilike', 'neq', 'is', 'not']) self[m] = () => self
    const payload = { data: [{ total_amount: 10, created_at: new Date().toISOString(), sale_id: 's1', total_spent: 5 }], count: 3, error: null }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    self.then = (res: any, rej: any) => { events.push('gt:' + table); return Promise.resolve(payload).then(res, rej) }
    self.maybeSingle = async () => { events.push('gt:' + table); return payload }
    return self
  }
  return { supabaseAdmin: { from: (t: string) => make(t) } }
})

const lifecycle = vi.fn(async (..._a: unknown[]) => ({ stage: 'trading', next_steps: [], days_since_created: 300 }) as unknown)
vi.mock('@/lib/aria/business-lifecycle', () => ({ getBusinessLifecycle: (...a: unknown[]) => lifecycle(...a) }))
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Sydney' }))

const { councilStrategy, SETUP_OVERVIEW_RE, setupCoachProvenance } = await import('./answer-council')
const { segmentFigures, answerSurfaceInput } = await import('@/lib/aria/figure-provenance')

const ARGS = () => ({
  input: {
    req: new Request('http://localhost/api/aria/ask', { method: 'POST' }),
    bid: 'b1', userId: 'u1', supabase: {} as never,
    message: 'how is my business doing this week and what should I do next?', conversationId: null,
    attachments: [], clientMessages: [], noticeRef: null, branchIntent: { mode: 'append' as const },
  },
  understanding: {
    message: 'how is my business doing this week and what should I do next?',
    intent: { type: 'question', complexity: 'complex', confidence: 0.9 },
    ariaIntent: { intent_type: 'analytical' },
    outputFmt: {}, features: { isStrategicQuestion: true }, firedFeatures: [], hasAttachments: false, hasImages: false, hasConversation: false,
  },
  grounding: { kind: 'council' as const, bizCtx: '', augCtx: '', anchors: [], provenance: null, anchorSet: { figures: [], queries: [], emptyReason: 'n/a' } },
  strategy: { name: 'council' as const, reason: 'isStrategicQuestion', firedFeatures: [] },
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
}) as any

beforeEach(() => {
  events.length = 0
  computeHealthSignals.mockClear()
  runAriaCouncil.mockReset().mockResolvedValue({
    final_briefing: 'You are tracking steadily this week.',
    ask_followups: [], advisors_lost: [], ask_blocks: null, served_from_cache: false,
  })
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('ASK-LATENCY-1 item 2 — the council lane reads in parallel', () => {
  it('the ground-truth reads start BEFORE the business context returns', async () => {
    const r = await councilStrategy(ARGS())
    expect(r).not.toBeNull()
    const firstGt = events.findIndex(e => e.startsWith('gt:pos_sales'))
    expect(firstGt, 'ground-truth reads must have run').toBeGreaterThanOrEqual(0)
    expect(firstGt, 'and must not wait for getBusinessContext').toBeLessThan(events.indexOf('ctx:end'))
  })

  it('computes health signals ONCE and hands that value to the council', async () => {
    await councilStrategy(ARGS())
    expect(computeHealthSignals).toHaveBeenCalledTimes(1)
    const pre = runAriaCouncil.mock.calls[0]?.[4] as { healthSignals?: unknown } | undefined
    expect(pre?.healthSignals).toBe(HEALTH)
  })

  it('a failed health computation passes null, so the council computes its own (old behaviour)', async () => {
    computeHealthSignals.mockRejectedValueOnce(new Error('down'))
    await councilStrategy(ARGS())
    const pre = runAriaCouncil.mock.calls[0]?.[4] as { healthSignals?: unknown } | undefined
    expect(pre?.healthSignals).toBeNull()
  })
})

describe('ASK-LATENCY-1 item 3 — the council lane reports its steps', () => {
  it('emits reading, then weighing, and hands onStage to the council for the writing step', async () => {
    const stages: Array<[string, string | undefined]> = []
    const args = ARGS()
    args.input.onStage = (s: string, l?: string) => stages.push([s, l])
    await councilStrategy(args)
    expect(stages.map(s => s[0])).toEqual(['reading', 'weighing'])
    expect(stages.every(s => typeof s[1] === 'string' && s[1].length > 0)).toBe(true)
    const pre = runAriaCouncil.mock.calls[0]?.[4] as { onStage?: unknown } | undefined
    expect(pre?.onStage).toBe(args.input.onStage)
  })
})

describe('ASK-LATENCY-1 item 4 — a setup-stage business gets the setup coach, not the council', () => {
  const SETUP = {
    stage: 'setup', days_since_created: 3,
    next_steps: [
      { key: 'add_products', label: 'Add your products', why: 'Aria can only track sales for products it knows about.', href: '/pos/products', done: false },
      { key: 'first_sale', label: 'Ring up your first sale', why: 'Your first completed sale turns on revenue.', href: '/pos/terminal', done: false },
    ],
    // FIX-ROUND-4A P4 — the real BusinessLifecycle always carries setup_steps (all steps, done flags
    // included); the period answer reads it for "N of M steps done". The fixture now has it too.
    setup_steps: [
      { key: 'add_products', label: 'Add your products', why: 'Aria can only track sales for products it knows about.', href: '/pos/products', done: false },
      { key: 'first_sale', label: 'Ring up your first sale', why: 'Your first completed sale turns on revenue.', href: '/pos/terminal', done: false },
    ],
  }

  it('answers an overview question with no model call, no context build, and the real pages', async () => {
    lifecycle.mockResolvedValueOnce(SETUP)
    getBusinessContext.mockClear()
    const r = await councilStrategy(ARGS())
    expect(runAriaCouncil).not.toHaveBeenCalled()
    expect(getBusinessContext).not.toHaveBeenCalled()
    const body = r?.body as Record<string, unknown>
    expect(body.served_by).toBe('setup_coach')
    expect(String(body.response)).toMatch(/hasn't recorded a sale in Aria yet/)
    expect(String(body.response)).toContain('(/pos/products)')
    expect(String(body.response)).not.toMatch(/undefined|null|\[DELIVERABLE/)
    // ASK-SETUP-FIX — this used to assert a lead + action_card blocks. Those blocks rendered the
    // answer a SECOND time under the markdown (live, 19 Dec), with the step links as raw
    // "[label](/href)" text. The answer now renders once: the response carries every step's real
    // page as a markdown link, and no block repeats it.
    expect(body.blocks).toEqual([])
    expect(String(body.response)).toContain('1. [Add your products](/pos/products)')
    expect(String(body.response)).toContain('2. [Ring up your first sale](/pos/terminal)')
  })

  it('ASK-SETUP-FIX bug 2 — the "$0" is traced to the lifecycle count, never flagged untraced', async () => {
    lifecycle.mockResolvedValueOnce({ ...SETUP, completed_sales_total: 0, counts_read_at: '2026-12-19T11:00:00.000Z' })
    const r = await councilStrategy(ARGS())
    const body = r?.body as Record<string, unknown>
    expect(String(body.response)).toContain('$0')
    const prov = body.provenance as { anchors: number[]; receipts?: Record<string, { source: string; computedAt: string; kind: 'money' | 'count' | 'percent' }> }
    expect(prov.anchors).toEqual([0])
    expect(prov.receipts?.['0']).toMatchObject({ source: expect.stringMatching(/^pos_sales · status completed/), computedAt: '2026-12-19T11:00:00.000Z', kind: 'money' })
    // What the /ax renderer does with it (markUntraced on, not streaming): every $ figure verified.
    const figs = segmentFigures(String(body.response), answerSurfaceInput(prov, false)).filter(s => s.kind === 'figure' && s.text.includes('$'))
    expect(figs.length).toBeGreaterThan(0)
    expect(figs.every(f => f.tier === 'verified' && !!f.receipt)).toBe(true)
  })

  it('setupCoachProvenance vouches only for a setup-stage $0', () => {
    expect(setupCoachProvenance({ stage: 'early', completed_sales_total: 3 }, 'a $0 day')).toBeNull()
    expect(setupCoachProvenance({ stage: 'setup', completed_sales_total: 2 }, 'a $0 day')).toBeNull()
    expect(setupCoachProvenance({ stage: 'setup', completed_sales_total: 0 }, 'Ring up your first sale.')).toBeNull()
    expect(setupCoachProvenance({ stage: 'setup', completed_sales_total: 0 }, 'a $0.50 day')).toBeNull()
    // No read time → the anchor and its label stand, but no receipt is invented.
    expect(setupCoachProvenance({ stage: 'setup', completed_sales_total: 0 }, 'a $0 day')).toEqual({ anchors: [0], anchorLabels: { '0': expect.any(String) } })
  })

  it('a TRADING business asking the same question still gets the council', async () => {
    getBusinessContext.mockClear()
    const r = await councilStrategy(ARGS())
    expect(runAriaCouncil).toHaveBeenCalledTimes(1)
    expect((r?.body as Record<string, unknown>).used_council).toBe(true)
  })

  it('a setup business asking a NON-overview strategic question still gets the council', async () => {
    lifecycle.mockResolvedValue(SETUP)
    const args = ARGS()
    args.input.message = 'should I raise my coffee prices?'
    await councilStrategy(args)
    expect(runAriaCouncil).toHaveBeenCalledTimes(1)
    lifecycle.mockReset().mockResolvedValue({ stage: 'trading', next_steps: [], days_since_created: 300 })
  })

  it('a failed lifecycle read falls through to the council — never a guessed stage', async () => {
    lifecycle.mockRejectedValueOnce(new Error('lifecycle read failed'))
    await councilStrategy(ARGS())
    expect(runAriaCouncil).toHaveBeenCalledTimes(1)
  })

  it('the overview matcher covers the founder\'s question and leaves pricing questions alone', () => {
    expect(SETUP_OVERVIEW_RE.test('How is my business doing this week and what should I do next?')).toBe(true)
    expect(SETUP_OVERVIEW_RE.test('how am I tracking')).toBe(true)
    expect(SETUP_OVERVIEW_RE.test('should I raise my coffee prices?')).toBe(false)
  })

  // FIX-ROUND-3A P5 — phone audit 2 N7: "How did I go this week?" ran the full council (~50 s) for a
  // business with no sales because it matched none of the overview phrasings.
  it('"How did I go this week?" is an overview question; "how did I go today?" is not (data lookup keeps its lane)', () => {
    expect(SETUP_OVERVIEW_RE.test('How did I go this week?')).toBe(true)
    expect(SETUP_OVERVIEW_RE.test('how did we do last month')).toBe(true)
    expect(SETUP_OVERVIEW_RE.test('How has my week been?')).toBe(true)
    expect(SETUP_OVERVIEW_RE.test('How did I go today?')).toBe(false)
  })

  it('a setup business asking "How did I go this week?" gets the setup coach, not five models', async () => {
    lifecycle.mockResolvedValue(SETUP)
    const args = ARGS()
    args.input.message = 'How did I go this week?'
    const r = await councilStrategy(args)
    expect(runAriaCouncil).not.toHaveBeenCalled()
    expect((r?.body as Record<string, unknown>).used_council).toBe(false)
    // FIX-ROUND-4A P4 (phone audit 3 T6) — and it answers the WEEK, then one step (not the Q1 checklist).
    const resp = String((r?.body as Record<string, unknown>).response)
    expect(resp).toMatch(/^\*\*This week:\*\* \$0 in takings/)
    expect(resp).not.toContain('Your next steps')
    lifecycle.mockReset().mockResolvedValue({ stage: 'trading', next_steps: [], days_since_created: 300 })
  })
})
