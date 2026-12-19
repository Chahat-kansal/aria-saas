import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

/**
 * BRAIN-SUBSTRATE-A P2 (D1) — THE OPENAI BACKUP, CALLED, WITH ANTHROPIC AND fetch STOOD IN FOR.
 *
 * Proves behaviour, not presence:
 *   · no key → inert: no fetch, no OpenAI ledger row, Gemini still tried exactly as before;
 *   · key set + Anthropic fails → OpenAI answers, provider 'openai', a ledger row with provider
 *     'openai' and the priced cost, and Gemini is NOT called;
 *   · key set + Anthropic succeeds → OpenAI is never called (fallback only on failure);
 *   · OpenAI fails too → Gemini still runs (it was not removed);
 *   · circuit open → the same order applies;
 *   · the request is the Responses API shape, reasoning off, no temperature, and text is read by type.
 *
 * vitest.setup.ts scrubs provider keys and `fetch` is stubbed here, so nothing reaches a network.
 */

const create = vi.fn()
vi.mock('@anthropic-ai/sdk', () => ({
  default: class { messages = { create: (...a: unknown[]) => create(...a) as unknown, stream: vi.fn() } },
}))

const rows: Array<Record<string, unknown>> = []
vi.mock('@/lib/supabase-admin', () => ({
  supabaseAdmin: { from: () => ({ insert: async (r: Record<string, unknown>) => { rows.push(r); return { error: null } } }) },
}))

let circuit: { open: boolean; incidentId?: string } = { open: false }
const fallbackProvider = vi.fn(async (..._a: unknown[]) => {})
vi.mock('@/lib/aria/circuit-breaker', () => ({
  isAnthropicCircuitOpen: async () => circuit,
  isAnthropicUnreachable: (m: string) => /529|503|overload|timed out/.test((m ?? '').toLowerCase()),
  recordAnthropicFailure: async () => ({ tripped: true, incidentId: 'inc-1' }),
  recordAnthropicFallbackProvider: (...a: unknown[]) => fallbackProvider(...a),
  recordAnthropicSuccess: async () => {},
  recordTotalOutage: async () => {},
}))

const callGemini = vi.fn()
vi.mock('@/lib/aria/providers/gemini', () => ({ callGemini: (...a: unknown[]) => callGemini(...a) }))
vi.mock('@/lib/monitoring/alert', () => ({ sendAlert: async () => true }))
vi.mock('@/lib/security/rate-limit', () => ({ rateLimit: async () => ({ allowed: false, retryAfter: 0, remaining: 0 }) }))

const fetchMock = vi.fn()
const OPENAI_OK = {
  status: 'completed',
  output: [
    { type: 'reasoning', id: 'rs_1', summary: [] },
    { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: '{"answer":"from openai"}', annotations: [] }] },
  ],
  usage: { input_tokens: 1_000_000, input_tokens_details: { cached_tokens: 0 }, output_tokens: 100_000 },
}
const okResponse = (body: unknown) => ({ ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) })

const base = { systemPrompt: 'sys', userPrompt: 'user q', businessId: 'biz-1', agentKey: 'ask_aria' as never, role: 'chat' as never, model: 'haiku' as const, maxTokens: 200, temperature: 0 }

async function load(key?: string) {
  vi.resetModules()
  if (key === undefined) delete process.env.OPENAI_API_KEY
  else process.env.OPENAI_API_KEY = key
  return import('./anthropic')
}

beforeEach(() => {
  create.mockReset(); callGemini.mockReset(); fetchMock.mockReset(); fallbackProvider.mockClear()
  rows.length = 0; circuit = { open: false }
  vi.stubGlobal('fetch', fetchMock)
  callGemini.mockResolvedValue({ success: false, raw: '', cost_cents: 0, latency_ms: 1 })
})
afterEach(() => { vi.unstubAllGlobals(); delete process.env.OPENAI_API_KEY })

describe('D1 · OpenAI backup — inert without a key', () => {
  it('Anthropic fails, no key: no fetch, no openai row, Gemini tried exactly as before', async () => {
    const { callAnthropic } = await load()
    create.mockRejectedValue(new Error('529 overloaded'))
    const res = await callAnthropic(base, null)
    expect(fetchMock).not.toHaveBeenCalled()
    expect(rows.some(r => r.provider === 'openai')).toBe(false)
    expect(callGemini).toHaveBeenCalledTimes(1)
    expect(res.success).toBe(false)
  })
})

