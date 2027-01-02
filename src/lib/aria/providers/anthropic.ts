import Anthropic from '@anthropic-ai/sdk'
import { parseLLMJsonOr } from '@/lib/ai-json'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { computeCostCentsWithCache } from '../cost'
import type { AgentKey, AgentRole } from '../types'
import { isAnthropicCircuitOpen, isAnthropicUnreachable, recordAnthropicFailure, recordAnthropicFallbackProvider, recordAnthropicSuccess, recordTotalOutage } from '../circuit-breaker'
import { callGemini } from './gemini'
import { callOpenAIFallback, isOpenAIFallbackConfigured } from './openai'
import { OPUS_MODEL_ID, resolveCheapModelId, resolveMindModelId, shapeRequestForModel, textOfContent } from '@/lib/ai/model-rules'
import { sendAlert } from '@/lib/monitoring/alert'
import { privateSafe } from '@/lib/aria/privacy/turn-scope'
import { rateLimit } from '@/lib/security/rate-limit'
import { agentMaySpend } from '@/lib/aria/agents/job-scope'

const client = new Anthropic({
  apiKey: process.env.ANTHROPIC_API_KEY,
  timeout: 35_000,
  maxRetries: 0,
})

// MODEL-2 (19 Dec 2026) — `opus` moved off Opus 4.5 (retires 22 Jan 2027) to claude-opus-5-5, whose
// request rules differ; every body below goes through `shapeRequestForModel` before it is sent.
// `haiku` is the cheap tier and reads ONE switch, `ARIA_CHEAP_MODEL` (default: Haiku 4.5, unchanged).
// See src/lib/ai/model-rules.ts for the rules and the pages they were read from.
const MODEL_IDS = {
  haiku:  resolveCheapModelId(),
  sonnet: 'claude-sonnet-4-6',
  opus:   OPUS_MODEL_ID,
  // MIND-1 — the one model that answers a real Ask question. See src/lib/ai/model-rules.ts resolveMindModelId.
  mind:   resolveMindModelId(),
  // FREE-DESIGN-1 — draws documents: the newer Sonnet, and a third cheaper than 4.6.
  maker:  'claude-sonnet-5-5',
} as const

interface CallParams {
  model: keyof typeof MODEL_IDS
  systemPrompt: string
  userPrompt: string
  maxTokens?: number
  /**
   * M13B phase 1 — added so a caller migrating onto the gateway does not silently lose it. The
   * answer council runs its advisors at 0.25 and its synthesis at 0.2; without this, moving it
   * behind the wall would have changed the model's behaviour in the same commit that changed its
   * plumbing, which the decision table forbids.
   */
  temperature?: number
  /**
   * M13B phase 3 — ACCEPTED AND LOGGED. The gateway already took a `requestSummary` and had
   * nowhere to put it on the plain path, so it was silently dropped. The answer council logged one
   * per advisor call ("what was this call for"), and migrating it behind the wall would have lost
   * that. It lands in `aria_ai_calls.request_summary`, the column that already existed for it.
   */
  requestSummary?: string
  businessId?: string
  agentKey: AgentKey
  role: AgentRole
  timeoutMs?: number
  toolChoice?: { type: 'tool'; name: string } | { type: 'auto' }
  /** AI-GROUNDING-1 — optional image input for vision calls (runVisionOrMedia). Omit for text-only
   * calls (the default, unchanged behaviour for every existing caller). */
  imageBase64?: string
  imageMimeType?: string
}

/**
 * M13B PHASE 1 — THE RETRY CONTRACT, WRITTEN DOWN AND MADE SAFE FOR STREAMS.
 *
 * ── THE CONTRACT (it already existed; this documents and fixes it) ─────────────────────────────
 *   attempts   2 — one retry, never more
 *   retry on   /529|503|overload|rate.?limit/i, matched against the error MESSAGE
 *   never on   anything else — an auth error or a bad request is not made truer by repeating it
 *   backoff    min(1000 * 2^attempt, 4000) ms
 *   cost       every attempt is a real provider call and is billed; the caller's aria_ai_calls row
 *              covers the whole call, so a retried call is one row whose tokens are the SUCCESSFUL
 *              attempt's. Linking the attempts individually needs a `retry_of` column that does not
 *              exist — see RUN-M13B.md, parked as DDL.
 *
 * ── ⚠️ AND THE BUG IT CONTAINED, WHICH IS THE POINT OF THIS EDIT ───────────────────────────────
 * This wrapped the ENTIRE closure below, including the streaming branch. A stream that delivered
 * tokens to `params.onToken` and THEN hit a transient error was retried — opening a second stream
 * that re-emitted from the beginning. **The owner would see a partial answer followed by a complete
 * one, concatenated.** The main Ask Aria lane is the only streaming call site in the codebase, so
 * the hero path was the one exposed.
 *
 * `canRetry` is the fix: the caller reports whether anything has already reached the client, and a
 * call that has begun delivering is never retried. It fails honestly instead, into the classified
 * error state M4 built for exactly this. Retry before the first token; after it, stop.
 *
 * NOTE the asymmetry, which is deliberate: this gates the RETRY, not the tool loop. Tool results
 * are accumulated by the loop outside this function, so a retried model turn never re-executes a
 * tool that already ran — the decision table's rule, and it was already true here.
 */
