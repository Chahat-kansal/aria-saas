import { parseLLMJsonOr } from '@/lib/ai-json'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { computeCostCentsWithCache } from '../cost'
import type { AgentKey, AgentRole } from '../types'

const OPENAI_KEY = process.env.OPENAI_API_KEY ?? ''
const JUDGE_ENABLED = !!OPENAI_KEY && process.env.ARIA_USE_OPENAI_JUDGE !== 'false'

export const isOpenAIAvailable = () => !!OPENAI_KEY
export const isOpenAIJudgeEnabled = () => JUDGE_ENABLED

interface ChatParams {
  systemPrompt: string
  userPrompt: string
  maxTokens?: number
  businessId?: string
  agentKey: AgentKey
  role: AgentRole
  timeoutMs?: number
}

export async function callOpenAIChat<T = Record<string, unknown>>(
  params: ChatParams,
  fallback: T,
): Promise<{ data: T; raw: string; cost_cents: number; latency_ms: number; available: boolean }> {
  if (!JUDGE_ENABLED) return { data: fallback, raw: '', cost_cents: 0, latency_ms: 0, available: false }

  const modelId = 'gpt-5.4'
  const t0 = Date.now()
  let inputTokens = 0, outputTokens = 0, raw = '', success = true, errorMessage: string | null = null
  let data: T = fallback

  try {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), params.timeoutMs ?? 25_000)
    const r = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${OPENAI_KEY}` },
      body: JSON.stringify({
        model: modelId,
        max_tokens: params.maxTokens ?? 800,
        messages: [
          { role: 'system', content: params.systemPrompt },
          { role: 'user', content: params.userPrompt },
        ],
        response_format: { type: 'json_object' },
      }),
      signal: controller.signal,
    })
    clearTimeout(timer)
    if (!r.ok) throw new Error(`OpenAI ${r.status}: ${(await r.text()).slice(0, 200)}`)
    const json = await r.json()
    raw = json.choices?.[0]?.message?.content ?? ''
    inputTokens = json.usage?.prompt_tokens ?? 0
    outputTokens = json.usage?.completion_tokens ?? 0
    data = parseLLMJsonOr<T>(raw, fallback, `aria/openai/${params.agentKey}`)
  } catch (e) {
    success = false
    errorMessage = (e as Error).message
  }

  const latency = Date.now() - t0
  const cost = computeCostCentsWithCache(modelId, inputTokens, outputTokens)

  if (params.businessId) {
    try {
      const { error: aiCallErr } = await supabaseAdmin.from('aria_ai_calls').insert({  // LOGGING-AUDIT-3 Part 3
        business_id: params.businessId, agent_key: params.agentKey, provider: 'openai',
        model_id: modelId, role: params.role, input_tokens: inputTokens, output_tokens: outputTokens,
        latency_ms: latency, cost_usd_cents: cost, success, error_message: errorMessage,
      })
      if (aiCallErr) console.error('[aria_ai_calls insert failed]', { agentKey: params.agentKey, role: params.role, reason: aiCallErr.message })
    } catch (e) { console.error('[non-fatal]', e) }
  }

  return { data, raw, cost_cents: cost, latency_ms: latency, available: true }
}

export interface OpenAICallResult {
  raw: string
  cost_cents: number
  latency_ms: number
  success: boolean
  input_tokens: number
  output_tokens: number
}

// Pricing per 1M tokens in USD cents (May 2026)
const GPT4O_MINI_INPUT_CENTS_PER_M  = 15
const GPT4O_MINI_OUTPUT_CENTS_PER_M = 60

function computeMiniCost(inp: number, out: number): number {
  return Math.round((inp / 1_000_000) * GPT4O_MINI_INPUT_CENTS_PER_M + (out / 1_000_000) * GPT4O_MINI_OUTPUT_CENTS_PER_M)
}

export async function callOpenAI(params: ChatParams & { model?: string }): Promise<OpenAICallResult> {
  const apiKey = OPENAI_KEY
  if (!apiKey) {
    console.error('[openai] OPENAI_API_KEY not set')
    return { raw: '', cost_cents: 0, latency_ms: 0, success: false, input_tokens: 0, output_tokens: 0 }
  }

  const model = params.model ?? 'gpt-4o-mini'
  const t0 = Date.now()
  let raw = '', success = true, errorMessage: string | null = null
  let inputTokens = 0, outputTokens = 0

  try {
    const controller = new AbortController()
    const abortTimer = setTimeout(() => controller.abort(), params.timeoutMs ?? 30_000)
    const r = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiKey}` },
      body: JSON.stringify({
        model,
        max_tokens: params.maxTokens ?? 1024,
        temperature: 0.2,
        messages: [
          { role: 'system', content: params.systemPrompt },
          { role: 'user',   content: params.userPrompt   },
        ],
      }),
      signal: controller.signal,
    })
    clearTimeout(abortTimer)
    if (!r.ok) throw new Error(`OpenAI ${r.status}: ${(await r.text()).slice(0, 200)}`)
    const json = await r.json() as Record<string, unknown>
    const choices = json.choices as Array<Record<string, unknown>> | undefined
    raw = ((choices?.[0]?.message as Record<string, unknown> | undefined)?.content as string) ?? ''
    const usage = (json.usage ?? {}) as Record<string, number>
    inputTokens  = usage.prompt_tokens     ?? 0
    outputTokens = usage.completion_tokens ?? 0
  } catch (e) {
    success = false
    errorMessage = (e as Error).message
    console.error('[openai] call failed:', errorMessage)
  }

  const latency = Date.now() - t0
  const cost = computeMiniCost(inputTokens, outputTokens)

  if (params.businessId) {
    try {
      const { error: aiCallErr } = await supabaseAdmin.from('aria_ai_calls').insert({  // LOGGING-AUDIT-3 Part 3
        business_id: params.businessId, agent_key: params.agentKey, provider: 'openai',
        model_id: model, role: params.role,
        input_tokens: inputTokens, output_tokens: outputTokens,
        latency_ms: latency, cost_usd_cents: cost, success, error_message: errorMessage,
      })
      if (aiCallErr) console.error('[aria_ai_calls insert failed]', { agentKey: params.agentKey, role: params.role, reason: aiCallErr.message })
    } catch (e) { console.error('[non-fatal]', e) }
  }

  return { raw, cost_cents: cost, latency_ms: latency, success, input_tokens: inputTokens, output_tokens: outputTokens }
}

