import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

/**
 * BRAIN-SUBSTRATE-A P1 (BRAIN-0) — THE ROUTER, THE CLASSIFIERS AND THE HEAL JUDGE FOLLOW THE ONE
 * CHEAP-TIER SWITCH, AND EVERY REQUEST THEY SEND IS VALID FOR THE MODEL IT GOES TO.
 *
 * Driven through the code that runs — `callModel()` (the gateway), `classifyIntent` /
 * `classifyAriaIntent` (the two turn classifiers that pick the lane), and `validateAndHeal` (the
 * judge-and-repair step after the answer) — with the SDK stood in for. Asserts on the request body
 * the SDK actually receives, not on imports.
 *
 * Default (switch unset) must be byte-for-byte what production sends today: Haiku 4.5 with
 * `temperature: 0`. With `ARIA_CHEAP_MODEL=claude-haiku-5-5` the same calls go to Haiku 5.5 with
 * the sampling knob removed, and a reply that opens with a thinking block still yields its text.
 */

const create = vi.fn()
const stream = vi.fn()
vi.mock('@anthropic-ai/sdk', () => ({
  default: class { messages = { create: (...a: unknown[]) => create(...a) as unknown, stream: (...a: unknown[]) => stream(...a) as unknown } },
}))

const rows: Array<Record<string, unknown>> = []
vi.mock('@/lib/supabase-admin', () => ({
  supabaseAdmin: { from: () => ({ insert: async (r: Record<string, unknown>) => { rows.push(r); return { error: null } } }) },
}))
vi.mock('@/lib/aria/circuit-breaker', () => ({
  isAnthropicCircuitOpen: async () => ({ open: false }),
  isAnthropicUnreachable: () => false,
  recordAnthropicFailure: async () => ({ tripped: false }),
  recordAnthropicFallbackProvider: async () => {},
  recordAnthropicSuccess: async () => {},
  recordTotalOutage: async () => {},
}))
vi.mock('@/lib/aria/providers/gemini', () => ({ callGemini: async () => ({ success: false, raw: '', cost_cents: 0, latency_ms: 0 }) }))
vi.mock('@/lib/monitoring/alert', () => ({ sendAlert: async () => true }))
vi.mock('@/lib/security/rate-limit', () => ({ rateLimit: async () => ({ allowed: false, retryAfter: 0, remaining: 0 }) }))
vi.mock('@/lib/aria-tools', () => ({ ARIA_POS_TOOLS: [], executePOSTool: async () => ({}) }))

const reply = (content: unknown[]) => ({ content, stop_reason: 'end_turn', usage: { input_tokens: 10, output_tokens: 5 } })
const THINKING_FIRST = (text: string) => [{ type: 'thinking', thinking: '', signature: 'sig' }, { type: 'text', text }]

async function fresh(cheap?: string) {
  vi.resetModules()
  if (cheap === undefined) delete process.env.ARIA_CHEAP_MODEL
  else process.env.ARIA_CHEAP_MODEL = cheap
}

beforeEach(() => { create.mockReset(); stream.mockReset(); rows.length = 0 })
afterEach(() => { delete process.env.ARIA_CHEAP_MODEL })

const lastBody = () => create.mock.calls[create.mock.calls.length - 1][0] as Record<string, unknown>

describe('the gateway (callModel) — 5.5 request rules hold on both paths, every tier', () => {
  it('plain path, opus: temperature never reaches Opus 5.5', async () => {
    await fresh()
    const { callModel } = await import('./gateway')
    create.mockResolvedValue(reply(THINKING_FIRST('fine')))
    const res = await callModel({ businessId: 'b', agentKey: 'ask_aria' as never, role: 'chat' as never, model: 'opus', systemPrompt: 's', userPrompt: 'u', temperature: 0.2 })
    expect(lastBody().model).toBe('claude-opus-5-5')
    expect('temperature' in lastBody()).toBe(false)
    expect(res.raw).toBe('fine')
  })

  it('tool path, opus: enabled thinking stripped, forced tool_choice becomes auto', async () => {
    await fresh()
    const { callModel } = await import('./gateway')
    create.mockResolvedValue(reply(THINKING_FIRST('done')))
    await callModel({
      businessId: 'b', agentKey: 'ask_aria' as never, role: 'chat' as never, model: 'opus', systemPrompt: 's', userPrompt: 'u',
      tools: [{ name: 't', input_schema: { type: 'object' } }], executeTool: async () => ({}),
      thinking: { enabled: true, budget_tokens: 2000 }, toolChoice: { type: 'tool', name: 't' },
    })
    expect(lastBody().thinking).toBeUndefined()
    expect(lastBody().tool_choice).toEqual({ type: 'auto' })
  })

  it('haiku tier under the switch: Haiku 5.5, temperature stripped; unset: Haiku 4.5 with temperature', async () => {
    await fresh('claude-haiku-5-5')
    let { callModel } = await import('./gateway')
    create.mockResolvedValue(reply(THINKING_FIRST('x')))
    await callModel({ businessId: 'b', agentKey: 'ask_aria' as never, role: 'chat' as never, model: 'haiku', systemPrompt: 's', userPrompt: 'u', temperature: 0 })
    expect(lastBody().model).toBe('claude-haiku-5-5')
    expect('temperature' in lastBody()).toBe(false)

    await fresh()
    ;({ callModel } = await import('./gateway'))
    create.mockResolvedValue(reply([{ type: 'text', text: 'x' }]))
    await callModel({ businessId: 'b', agentKey: 'ask_aria' as never, role: 'chat' as never, model: 'haiku', systemPrompt: 's', userPrompt: 'u', temperature: 0 })
    expect(lastBody().model).toBe('claude-haiku-4-5-20251001')
    expect(lastBody().temperature).toBe(0)
  })
})