/**
 * THE RETRY DECISION, EXTRACTED SO IT CAN BE TESTED FOR REAL.
 *
 * Kept as a pure function rather than left inline: a test of a re-implementation proves only the
 * re-implementation. `retry-contract.test.ts` drives THIS, which is the code that runs.
 */
export function shouldRetryModelCall(params: {
  errorMessage: string
  attempt: number
  maxAttempts: number
  /** False once any token has reached the client. A delivered partial is never retryable. */
  mayRetry: boolean
}): boolean {
  const isTransient = /529|503|overload|rate.?limit/i.test(params.errorMessage ?? '')
  if (!isTransient) return false
  if (!params.mayRetry) return false
  return params.attempt < params.maxAttempts - 1
}

/** The delay before attempt N. Exported alongside the decision so the whole contract is testable. */
export function retryDelayMs(attempt: number): number {
  return Math.min(1000 * Math.pow(2, attempt), 4000)
}

async function withBackoff<T>(
  fn: () => Promise<T>,
  maxAttempts = 2,
  canRetry?: () => boolean,
): Promise<T> {
  let lastErr: Error | null = null
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      return await fn()
    } catch (e) {
      lastErr = e as Error
      if (!shouldRetryModelCall({
        errorMessage: lastErr.message ?? '',
        attempt,
        maxAttempts,
        mayRetry: canRetry ? canRetry() : true,
      })) throw lastErr
      await new Promise(r => setTimeout(r, retryDelayMs(attempt)))
    }
  }
  throw lastErr ?? new Error('All retries failed')
}

// AI-ROUTER-FAILOVER-1 — this module used to keep its OWN weaker circuit
// breaker (aria_signal_cache, credit-exhaustion text match only), separate
// from the account-wide one in ../circuit-breaker.ts that ask/route.ts uses
// (aria_provider_incidents, trips on credit/rate-limit/5xx/timeout). Two
// independent breakers meant each discovered the same Anthropic outage on its
// own — the "6 failed AI calls per onboard" waste. Now consolidated onto the
// one shared breaker so every caller of callAnthropic/callAnthropicWithTools
// (ask/route.ts, ai-router.ts, model-router.ts, base-agent.ts, daily-briefing
// — 14+ call sites) sees the same open/closed state and, on failure, fails
// over to Gemini (already-proven provider, see ./gemini.ts) instead of just
// returning the caller's static fallback.
/**
 * MODEL-2 / SUBSTRATE move 2 — NEVER SILENT WHEN THE WHOLE ANSWER PATH FAILS.
 *
 * Measured 19 Dec 2026 in `aria_ai_calls`, last 30 days: 19 failed Claude calls (the retired Sonnet's
 * 404s) and 18 failed Gemini fallbacks (402, credits depleted) — and **zero** `aria_provider_incidents`
 * rows since 25 Oct. A 404 is not "unreachable", so the breaker never heard of it; each provider wrote
 * its own failure row and nothing anywhere said "this call got no answer at all".
 *
 * This writes that, three ways, reusing what exists (no new table):
 *   1. ONE `aria_ai_calls` row, agent_key `model_supply_down`, learning_signal `model_supply_down`,
 *      provider/role `other` (both in the live CHECK lists), model_id NULL so per-model call counts
 *      are not inflated. Queryable:  select * from aria_ai_calls where agent_key = 'model_supply_down'.
 *      Written even without a businessId (the column is nullable) — an unattributed outage row beats
 *      none.
 *   2. `recordTotalOutage` (aria_provider_incidents, `none_all_down`) — ONLY when the Anthropic error
 *      is provider-level. A single bad request (a 400 or 404 on one model) must not open the account-
 *      wide circuit and take every other lane off Claude.
 *   3. `sendAlert` at severity `high` (webhook + founder email/SMS, MONITOR-1), throttled to ONE an
 *      hour through the existing rate_limit_hit RPC. failClosed: if the limiter store itself is down
 *      no alert is sent rather than one per failing call; rows 1–2 still record it.
 */
export const ANSWER_PATH_DOWN_KEY = 'model_supply_down'