// PARITY-FEAT-1 P4 — `agentKey` (additive, default unchanged) so memory embeddings are costed under
// their own key in aria_ai_calls instead of 'product_lookup'.
export async function embedText(text: string, businessId?: string, agentKey: string = 'product_lookup'): Promise<number[] | null> {
  if (!OPENAI_KEY) return null
  try {
    const r = await fetch('https://api.openai.com/v1/embeddings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${OPENAI_KEY}` },
      body: JSON.stringify({ model: 'text-embedding-3-small', input: text.slice(0, 8000) }),
      signal: AbortSignal.timeout(8_000),
    })
    if (!r.ok) return null
    const j = await r.json()
    const vec = j.data?.[0]?.embedding
    if (!Array.isArray(vec)) return null
    if (businessId) {
      try {
        const inputTokens = j.usage?.prompt_tokens ?? 0
        await supabaseAdmin.from('aria_ai_calls').insert({
          business_id: businessId, agent_key: agentKey, provider: 'openai',
          model_id: 'text-embedding-3-small', role: 'data',
          input_tokens: inputTokens, output_tokens: 0, latency_ms: 0,
          cost_usd_cents: computeCostCentsWithCache('text-embedding-3-small', inputTokens, 0),
          success: true,
        })
      } catch (e) { console.error('[non-fatal]', e) }
    }
    return vec as number[]
  } catch { return null }
}

/**
 * BRAIN-SUBSTRATE-A P2 (BRAIN-0 · D1) — THE OPENAI BACKUP FOR THE GATEWAY'S PLAIN PATH.
 *
 * The founder chose OpenAI as the backup provider on 20 Dec 2026 (decision D1). The Gemini fallback
 * failed 20 of 50 calls in 30 days with "402 prepayment credits are depleted" (architecture report,
 * 19 Dec), so a Claude outage today usually means no answer at all.
 *
 * ── INERT WITHOUT A KEY ─────────────────────────────────────────────────────────────────────────
 * `OPENAI_API_KEY` is read AT CALL TIME (not at module load, unlike the judge above), so setting it in
 * Vercel takes effect on the next cold start without a code change. With no key this returns at once:
 * no request, no ledger row, no console line. `isOpenAIFallbackConfigured()` is what the provider
 * checks before it even counts this as an attempt.
 *
 * ── FACTS, READ 20 Dec 2026 — NOT FROM MEMORY ──────────────────────────────────────────────────
 *   · Model `gpt-6.1-terra`: $1.00 in / $0.05 cached in / $5.00 out per MTok (≤272K input tokens),
 *     developers.openai.com/docs/pricing. Priced in src/lib/aria/cost.ts PRICING.
 *   · Its model page lists `v1/responses` and says "Tool calling requires the Responses API";
 *     `reasoning.effort` supports none…max, default `medium`.  developers.openai.com/docs/models/gpt-6.1-terra
 *   · Responses body: `output[]` items of `type:"message"` whose `content[]` holds `type:"output_text"`
 *     parts; `usage.input_tokens`, `usage.input_tokens_details.cached_tokens`, `usage.output_tokens`.
 *        developers.openai.com/api/reference/resources/responses/methods/create
 *
 * ── DECISIONS, AND WHY ─────────────────────────────────────────────────────────────────────────
 *   · `reasoning.effort: 'none'`. The calls this replaces (Haiku 4.5 / Sonnet 4.6 on the plain path)
 *     run WITHOUT thinking, and reasoning tokens would be spent out of the caller's `max_output_tokens`
 *     — a tight classifier cap (200) could otherwise return no text at all. Same shape as the primary.
 *   · `temperature` is NOT forwarded: the model page does not document it for this model, and an
 *     unsupported parameter would turn every fallback into a 400. The classifiers' determinism pin
 *     (temperature 0) therefore does not carry across on this leg — recorded, not hidden.
 *   · Text is read by type (`output_text` parts only), never `output[0]`, for the same reason the
 *     Anthropic side reads by block type: a reasoning item can come first.
 *   · Plain path only. The tool loop has no cross-provider fallback (Gemini's never had one either);
 *     its callers already run their own grounded degraded answer.
 */
