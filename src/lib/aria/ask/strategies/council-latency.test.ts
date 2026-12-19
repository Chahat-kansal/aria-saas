import { describe, it, expect, vi, beforeEach } from 'vitest'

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

const { councilStrategy } = await import('./answer-council')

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