describe('the lane classifiers follow ARIA_CHEAP_MODEL', () => {
  const INTENT_JSON = '{"type":"question","confidence":"high","complexity":"simple"}'
  const ARIA_JSON = '{"intent_type":"analytical","comparison_period":null,"routing_reason":"r"}'

  it('default: both classifiers send Haiku 4.5 at temperature 0 (unchanged)', async () => {
    await fresh()
    const { classifyIntent } = await import('@/lib/aria/ask/intent')
    const { classifyAriaIntent } = await import('@/lib/aria/ask/aria-intent')
    create.mockResolvedValueOnce(reply([{ type: 'text', text: INTENT_JSON }]))
    await classifyIntent('how are sales', undefined, 'b')
    expect(lastBody().model).toBe('claude-haiku-4-5-20251001')
    expect(lastBody().temperature).toBe(0)
    create.mockResolvedValueOnce(reply([{ type: 'text', text: ARIA_JSON }]))
    await classifyAriaIntent('how are sales', 'b')
    expect(lastBody().model).toBe('claude-haiku-4-5-20251001')
  })

  it('switch on: both go to Haiku 5.5, no temperature, and a thinking-first reply still classifies', async () => {
    await fresh('claude-haiku-5-5')
    const { classifyIntent } = await import('@/lib/aria/ask/intent')
    const { classifyAriaIntent } = await import('@/lib/aria/ask/aria-intent')
    create.mockResolvedValueOnce(reply(THINKING_FIRST(INTENT_JSON)))
    const i = await classifyIntent('how are sales', undefined, 'b')
    expect(lastBody().model).toBe('claude-haiku-5-5')
    expect('temperature' in lastBody()).toBe(false)
    expect(i.confidence).toBe('high')
    create.mockResolvedValueOnce(reply(THINKING_FIRST(ARIA_JSON)))
    const a = await classifyAriaIntent('how are sales', 'b')
    expect(lastBody().model).toBe('claude-haiku-5-5')
    expect(a.intent_type).toBe('analytical')
  })
})

describe('the validate-and-heal judge follows ARIA_CHEAP_MODEL (it hard-coded Haiku 4.5 five times)', () => {
  const malformed = () => ({
    userMessage: 'show me sales', blocks: [], pipelinePath: 'main' as const, businessId: 'b', toolsUsed: 1,
    rawResponse: '<json_blocks>[{"type":"kpi_card",}]</json_blocks>',
  })

  it('default: Haiku 4.5, temperature 0 still sent, healed blocks parsed, heal row names Haiku 4.5', async () => {
    await fresh()
    const { validateAndHeal } = await import('@/lib/aria/response-validator')
    create.mockResolvedValue(reply([{ type: 'text', text: '[{"type":"kpi_card"}]' }]))
    const r = await validateAndHeal(malformed())
    expect(lastBody().model).toBe('claude-haiku-4-5-20251001')
    expect(lastBody().temperature).toBe(0)
    expect(r.healed).toBe(true)
    expect(rows.find(x => x.agent_key === 'heal')?.model_id).toBe('claude-haiku-4-5-20251001')
  })

  it('switch on: Haiku 5.5, no temperature, a thinking-first reply still heals, heal row names Haiku 5.5', async () => {
    await fresh('claude-haiku-5-5')
    const { validateAndHeal } = await import('@/lib/aria/response-validator')
    create.mockResolvedValue(reply(THINKING_FIRST('[{"type":"kpi_card"}]')))
    const r = await validateAndHeal(malformed())
    expect(lastBody().model).toBe('claude-haiku-5-5')
    expect('temperature' in lastBody()).toBe(false)
    expect(r.healed).toBe(true)
    expect(r.blocks).toEqual([{ type: 'kpi_card' }])
    expect(rows.find(x => x.agent_key === 'heal')?.model_id).toBe('claude-haiku-5-5')
  })
})
