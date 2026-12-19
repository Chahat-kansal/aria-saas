import { describe, it, expect, vi, beforeEach } from 'vitest'

/**
 * FIX-SWEEP-A PHASE 4 — when planAction() returns null the planner lane DECLINES, so the next lane
 * answers the request. It used to reply "what type of promotion … and when should it start?" to every
 * failed plan, whatever the owner had asked for (a roster, a stock change, a price).
 */

const planAction = vi.fn()
const upsertConversation = vi.fn(async (..._a: unknown[]) => 'conv-1')
const pendingWrites: unknown[] = []

vi.mock('@/lib/aria/ask/action-planner', () => ({
  planAction: (...a: unknown[]) => planAction(...a) as unknown,
  isPlannableAction: () => true,
  PROPOSE_ONLY_ACTION_TYPES: new Set(['bulk_price_update', 'create_roster']),
}))
vi.mock('../pipeline/turn-persistence', () => ({
  buildPlanContext: async () => ({}),
  upsertConversation: (...a: unknown[]) => upsertConversation(...a) as unknown,
  provenanceTail: () => [],
}))
vi.mock('../pipeline/lane-day-counts', () => ({ checkLaneDayCounts: async (_l: string, _b: string, t: string) => ({ text: t, corrections: [] }) }))

const { actionPlannerStrategy } = await import('./action-planner')

const supabase = { from: () => ({ update: (v: unknown) => { pendingWrites.push(v); return { eq: () => ({ eq: async () => ({ error: null }) }) } } }) }
const args = (message: string) => ({
  input: { bid: 'b1', userId: 'u1', supabase, message, conversationId: null, clientMessages: [], branchIntent: { mode: 'append' } },
  understanding: { features: { planTrigger: true } },
  grounding: { kind: 'none', anchorSet: { figures: [], queries: [], emptyReason: 'x' } },
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
}) as any

beforeEach(() => { planAction.mockReset(); upsertConversation.mockClear(); pendingWrites.length = 0 })

describe('action_planner — no plan means the next lane answers', () => {
  it('declines (returns null), stores no reply and stages nothing', async () => {
    planAction.mockResolvedValueOnce(null)
    const res = await actionPlannerStrategy(args('make a roster for Friday with Sam on close'))
    expect(res).toBeNull()
    expect(upsertConversation).not.toHaveBeenCalled()
    expect(pendingWrites).toHaveLength(0)
  })

  it('CONTROL — a real plan still stages the approval card', async () => {
    planAction.mockResolvedValueOnce({ type: 'create_promotion', title: 'Create 10% off Friday', payload: {} })
    const res = await actionPlannerStrategy(args('create a 10% off promo for Friday'))
    expect(res).not.toBeNull()
    expect(JSON.stringify(res)).toContain('fork')
    expect(pendingWrites).toHaveLength(1)
  })
})