export const OPENAI_FALLBACK_MODEL_ID = 'gpt-6.1-terra'

export function isOpenAIFallbackConfigured(env: Record<string, string | undefined> = process.env): boolean {
  return !!(env.OPENAI_API_KEY ?? '').trim()
}

export interface OpenAIFallbackResult {
  success: boolean
  raw: string
  cost_cents: number
  latency_ms: number
  input_tokens: number
  output_tokens: number
  /** Responses API `status` ('completed' | 'incomplete' …), or null when no body came back. */
  status: string | null
  error_message: string | null
}

/** The reply text from a Responses API body, read by item and part type. */
export function textOfResponsesOutput(json: unknown): string {
  const output = (json as { output?: unknown })?.output
  if (!Array.isArray(output)) return ''
  const parts: string[] = []
  for (const item of output) {
    if (!item || typeof item !== 'object' || (item as { type?: unknown }).type !== 'message') continue
    const content = (item as { content?: unknown }).content
    if (!Array.isArray(content)) continue
    for (const c of content) {
      if (c && typeof c === 'object' && (c as { type?: unknown }).type === 'output_text' && typeof (c as { text?: unknown }).text === 'string') {
        parts.push((c as { text: string }).text)
      }
    }
  }
  return parts.join('')
}

export async function callOpenAIFallback(params: ChatParams): Promise<OpenAIFallbackResult> {
  const apiKey = (process.env.OPENAI_API_KEY ?? '').trim()
  if (!apiKey) {
    return { success: false, raw: '', cost_cents: 0, latency_ms: 0, input_tokens: 0, output_tokens: 0, status: null, error_message: 'openai_not_configured' }
  }

  const model = OPENAI_FALLBACK_MODEL_ID
  const t0 = Date.now()
  let raw = '', success = true, errorMessage: string | null = null, status: string | null = null
  let inputTokens = 0, outputTokens = 0, cachedTokens = 0

  try {
    const controller = new AbortController()
    const abortTimer = setTimeout(() => controller.abort(), params.timeoutMs ?? 30_000)
    let r: Response
    try {
      r = await fetch('https://api.openai.com/v1/responses', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiKey}` },
        body: JSON.stringify({
          model,
          instructions: params.systemPrompt,
          input: params.userPrompt,
          max_output_tokens: params.maxTokens ?? 800,
          reasoning: { effort: 'none' },
        }),
        signal: controller.signal,
      })
    } finally {
      clearTimeout(abortTimer)
    }
    if (!r.ok) throw new Error(`OpenAI ${r.status}: ${(await r.text()).slice(0, 200)}`)
    const json = await r.json() as Record<string, unknown>
    status = typeof json.status === 'string' ? json.status : null
    raw = textOfResponsesOutput(json)
    const usage = (json.usage ?? {}) as { input_tokens?: number; output_tokens?: number; input_tokens_details?: { cached_tokens?: number } }
    const totalIn = Number(usage.input_tokens) || 0
    cachedTokens = Number(usage.input_tokens_details?.cached_tokens) || 0
    inputTokens = Math.max(0, totalIn - cachedTokens)
    outputTokens = Number(usage.output_tokens) || 0
    // An empty reply is not an answer. A truncated one ("incomplete") with text is kept — the
    // Anthropic plain path returns text that hit max_tokens too, and the gateway classifies it.
    if (!raw) { success = false; errorMessage = `openai returned no text (status ${status ?? 'unknown'})` }
  } catch (e) {
    success = false
    errorMessage = (e as Error).message
  }

  const latency = Date.now() - t0
  const cost = computeCostCentsWithCache(model, inputTokens, outputTokens, cachedTokens, 0)

  if (params.businessId) {
    try {
      const { error: aiCallErr } = await supabaseAdmin.from('aria_ai_calls').insert({
        business_id: params.businessId, agent_key: params.agentKey, provider: 'openai',
        model_id: model, role: params.role,
        input_tokens: inputTokens + cachedTokens, output_tokens: outputTokens,
        latency_ms: latency, cost_usd_cents: cost, success, error_message: errorMessage,
        request_summary: 'fallback:anthropic_failed',
        cache_read_tokens: cachedTokens,
      })
      if (aiCallErr) console.error('[aria_ai_calls insert failed]', { agentKey: params.agentKey, role: params.role, reason: aiCallErr.message })
    } catch (e) { console.error('[non-fatal]', e) }
  }

  return { success, raw, cost_cents: cost, latency_ms: latency, input_tokens: inputTokens, output_tokens: outputTokens, status, error_message: errorMessage }
}