describe('D1 · OpenAI backup — with a key', () => {
  it('Anthropic fails → OpenAI answers; provider openai; ledger row priced; Gemini not called', async () => {
    const { callAnthropic } = await load('sk-test')
    create.mockRejectedValue(new Error('529 overloaded'))
    fetchMock.mockResolvedValue(okResponse(OPENAI_OK))
    const res = await callAnthropic(base, { answer: '' })
    expect(res.success).toBe(true)
    expect(res.provider).toBe('openai')
    expect(res.data).toEqual({ answer: 'from openai' })
    expect(callGemini).not.toHaveBeenCalled()
    const row = rows.find(r => r.provider === 'openai')!
    expect(row.model_id).toBe('gpt-6.1-terra')
    expect(row.success).toBe(true)
    expect(row.business_id).toBe('biz-1')
    // 1M in × $1 + 0.1M out × $5 = $1.50 = 150 cents — the rate read from the pricing page.
    expect(row.cost_usd_cents).toBe(150)
    // the Anthropic failure row is still written too — every call is logged with its provider
    expect(rows.some(r => r.provider === 'anthropic' && r.success === false)).toBe(true)
    expect(fallbackProvider).toHaveBeenCalledWith('inc-1', 'openai')
  })

  it('the request: Responses API, system as instructions, reasoning off, cap forwarded, no temperature', async () => {
    const { callAnthropic } = await load('sk-test')
    create.mockRejectedValue(new Error('529 overloaded'))
    fetchMock.mockResolvedValue(okResponse(OPENAI_OK))
    await callAnthropic(base, null)
    const [url, init] = fetchMock.mock.calls[0] as [string, { body: string; headers: Record<string, string> }]
    expect(url).toBe('https://api.openai.com/v1/responses')
    expect(init.headers.Authorization).toBe('Bearer sk-test')
    const body = JSON.parse(init.body)
    expect(body).toEqual({ model: 'gpt-6.1-terra', instructions: 'sys', input: 'user q', max_output_tokens: 200, reasoning: { effort: 'none' } })
  })

  it('Anthropic succeeds → OpenAI is never called (fallback only on failure)', async () => {
    const { callAnthropic } = await load('sk-test')
    create.mockResolvedValue({ content: [{ type: 'text', text: '{}' }], stop_reason: 'end_turn', usage: { input_tokens: 1, output_tokens: 1 } })
    const res = await callAnthropic(base, null)
    expect(res.provider).toBe('anthropic')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('OpenAI also fails → Gemini still runs (not removed); a failed openai row is logged', async () => {
    const { callAnthropic } = await load('sk-test')
    create.mockRejectedValue(new Error('529 overloaded'))
    fetchMock.mockResolvedValue({ ok: false, status: 500, json: async () => ({}), text: async () => 'boom' })
    callGemini.mockResolvedValue({ success: true, raw: '{"g":1}', cost_cents: 0, latency_ms: 1 })
    const res = await callAnthropic(base, null)
    expect(callGemini).toHaveBeenCalledTimes(1)
    expect(res.provider).toBe('google')
    const row = rows.find(r => r.provider === 'openai')!
    expect(row.success).toBe(false)
    expect(String(row.error_message)).toMatch(/OpenAI 500/)
  })

  it('an OpenAI reply with no text is a failure, not an empty success', async () => {
    const { callAnthropic } = await load('sk-test')
    create.mockRejectedValue(new Error('529 overloaded'))
    fetchMock.mockResolvedValue(okResponse({ status: 'incomplete', output: [{ type: 'reasoning' }], usage: { input_tokens: 5, output_tokens: 0 } }))
    const res = await callAnthropic(base, null)
    expect(res.success).toBe(false)
    expect(callGemini).toHaveBeenCalledTimes(1)
  })

  it('circuit open → OpenAI first, same as the failure path', async () => {
    const { callAnthropic } = await load('sk-test')
    circuit = { open: true, incidentId: 'inc-9' }
    fetchMock.mockResolvedValue(okResponse(OPENAI_OK))
    const res = await callAnthropic(base, null)
    expect(create).not.toHaveBeenCalled()
    expect(res.provider).toBe('openai')
    expect(fallbackProvider).toHaveBeenCalledWith('inc-9', 'openai')
  })

  it('through the gateway: callModel reports provider openai', async () => {
    process.env.OPENAI_API_KEY = 'sk-test'
    vi.resetModules()
    const { callModel } = await import('@/lib/ai/gateway')
    create.mockRejectedValue(new Error('529 overloaded'))
    fetchMock.mockResolvedValue(okResponse(OPENAI_OK))
    const res = await callModel({ businessId: 'biz-1', agentKey: 'ask_aria' as never, role: 'chat' as never, model: 'sonnet', systemPrompt: 's', userPrompt: 'u' })
    expect(res.ok).toBe(true)
    expect(res.provider).toBe('openai')
  })
})