async function recordAnswerPathDown(
  params: CallParams,
  modelId: string,
  anthropicError: string,
  providerDown: boolean,
): Promise<void> {
  // BRAIN-SUBSTRATE-A P2 — name the OpenAI leg too when it was configured (and so was tried).
  const openaiLeg = isOpenAIFallbackConfigured() ? ' | openai fallback: failed' : ''
  const summary = `anthropic(${modelId}): ${anthropicError}${openaiLeg} | google fallback: failed`.slice(0, 500)
  console.error('[aria/anthropic] ANSWER PATH DOWN — primary and fallback both failed', { agentKey: params.agentKey, summary })
  try {
    const { error } = await supabaseAdmin.from('aria_ai_calls').insert({
      business_id: params.businessId ?? null,
      agent_key: ANSWER_PATH_DOWN_KEY,
      provider: 'other',
      role: 'other',
      model_id: null,
      input_tokens: 0, output_tokens: 0, success: false,
      error_message: summary,
      request_summary: params.agentKey,
      learning_signal: ANSWER_PATH_DOWN_KEY,
    })
    if (error) console.error('[aria/anthropic] model_supply_down row rejected', { reason: error.message })
  } catch (e) { console.error('[aria/anthropic] model_supply_down row failed', (e as Error).message) }
  if (providerDown) await recordTotalOutage(summary)
  try {
    const gate = await rateLimit(`alert:${ANSWER_PATH_DOWN_KEY}`, 1, 3600, { failClosed: true })
    if (gate.allowed) {
      await sendAlert({
        title: 'Aria answer path down: Claude and the Gemini fallback both failed',
        summary: `A model call returned no answer from either provider (lane: ${params.agentKey}). Further alerts are held for an hour; every occurrence is in aria_ai_calls where agent_key = '${ANSWER_PATH_DOWN_KEY}'.`,
        severity: 'high',
        details: { agent_key: params.agentKey, model_id: modelId, error: summary },
      })
    }
  } catch (e) { console.error('[aria/anthropic] model_supply_down alert failed', (e as Error).message) }
}

async function tryGeminiFallback<T>(
  params: CallParams,
  fallback: T,
  incidentId: string | undefined,
): Promise<{ data: T; raw: string; cost_cents: number; latency_ms: number; success: boolean; provider: 'google' | 'none'; stop_reason: string | null; input_tokens: number; output_tokens: number }> {
  const g = await callGemini({
    systemPrompt: params.systemPrompt,
    userPrompt: params.userPrompt,
    maxTokens: params.maxTokens,
    businessId: params.businessId,
    agentKey: params.agentKey,
    role: params.role,
    // M19 PHASE 4 — forward the temperature. It was dropped here, so a caller asking for a
    // deterministic answer silently got Gemini's sampled default the moment Anthropic was down
    // — which, since 21 Sep, is always.
    temperature: params.temperature,
  })
  if (!g.success) {
    return { data: fallback, raw: '', cost_cents: 0, latency_ms: g.latency_ms, success: false, provider: 'none', stop_reason: null, input_tokens: 0, output_tokens: 0 }
  }
  if (incidentId) void recordAnthropicFallbackProvider(incidentId, 'google')
  const data = parseLLMJsonOr<T>(g.raw, fallback, `aria/gemini-fallback/${params.agentKey}`)
  return { data, raw: g.raw, cost_cents: g.cost_cents, latency_ms: g.latency_ms, success: true, provider: 'google', stop_reason: null, input_tokens: 0, output_tokens: 0 }
}

type BackupResult<T> = { data: T; raw: string; cost_cents: number; latency_ms: number; success: boolean; provider: 'openai' | 'google' | 'none'; stop_reason: string | null; input_tokens: number; output_tokens: number }

/**
 * BRAIN-SUBSTRATE-A P2 (D1) — the OpenAI leg. Inert (returns `success:false`, no request, no row,
 * no console line) when OPENAI_API_KEY is unset; see providers/openai.ts for the request and its facts.
 */
async function tryOpenAIFallback<T>(
  params: CallParams,
  fallback: T,
  incidentId: string | undefined,
): Promise<BackupResult<T>> {
  const o = await callOpenAIFallback({
    systemPrompt: params.systemPrompt,
    userPrompt: params.userPrompt,
    maxTokens: params.maxTokens,
    businessId: params.businessId,
    agentKey: params.agentKey,
    role: params.role,
    timeoutMs: params.timeoutMs,
  })
  if (!o.success) {
    return { data: fallback, raw: '', cost_cents: o.cost_cents, latency_ms: o.latency_ms, success: false, provider: 'none', stop_reason: null, input_tokens: 0, output_tokens: 0 }
  }
  if (incidentId) void recordAnthropicFallbackProvider(incidentId, 'openai')
  const data = parseLLMJsonOr<T>(o.raw, fallback, `aria/openai-fallback/${params.agentKey}`)
  // The Responses API `status` is not Anthropic's stop_reason vocabulary; inventing a mapping would be
  // worse than saying "not known here", which is what null means to the truncation rail.
  return { data, raw: o.raw, cost_cents: o.cost_cents, latency_ms: o.latency_ms, success: true, provider: 'openai', stop_reason: null, input_tokens: o.input_tokens, output_tokens: o.output_tokens }
}

