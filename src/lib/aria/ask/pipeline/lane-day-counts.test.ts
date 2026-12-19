import { describe, it, expect, vi, beforeEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * FIX-SWEEP-A PHASE 3 — the five lanes ASK-QUALITY-2 P2 left without a day-count check now run the
 * same reconcileDayCounts() the main lane and the council use, before the thread is saved.
 */

const tz = { value: 'Australia/Melbourne' as string, throws: false }
vi.mock('@/lib/aria/business-timezone', () => ({
  resolveBusinessTimezone: async () => { if (tz.throws) throw new Error('db down'); return tz.value },
}))

const callModel = vi.fn()
const upsertConversation = vi.fn(async (..._a: unknown[]) => 'conv-1')
vi.mock('@/lib/ai/gateway', () => ({ callModel: (...a: unknown[]) => callModel(...a) as unknown }))
vi.mock('@/lib/aria-tools', () => ({ ARIA_POS_TOOLS: [], executePOSTool: async () => ({}) }))
vi.mock('@/lib/aria/prompt/assemble', () => ({ assembleAriaPrompt: () => 'sp', groundingNotice: () => '' }))
vi.mock('./turn-persistence', async orig => ({
  ...(await orig<typeof import('./turn-persistence')>()),
  upsertConversation: (...a: unknown[]) => upsertConversation(...a) as unknown,
  loadAnswerHistory: async () => [],
}))
vi.mock('@/lib/aria/cost-guard', () => ({ trackSpend: async () => {} }))

const { checkLaneDayCounts } = await import('./lane-day-counts')
const { generalStrategy } = await import('../strategies/general')

// 20 Dec 2026, midday Melbourne → Christmas Day is 5 days away.
const AT = new Date('2026-12-20T01:00:00Z')

beforeEach(() => { tz.value = 'Australia/Melbourne'; tz.throws = false; vi.useRealTimers() })

describe('checkLaneDayCounts', () => {
  it('rewrites a wrong count next to a named trade date to the venue clock', async () => {
    const out = await checkLaneDayCounts('general', 'b1', 'Christmas is only 3 days away, so stock up.', AT)
    expect(out.text).toBe('Christmas is only 5 days away, so stock up.')
    expect(out.corrections).toEqual([{ name: 'Christmas Day', said: 3, fact: 5 }])
  })

  it('leaves a correct count, and text with no trade date, untouched', async () => {
    expect((await checkLaneDayCounts('general', 'b1', 'Christmas is 5 days away.', AT)).corrections).toEqual([])
    expect((await checkLaneDayCounts('general', 'b1', 'Order milk in 3 days.', AT)).text).toBe('Order milk in 3 days.')
  })

  it('a clock it cannot read leaves the text as it was — the turn is not failed', async () => {
    tz.throws = true
    const out = await checkLaneDayCounts('general', 'b1', 'Christmas is 3 days away.', AT)
    expect(out.text).toBe('Christmas is 3 days away.')
  })
})

describe('general lane — corrected before it is shown and stored', () => {
  it('ships and saves the venue-clock count', async () => {
    vi.useFakeTimers({ now: AT, toFake: ['Date'] })
    callModel.mockResolvedValueOnce({ raw: 'Christmas Day is 2 days away — plan your roster.', cost_cents: 0, tool_calls: [] })
    const res = await generalStrategy({
      input: { bid: 'b1', userId: 'u1', supabase: {}, message: 'how long till christmas', conversationId: null, clientMessages: [], branchIntent: { mode: 'append' } },
      understanding: { intent: { type: 'general' }, ariaIntent: { intent_type: 'general' }, features: {} },
      grounding: { kind: 'none', anchorSet: { figures: [], queries: [], emptyReason: 'x' } },
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any)
    const body = (res as unknown as { body: { response: string } }).body ?? (res as unknown as { response: string })
    expect(JSON.stringify(body)).toContain('Christmas Day is 5 days away')
    expect(String(upsertConversation.mock.calls.at(-1)?.[4])).toBe('Christmas Day is 5 days away — plan your roster.')
  })
})

describe('every listed lane runs the check before it saves the thread', () => {
  const LANES = ['general', 'multi-domain', 'inventory-agent', 'action-planner', 'deliverable']
  for (const lane of LANES) {
    it(lane, () => {
      const src = readFileSync(join(__dirname, '..', 'strategies', lane + '.ts'), 'utf8')
      const check = src.indexOf('await checkLaneDayCounts(')
      const save = src.indexOf('await upsertConversation(')
      expect(check).toBeGreaterThan(-1)
      expect(check).toBeLessThan(save)
    })
  }
})
