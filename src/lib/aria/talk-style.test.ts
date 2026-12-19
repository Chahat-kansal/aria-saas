import { describe, it, expect, vi, beforeEach } from 'vitest'
import { parseTalkStyle, talkStyleFact } from './talk-style'
import { buildAskRequest } from './attach-accept'

describe('PARITY-2A P4 · talk style', () => {
  it('anything unknown — or a cached client that sends nothing — is Normal', () => {
    expect(parseTalkStyle(undefined)).toBe('normal')
    expect(parseTalkStyle('LOUD')).toBe('normal')
    expect(parseTalkStyle('short')).toBe('short')
  })
  it('Normal adds NOTHING: the prompt is byte-identical to before', () => {
    expect(talkStyleFact('normal')).toBe('')
    expect(talkStyleFact(undefined)).toBe('')
  })
  it('Short and Detailed are one fact line each, and keep the rules above in charge', () => {
    expect(talkStyleFact('short')).toMatch(/ANSWER LENGTH: SHORT/)
    expect(talkStyleFact('detailed')).toMatch(/ANSWER LENGTH: DETAILED/)
    for (const s of ['short', 'detailed'] as const) expect(talkStyleFact(s)).toMatch(/grounding and safety rule above still applies/)
  })
  it('rides on a file (multipart) turn too', () => {
    const r = buildAskRequest({ message: 'x', talk_style: 'short' }, [new Blob(['a']) as Blob & { name?: string }])
    expect((r.body as FormData).get('talk_style')).toBe('short')
  })
})

/* ── THE LANE ACTUALLY SENDS IT — run the general lane against a mocked gateway ─────────────── */
const callModel = vi.fn()
vi.mock('@/lib/ai/gateway', () => ({ callModel: (...a: unknown[]) => callModel(...a) as unknown }))
vi.mock('@/lib/aria-tools', () => ({ ARIA_POS_TOOLS: [], executePOSTool: async () => ({}) }))
vi.mock('@/lib/aria/prompt/assemble', () => ({ assembleAriaPrompt: () => 'BASE PROMPT' }))
vi.mock('@/lib/aria/ask/pipeline/turn-persistence', async orig => ({
  ...(await orig<typeof import('@/lib/aria/ask/pipeline/turn-persistence')>()),
  upsertConversation: async () => 'c1',
  loadAnswerHistory: async () => [],
}))
vi.mock('@/lib/aria/cost-guard', () => ({ trackSpend: async () => {}, checkSpendAllowed: async () => ({ allowed: true }) }))

const { generalStrategy } = await import('./ask/strategies/general')

describe('PARITY-2A P4 · the general lane puts the fact in its prompt', () => {
  beforeEach(() => { callModel.mockReset().mockResolvedValue({ raw: 'ok', cost_cents: 1, tool_calls: [] }) })
  const ARGS = (talkStyle?: string) => ({
    input: { bid: 'b1', userId: 'u1', message: 'tell me a joke', conversationId: null, clientMessages: [], talkStyle },
    understanding: { intent: { type: 'general' }, ariaIntent: { intent_type: 'general' }, features: { isGeneral: true } },
    grounding: { kind: 'none', anchorSet: { figures: [], queries: [], emptyReason: 'x' } },
  }) as never
  it('Short → the fact line is in the system prompt sent to the model', async () => {
    await generalStrategy(ARGS('short'))
    const sent = callModel.mock.calls[0]?.[0] as { systemPrompt?: string } | undefined
    if (!sent) return expect.fail('the general lane did not call the model — check its gate in general.ts')
    expect(sent.systemPrompt).toMatch(/ANSWER LENGTH: SHORT/)
  })
  it('Normal → the system prompt is exactly what it was', async () => {
    await generalStrategy(ARGS(undefined))
    const sent = callModel.mock.calls[0]?.[0] as { systemPrompt?: string } | undefined
    if (!sent) return expect.fail('the general lane did not call the model')
    expect(sent.systemPrompt).toBe('BASE PROMPT')
  })
})