/**
 * BRAIN-SUBSTRATE-A P2 (D1) — THE BACKUP ORDER. OpenAI first when it is configured (the founder's
 * chosen backup; Gemini has been credit-depleted for weeks), then Gemini, unchanged. Gemini is NOT
 * removed (RULE 0): with no OpenAI key this is exactly the previous Gemini-only behaviour, call for
 * call. Each leg writes its own aria_ai_calls row with its own provider.
 */
async function tryBackupProviders<T>(
  params: CallParams,
  fallback: T,
  incidentId: string | undefined,
): Promise<BackupResult<T>> {
  let spent = 0
  if (isOpenAIFallbackConfigured()) {
    const o = await tryOpenAIFallback(params, fallback, incidentId)
    if (o.success) return o
    spent += o.cost_cents
  }
  const g = await tryGeminiFallback(params, fallback, incidentId)
  return { ...g, cost_cents: g.cost_cents + spent }
}

export async function callAnthropic<T = Record<string, unknown>>(
  params: CallParams,
  fallback: T,
): Promise<{
  data: T; raw: string; cost_cents: number; latency_ms: number; success: boolean
  provider: 'anthropic' | 'openai' | 'google' | 'none'
  /**
   * M13B PHASE 3 — WHY THE MODEL STOPPED, AND HOW MUCH IT WROTE. Returned rather than swallowed.
   *
   * WARNING — THE GATEWAY'S TRUNCATION CHECK WAS VACUOUS WITHOUT THIS, AND IT WAS PROVEN BY
   * OBSERVATION, NOT BY READING: `gateway.ts` called `inspectTruncation(res)` on THIS object,
   * which carried neither `stop_reason` nor `usage`. Run against the real returned shape it gave
   * `{hitCeiling:false, stopReason:null, outputTokens:null}` EVERY TIME, so `ok_at_ceiling` and
   * `truncated_mid_structure` — the two outcomes M8 built the rail for — were UNREACHABLE on the
   * plain path. The M13 test asserted only that the import existed: presence, not behaviour,
   * which is failure pattern #1 in this repo.
   *
   * The answer council could not move behind the wall until this was true, because its
   * lost-advisor and token-ceiling disclosure reads exactly these fields.
   *
   * Null on the Gemini path: there is no `stop_reason` there and inventing one would be worse than
   * admitting it. Gemini's `finishReason` is its own concept with its own inspector.
   */
  stop_reason: string | null
  input_tokens: number
  output_tokens: number
}> {
  await agentMaySpend() // M46 — inside an agent's run: has it reached the owner's limit?
  const modelId = MODEL_IDS[params.model]
  const t0 = Date.now()
  let inputTokens = 0, outputTokens = 0, cachedReadTokens = 0, cachedWriteTokens = 0
  let raw = '', success = true, errorMessage: string | null = null
  // M13B phase 3 — the model's own account of why it stopped, kept so the caller can be told.
  let stopReason: string | null = null
  let data: T = fallback

  const circuit = await isAnthropicCircuitOpen()
  if (circuit.open) {
    // BRAIN-SUBSTRATE-A P2 — OpenAI (when configured), then Gemini.
    const g = await tryBackupProviders(params, fallback, circuit.incidentId)
    // MODEL-2 / never silent — the circuit says Anthropic is down AND the fallback failed.
    if (!g.success) await recordAnswerPathDown(params, modelId, 'anthropic circuit open', true)
    return { ...g, latency_ms: Date.now() - t0, provider: g.success ? g.provider : 'none' }
  }

  try {
    const timeoutMs = params.timeoutMs ?? 30_000
    const ac = new AbortController()
    let hardTimerId: ReturnType<typeof setTimeout> | undefined
    const hardTimeout = new Promise<never>((_, rej) => {
      hardTimerId = setTimeout(() => {
        ac.abort()
        rej(new Error(`Anthropic call timed out after ${timeoutMs}ms`))
      }, timeoutMs)
    })
    // AI-GROUNDING-1 — image content block when the caller (runVisionOrMedia) supplies one;
    // every existing text-only caller is unaffected (imageBase64 is undefined for them).
    const userContent = params.imageBase64 && params.imageMimeType
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      ? ([
          { type: 'image', source: { type: 'base64', media_type: params.imageMimeType, data: params.imageBase64 } },
          { type: 'text', text: params.userPrompt },
        ] as any)
      : params.userPrompt
    const response = await Promise.race([
      withBackoff(() => client.messages.create(shapeRequestForModel<Anthropic.MessageCreateParamsNonStreaming>(modelId, {
        model: modelId,
        max_tokens: params.maxTokens ?? 800,
        // M13B phase 1 — forwarded ONLY when the caller set one, so every existing caller keeps the
        // API default exactly as before. Spread rather than `temperature: params.temperature`,
        // because sending an explicit `undefined` is not the same as sending nothing.
        ...(params.temperature !== undefined ? { temperature: params.temperature } : {}),
        system: [{
          type: 'text',
          text: params.systemPrompt,
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          cache_control: { type: 'ephemeral' } as any,
        }],
        messages: [{ role: 'user', content: userContent }],
      // FREE-DESIGN-1 — the client gives up at 35 s whatever the caller asked for, so a caller that allows longer says so here.
      }), { signal: ac.signal, ...(timeoutMs > 35_000 ? { timeout: timeoutMs } : {}) })),
      hardTimeout,
    ])
    clearTimeout(hardTimerId)
    // MODEL-2 — read text blocks BY TYPE. On a 5.5 model content[0] can be a thinking block, and
    // `content[0].text` would be undefined: an empty answer recorded as a success.
    raw = textOfContent(response.content)
    stopReason = (response as { stop_reason?: string | null }).stop_reason ?? null
    inputTokens = response.usage.input_tokens
    outputTokens = response.usage.output_tokens
    const usageAny = response.usage as unknown as Record<string, number>
    cachedReadTokens = Number(usageAny.cache_read_input_tokens) || 0
    cachedWriteTokens = Number(usageAny.cache_creation_input_tokens) || 0
    data = parseLLMJsonOr<T>(raw, fallback, `aria/anthropic/${params.agentKey}`)
    void recordAnthropicSuccess()
  } catch (e) {
    success = false
    errorMessage = (e as Error).message
  }

  const latency = Date.now() - t0
  const cost = computeCostCentsWithCache(modelId, inputTokens, outputTokens, cachedReadTokens, cachedWriteTokens)

  if (params.businessId) {
    try {
      // LOGGING-AUDIT-3 Part 3: check the returned error — .insert() resolves with {error}, never throws,
      // so an off-list role/provider (CHECK violation) was silently dropped before this.
      const { error: aiCallErr } = await supabaseAdmin.from('aria_ai_calls').insert({
        business_id: params.businessId,
        agent_key: params.agentKey,
        provider: 'anthropic',
        model_id: modelId,
        role: params.role,
        input_tokens: inputTokens + cachedReadTokens + cachedWriteTokens,
        output_tokens: outputTokens,
        latency_ms: latency,
        cost_usd_cents: cost,
        success,
        error_message: errorMessage,
        // PARITY-FEAT-1 P2 — a private chat's words never reach the AI-call log.
        request_summary: privateSafe(params.requestSummary ?? null),
        response_summary: cachedReadTokens > 0 ? `cached:${cachedReadTokens}r/${cachedWriteTokens}w` : null,
        cache_write_tokens: cachedWriteTokens,
        cache_read_tokens: cachedReadTokens,
      })
      if (aiCallErr) {
        console.error('[aria_ai_calls insert failed]', { agentKey: params.agentKey, role: params.role, reason: aiCallErr.message })
        // M13B PHASE 3 — LIFTED FROM THE ANSWER COUNCIL SO ITS CAPABILITY SURVIVES THE MIGRATION.
        // The council's own logger wrote this row when its insert was REJECTED (COUNCIL-LOG-FIX-1),
        // which is how a CHECK rejection becomes queryable without Vercel log access. Deleting the
        // council's logger without moving this here would have been a downgrade. Now every caller
        // through the provider gets it, not only the one that thought of it.
        // role='other' + provider='other' are both in the verified pg_constraint CHECK lists.
        // W6 — and the rail caught this line, correctly, on the way in. The council's original
        // discarded this result; that copy was grandfathered, mine was a new line, and a fallback
        // whose own failure is invisible is not a fallback. If even THIS is rejected there is
        // nowhere left to write, so the console is the honest last resort.
        const { error: fallbackErr } = await supabaseAdmin.from('aria_ai_calls').insert({
          business_id: params.businessId,
          agent_key: 'ai_log_failure',
          provider: 'other',
          role: 'other',
          input_tokens: 0, output_tokens: 0, success: false,
          request_summary: params.agentKey,
          learning_signal: ('ai_log_rejected:' + aiCallErr.message).slice(0, 120),
        })
        if (fallbackErr) console.error('[aria_ai_calls] the FALLBACK row was rejected too', { agentKey: params.agentKey, reason: fallbackErr.message })
      }
    } catch { /* non-fatal — table may not exist yet */ }
  }

  // AI-ROUTER-FAILOVER-1 — Anthropic failed: record the failure (may trip the
  // shared circuit for every other caller) and fail over to Gemini before
  // handing back the caller's static fallback, so a single Anthropic outage
  // doesn't surface as "no answer" while Gemini is healthy.
  if (!success) {
    const tripped = isAnthropicUnreachable(errorMessage) ? await recordAnthropicFailure(errorMessage ?? '') : { tripped: false, incidentId: undefined }
    // BRAIN-SUBSTRATE-A P2 — OpenAI (when configured), then Gemini.
    const g = await tryBackupProviders(params, fallback, tripped.incidentId)
    if (g.success) {
      return { data: g.data, raw: g.raw, cost_cents: cost + g.cost_cents, latency_ms: Date.now() - t0, success: true, provider: g.provider, stop_reason: null, input_tokens: inputTokens, output_tokens: outputTokens }
    }
    // MODEL-2 / never silent — the primary AND the fallback both failed. Each wrote its own failure
    // row already; this writes the one row that says "the answer path returned nothing".
    await recordAnswerPathDown(params, modelId, errorMessage ?? 'unknown error', isAnthropicUnreachable(errorMessage))
    return { data, raw, cost_cents: cost, latency_ms: Date.now() - t0, success: false, provider: 'none', stop_reason: stopReason, input_tokens: inputTokens, output_tokens: outputTokens }
  }

  return { data, raw, cost_cents: cost, latency_ms: latency, success, provider: 'anthropic', stop_reason: stopReason, input_tokens: inputTokens, output_tokens: outputTokens }
}

