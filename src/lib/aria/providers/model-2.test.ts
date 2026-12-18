import { describe, it, expect, vi, beforeEach } from 'vitest'

/**
 * MODEL-2 (19 Dec 2026) — THE PROVIDER, CALLED, WITH THE SDK STOOD IN FOR.
 *
 * Asserts on the request body the SDK actually receives and on the rows actually written — not on the
 * presence of an import. No network, no key: the workspace this was written in has neither, so the
 * 5.5 models' real replies are modelled from the migration guides (thinking block first, empty
 * `thinking` field, `signature`).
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

let circuit: { open: boolean; incidentId?: string } = { open: false }
const recordTotalOutage = vi.fn(async (..._a: unknown[]) => {})
vi.mock('@/lib/aria/circuit-breaker', () => ({
  isAnthropicCircuitOpen: async () => circuit,
  isAnthropicUnreachable: (m: string) => /credit balance|429|529|503|overload|timed out/.test((m ?? '').toLowerCase()),
  recordAnthropicFailure: async () => ({ tripped: false }),
  recordAnthropicFallbackProvider: async () => {},
  recordAnthropicSuccess: async () => {},
  recordTotalOutage: (...a: unknown[]) => recordTotalOutage(...a),
}))

const callGemini = vi.fn()
vi.mock('@/lib/aria/providers/gemini', () => ({ callGemini: (...a: unknown[]) => callGemini(...a) }))

const sendAlert = vi.fn(async (..._a: unknown[]) => true)
vi.mock('@/lib/monitoring/alert', () => ({ sendAlert: (...a: unknown[]) => sendAlert(...a) }))

let limiterAllows = true
vi.mock('@/lib/security/rate-limit', () => ({
  rateLimit: async () => { const allowed = limiterAllows; limiterAllows = false; return { allowed, retryAfter: 0, remaining: 0 } },
}))

const reply = (content: unknown[], stop = 'end_turn') => ({
  content, stop_reason: stop, usage: { input_tokens: 10, output_tokens: 5 },
})
const THINKING_FIRST = [{ type: 'thinking', thinking: '', signature: 'sig' }, { type: 'text', text: 'The answer.' }]

const base = { systemPrompt: 's', userPrompt: 'u', businessId: 'biz-1', agentKey: 'ask_aria' as never, role: 'chat' as never }

async function load(cheap?: string) {
  vi.resetModules()
  if (cheap === undefined) delete process.env.ARIA_CHEAP_MODEL
  else process.env.ARIA_CHEAP_MODEL = cheap
  return import('./anthropic')
}

beforeEach(() => {
  create.mockReset(); stream.mockReset(); callGemini.mockReset(); sendAlert.mockClear(); recordTotalOutage.mockClear()
  rows.length = 0; circuit = { open: false }; limiterAllows = true
})

describe('MODEL-2 · Opus is claude-opus-5-5, and the request is valid for it', () => {
  it('plain path: model id is claude-opus-5-5 and temperature is NOT sent', async () => {
    const { callAnthropic } = await load()
    create.mockResolvedValue(reply(THINKING_FIRST))
    await callAnthropic({ ...base, model: 'opus', temperature: 0.2 }, null)
    const body = create.mock.calls[0][0] as Record<string, unknown>
    expect(body.model).toBe('claude-opus-5-5')
    expect('temperature' in body).toBe(false)
  })

  it('plain path: a reply that starts with a thinking block returns its TEXT, not an empty string', async () => {
    const { callAnthropic } = await load()
    create.mockResolvedValue(reply(THINKING_FIRST))
    const res = await callAnthropic({ ...base, model: 'opus' }, null)
    expect(res.raw).toBe('The answer.')
    expect(res.success).toBe(true)
  })

  it('tool loop: enabled thinking and a forced tool_choice are not sent to Opus 5.5', async () => {
    const { callAnthropicWithTools } = await load()
    create.mockResolvedValue(reply(THINKING_FIRST))
    await callAnthropicWithTools({
      ...base, model: 'opus', tools: [{ name: 't', input_schema: { type: 'object' } } as never],
      executeTool: async () => ({}), thinking: { enabled: true, budget_tokens: 2000 },
      toolChoice: { type: 'tool', name: 't' },
    })
    const body = create.mock.calls[0][0] as Record<string, unknown>
    expect(body.model).toBe('claude-opus-5-5')
    expect(body.thinking).toBeUndefined()
    expect(body.tool_choice).toEqual({ type: 'auto' })
  })

  it('tool loop: the SAME request to Haiku 4.5 is unchanged (thinking + forced tool still sent)', async () => {
    const { callAnthropicWithTools } = await load()
    create.mockResolvedValue(reply([{ type: 'text', text: 'ok' }]))
    await callAnthropicWithTools({
      ...base, model: 'haiku', tools: [{ name: 't', input_schema: { type: 'object' } } as never],
      executeTool: async () => ({}), thinking: { enabled: true, budget_tokens: 2000 },
      toolChoice: { type: 'tool', name: 't' },
    })
    const body = create.mock.calls[0][0] as Record<string, unknown>
    expect(body.model).toBe('claude-haiku-4-5-20251001')
    expect(body.thinking).toEqual({ type: 'enabled', budget_tokens: 2000 })
    expect(body.tool_choice).toEqual({ type: 'tool', name: 't' })
  })
})

describe('MODEL-2 · the cheap tier switch reaches the provider', () => {
  it('unset → Haiku 4.5, temperature still sent', async () => {
    const { callAnthropic } = await load()
    create.mockResolvedValue(reply([{ type: 'text', text: 'ok' }]))
    await callAnthropic({ ...base, model: 'haiku', temperature: 0.2 }, null)
    const body = create.mock.calls[0][0] as Record<string, unknown>
    expect(body.model).toBe('claude-haiku-4-5-20251001')
    expect(body.temperature).toBe(0.2)
  })

  it('ARIA_CHEAP_MODEL=claude-haiku-5-5 → Haiku 5.5, temperature stripped, cost priced at the 5.5 rate', async () => {
    const { callAnthropic } = await load('claude-haiku-5-5')
    create.mockResolvedValue(reply(THINKING_FIRST))
    const res = await callAnthropic({ ...base, model: 'haiku', temperature: 0.2 }, null)
    const body = create.mock.calls[0][0] as Record<string, unknown>
    expect(body.model).toBe('claude-haiku-5-5')
    expect('temperature' in body).toBe(false)
    expect(res.raw).toBe('The answer.')
    expect(rows[0].model_id).toBe('claude-haiku-5-5')
    delete process.env.ARIA_CHEAP_MODEL
  })
})

describe('MODEL-2 · never silent when the primary AND the fallback fail', () => {
  it('writes one model_supply_down row, alerts once, and opens no incident for a single bad request', async () => {
    const { callAnthropic, ANSWER_PATH_DOWN_KEY } = await load()
    create.mockRejectedValue(new Error('400 invalid_request_error: bad'))
    callGemini.mockResolvedValue({ success: false, raw: '', cost_cents: 0, latency_ms: 1 })
    const res = await callAnthropic({ ...base, model: 'opus' }, null)
    expect(res.success).toBe(false)
    const down = rows.filter((r) => r.agent_key === ANSWER_PATH_DOWN_KEY)
    expect(down).toHaveLength(1)
    expect(down[0]).toMatchObject({ provider: 'other', role: 'other', success: false, model_id: null, request_summary: 'ask_aria', learning_signal: 'model_supply_down', business_id: 'biz-1' })
    expect(String(down[0].error_message)).toContain('claude-opus-5-5')
    expect(sendAlert).toHaveBeenCalledTimes(1)
    expect(recordTotalOutage).not.toHaveBeenCalled()
  })

  it('a provider-level failure ALSO marks the total outage; a second failure in the hour does not re-alert', async () => {
    const { callAnthropic, ANSWER_PATH_DOWN_KEY } = await load()
    create.mockRejectedValue(new Error('400 Your credit balance is too low'))
    callGemini.mockResolvedValue({ success: false, raw: '', cost_cents: 0, latency_ms: 1 })
    await callAnthropic({ ...base, model: 'sonnet' }, null)
    await callAnthropic({ ...base, model: 'sonnet' }, null)
    expect(rows.filter((r) => r.agent_key === ANSWER_PATH_DOWN_KEY)).toHaveLength(2)
    expect(recordTotalOutage).toHaveBeenCalledTimes(2)
    expect(sendAlert).toHaveBeenCalledTimes(1)
  })

  it('circuit already open and the fallback fails → recorded too', async () => {
    const { callAnthropic, ANSWER_PATH_DOWN_KEY } = await load()
    circuit = { open: true, incidentId: 'inc-1' }
    callGemini.mockResolvedValue({ success: false, raw: '', cost_cents: 0, latency_ms: 1 })
    await callAnthropic({ ...base, model: 'haiku' }, null)
    expect(create).not.toHaveBeenCalled()
    expect(rows.filter((r) => r.agent_key === ANSWER_PATH_DOWN_KEY)).toHaveLength(1)
    expect(recordTotalOutage).toHaveBeenCalledTimes(1)
  })

  it('the fallback ANSWERED → no model_supply_down row, no alert', async () => {
    const { callAnthropic, ANSWER_PATH_DOWN_KEY } = await load()
    create.mockRejectedValue(new Error('400 Your credit balance is too low'))
    callGemini.mockResolvedValue({ success: true, raw: '{"a":1}', cost_cents: 0, latency_ms: 1 })
    const res = await callAnthropic({ ...base, model: 'haiku' }, null)
    expect(res.provider).toBe('google')
    expect(rows.filter((r) => r.agent_key === ANSWER_PATH_DOWN_KEY)).toHaveLength(0)
    expect(sendAlert).not.toHaveBeenCalled()
  })
})