import type { Tool } from '@anthropic-ai/sdk/resources/messages'
import { linkAbort } from '@/lib/aria/abort-link'

/**
 * S1 PHASE 1 — the owner pressed Stop. This is NOT a failure and must never be reported as one:
 * whatever streamed is a real partial answer, and the turn is persisted marked incomplete.
 * Distinct from a timeout (which is a failure) and from a network drop (which is retryable).
 */
export class AbortedByCaller extends Error {
  readonly aborted = true
  constructor() {
    super('Generation stopped by the caller')
    this.name = 'AbortedByCaller'
  }
}

interface ToolLoopParams {
  model: keyof typeof MODEL_IDS
  systemPrompt: string
  userPrompt: string | unknown[]
  priorMessages?: Array<{ role: 'user' | 'assistant'; content: string }>
  tools: Tool[]
  executeTool: (name: string, input: unknown) => Promise<unknown>
  maxTokens?: number
  /**
   * MS16 PHASE 4 — REAL token streaming. When provided, each model turn runs through the SDK's
   * streaming API and every text delta fires this callback AS IT ARRIVES. The loop is otherwise
   * untouched: finalMessage() resolves to the same shape messages.create() returns, so tool turns,
   * usage accounting, caching and the circuit breaker all behave identically.
   *
   * Chunking an already-complete string would have been easier and would have been a lie — the
   * owner would see a typewriter effect over an answer that took just as long to arrive.
   */
  onToken?: (text: string) => void
  /**
   * S1 PHASE 1 — THE CALLER'S CANCELLATION, PROPAGATED INTO THE SDK CALL.
   *
   * Without this a client "stop" is a DISCONNECT, not a cancellation: the browser stops listening
   * but the model keeps generating and the tokens are still billed. Linking the caller's signal to
   * this iteration's AbortController is what makes stop actually stop.
   */
  signal?: AbortSignal
  maxIterations?: number
  thinking?: { enabled: boolean; budget_tokens?: number }
  businessId?: string
  agentKey: AgentKey
  role: AgentRole
  timeoutMs?: number
  toolChoice?: { type: 'tool'; name: string } | { type: 'auto' }
  requestSummary?: string
  /**
   * MIND-1 — a turn that looks several things up: the question and each round of results are cached so
   * later rounds read them back at a tenth of the price; look-ups asked for together run together; and the
   * last round is told to answer, so the loop can never end on a tool call with nothing written.
   */
  deep?: boolean
}

export interface ToolLoopResult {
  raw: string
  tool_calls: Array<{ name: string; input: unknown; result: unknown; ms: number }>
  iterations: number
  thinking_tokens: number
  cost_cents: number
  latency_ms: number
  success: boolean
  /** Populated when success=false — lets callers classify transient (529/timeout) vs hard (auth) failures. */
  error_message?: string | null
}

/** The question with a cache mark on its last block, so later rounds of the same turn read it back. */
export function withCacheMark(prompt: string | unknown[]): unknown[] {
  const blocks = typeof prompt === 'string' ? [{ type: 'text', text: prompt }] : [...prompt]
  const last = blocks[blocks.length - 1]
  if (last && typeof last === 'object') blocks[blocks.length - 1] = { ...(last as object), cache_control: { type: 'ephemeral' } }
  return blocks
}

export async function callAnthropicWithTools(params: ToolLoopParams): Promise<ToolLoopResult> {
  await agentMaySpend()
  const modelId = MODEL_IDS[params.model]
  const t0 = Date.now()
  let totalInputTokens = 0, totalOutputTokens = 0, totalCachedRead = 0, totalCachedWrite = 0
  let raw = '', success = true, errorMessage: string | null = null
  const toolCalls: Array<{ name: string; input: unknown; result: unknown; ms: number }> = []
  let thinkingTokensTotal = 0

  // Tool-calling has no Gemini equivalent here (different function-calling
  // schema) — this shares circuit STATE with callAnthropic so an outage
  // discovered by either is visible to both, but callers of the tool loop
  // (e.g. ask/route.ts) already run their own no-tools grounded fallback
  // (degradedGroundedAnswer) when this returns success:false.
  if ((await isAnthropicCircuitOpen()).open) {
    return {
      raw: '', tool_calls: [], iterations: 0, thinking_tokens: 0, cost_cents: 0,
      latency_ms: Date.now() - t0, success: false, error_message: 'anthropic_unreachable',
    }
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const messages: any[] = [
    ...(params.priorMessages ?? []),
    { role: 'user', content: params.deep ? withCacheMark(params.userPrompt) : params.userPrompt },
  ]
  const maxIter = params.maxIterations ?? 5

  try {
    for (let iter = 0; iter < maxIter; iter++) {
      // ASK-ARIA-COST-AND-FALLBACK (FIX 2) — stabilise the cache prefix: cache the tool definitions (large,
      // rarely change within a conversation) by putting a cache_control breakpoint on the LAST tool. This makes
      // the whole tools block a cache-READ prefix segment across turns instead of re-paying for it every turn
      // (the data showed cache_write rotating ~21k). The system block keeps its own breakpoint.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const cachedTools: any[] = params.tools.length > 0
        ? params.tools.map((t, i) => i === params.tools.length - 1 ? { ...t, cache_control: { type: 'ephemeral' } } : t)
        : params.tools
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let requestBody: any = {
        model: modelId,
        max_tokens: params.maxTokens ?? 2048,
        system: [{
          type: 'text',
          text: params.systemPrompt,
          cache_control: { type: 'ephemeral' },
        }],
        tools: cachedTools,
        messages,
        ...(params.toolChoice ? { tool_choice: params.toolChoice } : {}),
        ...(params.deep && iter === maxIter - 1 ? { tool_choice: { type: 'none' } } : {}),
      }
      if (params.thinking?.enabled) {
        const budget = Math.max(1024, params.thinking.budget_tokens ?? 2000)
        requestBody.thinking = { type: 'enabled', budget_tokens: budget }
        if (requestBody.max_tokens < budget + 1024) requestBody.max_tokens = budget + 1024
      }

      // MODEL-2 — strip what this model rejects (sampling params, `enabled` thinking, forced
      // tool_choice on Opus/Sonnet 5.5). Unchanged object for every 4.x model.
      requestBody = shapeRequestForModel(modelId, requestBody)

      // S1 PHASE 1 — if the caller already gave up, do not start another model turn at all.
      if (params.signal?.aborted) throw new AbortedByCaller()

      const iterTimeoutMs = params.timeoutMs ?? 45_000
      const iterAc = new AbortController()

      // Link the caller's signal to THIS iteration's controller, so an abort from the route
      // reaches `client.messages.stream(...)`/`create(...)` and the provider stops generating.
      // linkAbort lives in lib/aria/abort-link.ts so the mechanism has a real unit test rather
      // than a grep assertion.
      const unlinkCallerAbort = linkAbort(params.signal, iterAc)

      let iterTimerId: ReturnType<typeof setTimeout> | undefined
      const iterHardTimeout = new Promise<never>((_, rej) => {
        iterTimerId = setTimeout(() => {
          iterAc.abort()
          rej(new Error(`Anthropic call timed out after ${iterTimeoutMs}ms`))
        }, iterTimeoutMs)
      })
      // M13B phase 1 — set the instant ANY delta reaches the caller. Once true this turn can never
      // be retried: a second stream would replay the answer from the start and the owner would read
      // it twice. Scoped per iteration, because each tool-loop turn is its own stream.
      let deliveredToClient = false
      const response = await Promise.race([
        withBackoff(async () => {
          if (!params.onToken) return client.messages.create(requestBody, { signal: iterAc.signal, timeout: iterTimeoutMs })
          // Streaming turn: deltas reach the caller immediately; finalMessage() gives the loop
          // exactly what messages.create() would have.
          const streamed = client.messages.stream(requestBody, { signal: iterAc.signal })
          streamed.on('text', (delta: string) => {
            deliveredToClient = true
            try { params.onToken!(delta) } catch { /* a broken sink must never kill the turn */ }
          })
          return streamed.finalMessage()
        }, 2, () => !deliveredToClient),
        iterHardTimeout,
      ])
      clearTimeout(iterTimerId)
      unlinkCallerAbort()

      totalInputTokens += response.usage.input_tokens
      totalOutputTokens += response.usage.output_tokens
      const usageAny = response.usage as unknown as Record<string, number>
      totalCachedRead += Number(usageAny.cache_read_input_tokens) || 0
      totalCachedWrite += Number(usageAny.cache_creation_input_tokens) || 0

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const content = response.content as any[]
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const thinkingBlocks = content.filter((b: any) => b.type === 'thinking' || b.type === 'redacted_thinking')
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      thinkingTokensTotal += thinkingBlocks.reduce((sum: number, b: any) => {
        const t = b.thinking
        return sum + (typeof t === 'string' ? Math.ceil(t.length / 4) : 0)
      }, 0)
      raw = content.filter(b => b.type === 'text').map(b => b.text as string).join('\n')
      const toolUseBlocks = content.filter(b => b.type === 'tool_use')

      if (response.stop_reason !== 'tool_use' || toolUseBlocks.length === 0) break

      messages.push({ role: 'assistant', content })

      const toolResults = []
      const run = async (block: { name: string; input: unknown }) => {
        const ts = Date.now()
        let result: unknown
        try { result = await params.executeTool(block.name, block.input) }
        catch (e) { result = { error: (e as Error).message } }
        return { result, ms: Date.now() - ts }
      }
      const together = params.deep ? await Promise.all(toolUseBlocks.map(run)) : null
      for (const [i, block] of toolUseBlocks.entries()) {
        const { result, ms } = together ? together[i] : await run(block)
        toolCalls.push({ name: block.name, input: block.input, result, ms })
        toolResults.push({ type: 'tool_result', tool_use_id: block.id, content: JSON.stringify(result).slice(0, 50_000) })
      }
      if (params.deep) {
        // Four marks are allowed: tools, system, the question, and the newest results.
        for (const m of messages.slice(1)) if (Array.isArray(m.content)) for (const b of m.content) if (b?.type === 'tool_result') delete b.cache_control
        const newest = toolResults[toolResults.length - 1] as Record<string, unknown> | undefined
        if (newest) newest.cache_control = { type: 'ephemeral' }
      }
      messages.push({ role: 'user', content: toolResults })
    }
    void recordAnthropicSuccess()
  } catch (e) {
    success = false
    errorMessage = (e as Error).message
    if (isAnthropicUnreachable(errorMessage)) void recordAnthropicFailure(errorMessage)
  }

  const latency = Date.now() - t0
  const cost = computeCostCentsWithCache(modelId, totalInputTokens, totalOutputTokens, totalCachedRead, totalCachedWrite)

  if (params.businessId) {
    try {
      // LOGGING-AUDIT-3 Part 3: check the returned error (insert resolves with {error}, never throws)
      const { error: aiCallErr } = await supabaseAdmin.from('aria_ai_calls').insert({
        business_id: params.businessId, agent_key: params.agentKey,
        provider: 'anthropic', model_id: modelId, role: params.role,
        input_tokens: totalInputTokens + totalCachedRead + totalCachedWrite,
        output_tokens: totalOutputTokens, latency_ms: latency, cost_usd_cents: cost,
        success, error_message: errorMessage,
        // PARITY-FEAT-1 P2 — a private chat's words never reach the AI-call log.
        request_summary: privateSafe(params.requestSummary ?? null),
        response_summary: `tools:${toolCalls.length}/iter:${Math.max(1, toolCalls.length)}/think:${thinkingTokensTotal}`,
        cache_write_tokens: totalCachedWrite, cache_read_tokens: totalCachedRead,
      })
      if (aiCallErr) console.error('[aria_ai_calls insert failed]', { agentKey: params.agentKey, role: params.role, reason: aiCallErr.message })
    } catch (e) { console.error('[non-fatal]', e) }
  }

  // MIND-1 — the strong model refused the request itself (a rule of its own, a retired id). That is not an outage, so
  // the older model answers with the same tools instead of the owner getting "try again". Its row above says why.
  if (!success && params.model === 'mind' && toolCalls.length === 0 && /\b(400|404)\b|invalid_request|not_found/i.test(errorMessage ?? '')) {
    console.error('[aria/anthropic] the mind model refused the request; answering with Haiku 4.5:', errorMessage)
    return callAnthropicWithTools({ ...params, model: 'haiku' })
  }

  return { raw, tool_calls: toolCalls, iterations: toolCalls.length, thinking_tokens: thinkingTokensTotal, cost_cents: cost, latency_ms: latency, success, error_message: errorMessage }
}
