import { supabaseAdmin } from '@/lib/supabase-admin'
import { parseLLMJsonOr } from '@/lib/ai-json'
import { callAnthropic, callAnthropicWithTools, type ToolLoopResult } from './providers/anthropic'
import { safeAIOutput } from './ai-output-guard'
import { guardOutput, numbersIn, checkEstimateHonesty } from './ground-guard'
import { buildContract, type ContractFigure, type RecommendedAction, type AriaIntelligenceContract } from './contract'
import type { AgentKey, AgentRole } from './types'
import type { Tool } from '@anthropic-ai/sdk/resources/messages'

// AI-GROUNDING-1 — five canonical, purpose-scoped entry points for every new or migrated LLM call
// site in this app. Each is a thin wrapper over the existing callAnthropic/callAnthropicWithTools
// (which already provide cost logging to aria_ai_calls, the shared circuit breaker, and
// Anthropic→Gemini failover — see providers/anthropic.ts) plus a purpose-specific system-prompt
// suffix and output-safety pass. Nothing here replaces callAnthropic; every function below still
// goes through it, so cost/audit logging is inherited for free, not reimplemented.
//
// Callers keep their own AgentKey/AgentRole (per-feature cost attribution stays intact in
// aria_ai_calls — RULE 11) — these wrappers add grounding/validation/safety on top, they don't
// collapse every caller onto one shared tag.

const ANTI_HALLUCINATION = `
ANTI-HALLUCINATION (non-negotiable):
- Every number, date, name, and factual claim you state MUST come from the data given to you below. Never invent, round, guess, or estimate a figure that wasn't provided.
- If you don't know today's date, don't state one — the caller will tell you the real date explicitly if it matters; never guess a date from training-data assumptions.
- Absence of data is not zero and is not "none" — if something wasn't provided, don't claim a value for it either way.
- If the data given doesn't support answering part of the request, say so plainly rather than filling the gap with a plausible-sounding guess.`

// INTEL-TRUTH-1 — figures the caller has typed as Grounding==='estimated' (a forecast/projection,
// e.g. a CLV prediction or a churn score) get an explicit honesty instruction: they must be framed
// as estimates, never stated as if they were a settled, verified fact. This is the prompt-side half
// of the enforcement; checkEstimateHonesty() below is the output-side check.
function estimateHonestyInstruction(estimatedValues?: number[]): string {
  if (!estimatedValues?.length) return ''
  const list = [...new Set(estimatedValues)].slice(0, 30).join(', ')
  return `\n\nESTIMATE HONESTY (non-negotiable): the following figures in REAL DATA are ESTIMATES, FORECASTS, or PROJECTIONS — not confirmed facts: ${list}. Whenever you state one of these, use clear estimate language ("estimated", "projected", "approximately", "likely", "forecast") — never present it as a settled or guaranteed fact.`
}

function withGrounding(systemPrompt: string, groundTruth?: Record<string, unknown> | string, estimatedValues?: number[]): string {
  const truthBlock = groundTruth
    ? `\n\nREAL DATA (the only source of truth for this task — do not use anything outside it):\n${typeof groundTruth === 'string' ? groundTruth : JSON.stringify(groundTruth).slice(0, 6000)}`
    : ''
  return systemPrompt + ANTI_HALLUCINATION + truthBlock + estimateHonestyInstruction(estimatedValues)
}

// INTEL-COMPUTE-1 — structural numeric guard, wired into all 5 entry points below so every caller
// (existing and future) is checked by construction, not opt-in per route the way ground-guard.ts's
// guardOutput() was before this. JSON-shaped entry points run it in 'flag' mode (audit-only, via
// guardOutput's own aria_ai_calls log — never mutates, so a JSON response can never be corrupted by a
// guard pass) since the model may legitimately restate a real ground-truth figure inside a JSON field
// and flag mode still logs when a figure DOESN'T match. runCustomerFacingCopy is plain prose, so it
// actively redacts (never lets an ungrounded $/%/count figure reach a real customer).
function groundTruthValues(groundTruth?: Record<string, unknown> | string): number[] {
  if (!groundTruth) return []
  return numbersIn(typeof groundTruth === 'string' ? groundTruth : JSON.stringify(groundTruth))
}

// INTEL-CONTRACT-1 — now returns the flagged (ungrounded) values instead of discarding them, so
// callers can surface them as the contract's uncertainties[] — the same guard pass, just no longer
// throwing away information the contract needs.
async function auditUngroundedNumbers(text: string, groundTruth: Record<string, unknown> | string | undefined, businessId: string | undefined, surface: string): Promise<number[]> {
  if (!groundTruth || !text) return []
  try {
    const result = await guardOutput(text, groundTruthValues(groundTruth), { mode: 'flag', businessId, surface })
    return result.flagged
  } catch { return [] /* non-fatal — audit only, never blocks the response */ }
}

// INTEL-TRUTH-1 — JSON-shaped entry points run this in audit-only 'flag' mode (same reasoning as
// auditUngroundedNumbers above: mutating a JSON response risks corrupting UI-rendered structure).
async function auditEstimateHonesty(text: string, estimatedValues: number[] | undefined, businessId: string | undefined, surface: string): Promise<void> {
  if (!estimatedValues?.length || !text) return
  try {
    await checkEstimateHonesty(text, estimatedValues, { mode: 'flag', businessId, surface })
  } catch { /* non-fatal — audit only, never blocks the response */ }
}

interface BaseParams {
  model?: 'haiku' | 'sonnet' | 'opus'
  systemPrompt: string
  userPrompt: string
  maxTokens?: number
  businessId?: string
  agentKey: AgentKey
  role: AgentRole
  /** Real business data to inject as an explicit "only source of truth" block — RULE9 grounding. */
  groundTruth?: Record<string, unknown> | string
  /** INTEL-TRUTH-1 — the subset of numeric values within groundTruth that are Grounding==='estimated'
   * (forecasts/projections, e.g. a CLV prediction or churn score) rather than verified/derived facts.
   * Wired into the prompt as an explicit honesty instruction and checked against the model's output
   * so an estimate is never presented as if it were a settled fact. */
  estimatedValues?: number[]
  timeoutMs?: number
  /** INTEL-CONTRACT-1 — the real compute-engine figures backing this response, already truth-typed
   * by INTEL-TRUTH-1 (each carries its own Provenance/Grounding). Never computed here — the caller
   * is the one who called the compute engine and knows what backs their prompt's ground truth. */
  contractFigures?: ContractFigure[]
  recommendedActions?: RecommendedAction[]
}

export interface GroundedResult<T> {
  data: T
  raw: string
  success: boolean
  cost_cents: number
  latency_ms: number
  provider: 'anthropic' | 'openai' | 'google' | 'none'
  /** INTEL-CONTRACT-1 — the Aria Intelligence Contract retained behind this response: the same
   * facts/calculations/assumptions/confidence/provenance the UI's default prose view doesn't show,
   * available for an owner-facing "how Aria knows this" panel or any downstream audit consumer. */
  contract: AriaIntelligenceContract
}

/**
 * 1. runGroundedAnalysis — background insight/recommendation shown to the BUSINESS OWNER to read or
 * act on manually (dashboard cards, reports, forecasts). JSON output, parsed with the caller's
 * fallback shape.
 */
export async function runGroundedAnalysis<T = Record<string, unknown>>(
  params: BaseParams & { fallback: T; shape?: 'object' | 'array' },
): Promise<GroundedResult<T>> {
  const resp = await callAnthropic<T>({
    model: params.model ?? 'haiku',
    agentKey: params.agentKey,
    role: params.role,
    businessId: params.businessId,
    maxTokens: params.maxTokens ?? 1500,
    timeoutMs: params.timeoutMs,
    systemPrompt: withGrounding(params.systemPrompt, params.groundTruth, params.estimatedValues),
    userPrompt: params.userPrompt,
  }, params.fallback)
  // AI-OUTPUT-INTEGRITY-1 — route the model's raw text through the shared scaffold/empty guard
  // before it's ever parsed into structured data, so a leaked internal-prompt artifact can't
  // survive into `data` the way BRIEF-INTEGRITY-1's raw prose glue-on did for briefings.
  const guarded = safeAIOutput(resp.raw, '', { label: `grounded/analysis/${params.agentKey}` })
  const ungrounded = await auditUngroundedNumbers(guarded, params.groundTruth, params.businessId, `grounded/analysis/${params.agentKey}`)
  await auditEstimateHonesty(guarded, params.estimatedValues, params.businessId, `grounded/analysis/${params.agentKey}`)
  const cleaned = guarded.replace(/^```(?:json)?\s*/m, '').replace(/\s*```\s*$/m, '').trim()
  const data = cleaned ? parseLLMJsonOr<T>(cleaned, resp.data, `grounded/${params.agentKey}`, params.shape ?? 'object') : resp.data
  const contract = buildContract({ answer: guarded, figures: params.contractFigures, recommendedActions: params.recommendedActions, ungroundedValues: ungrounded })
  return { data, raw: resp.raw, success: resp.success, cost_cents: resp.cost_cents, latency_ms: resp.latency_ms, provider: resp.provider, contract }
}

/**
 * 2. runCustomerFacingCopy — prose that an end CUSTOMER will read directly (receipts, SMS/email
 * replies, marketing copy, public text). Plain-text output (not JSON) plus a content-safety pass
 * (AI-OUTPUT-INTEGRITY-1: the shared safeAIOutput() guard, which now also carries this function's
 * original leak-pattern regexes — see GENERIC_SCAFFOLD_MARKERS in ai-output-guard.ts) that refuses
 * to ship an obvious leak/placeholder/scaffold artifact (better an empty result than a broken send).
 */
export async function runCustomerFacingCopy(
  params: BaseParams & { fallback: string },
): Promise<GroundedResult<string> & { safe: boolean }> {
  const resp = await callAnthropic<string>({
    model: params.model ?? 'haiku',
    agentKey: params.agentKey,
    role: params.role,
    businessId: params.businessId,
    maxTokens: params.maxTokens ?? 600,
    timeoutMs: params.timeoutMs,
    systemPrompt: withGrounding(params.systemPrompt, params.groundTruth, params.estimatedValues) + '\n\nThis text goes DIRECTLY to a customer — no markdown, no placeholders, no internal jargon, no mention of AI/prompts/systems. Plain, warm, Australian English prose only.',
    userPrompt: params.userPrompt,
  }, params.fallback)
  let guarded = safeAIOutput(resp.raw, '', { label: `grounded/customer-facing/${params.agentKey}` })
  if (params.groundTruth && guarded) {
    guarded = (await guardOutput(guarded, groundTruthValues(params.groundTruth), {
      mode: 'redact', businessId: params.businessId, surface: `grounded/customer-facing/${params.agentKey}`,
    }).catch(() => ({ text: guarded }))).text
  }
  // INTEL-TRUTH-1 — prose is redact-safe (unlike JSON, stripping a bare number here can't corrupt a
  // rendered structure), so an unhedged estimate is actively stripped rather than only flagged.
  if (params.estimatedValues?.length && guarded) {
    guarded = (await checkEstimateHonesty(guarded, params.estimatedValues, {
      mode: 'redact', businessId: params.businessId, surface: `grounded/customer-facing/${params.agentKey}`,
    }).catch(() => ({ text: guarded }))).text
  }
  const safe = resp.success && guarded.length > 0
  const finalText = safe ? guarded : params.fallback
  const contract = buildContract({ answer: finalText, figures: params.contractFigures, recommendedActions: params.recommendedActions })
  return { data: finalText, raw: resp.raw, success: resp.success, cost_cents: resp.cost_cents, latency_ms: resp.latency_ms, provider: resp.provider, safe, contract }
}

interface AuditEntry {
  action_type: string
  entity_type: string
  entity_ids: string[]
  before_state: Record<string, unknown>
  after_state: Record<string, unknown>
  triggered_by: string
  message_excerpt?: string
}

/**
 * 3. runActionPlanner — the LLM's output drives a write/mutation or an automated decision WITHOUT a
 * human reviewing it first (cron-driven classification, auto-sent actions). Beyond the usual
 * aria_ai_calls cost log, callers may optionally supply `auditLog` to also record the decision in
 * aria_action_log (before/after state) — the same append-only trail the daily-briefing route already
 * uses for its overdue-invoice flag. Optional (not every autonomous decision has a clean entity
 * before/after shape) but available so every migrated site CAN get one, not just cost-logged.
 */
export async function runActionPlanner<T = Record<string, unknown>>(
  params: BaseParams & { fallback: T; shape?: 'object' | 'array'; tools?: Tool[]; executeTool?: (name: string, input: unknown) => Promise<unknown>; auditLog?: AuditEntry },
): Promise<GroundedResult<T> | (ToolLoopResult & { data: T })> {
  const groundedSystem = withGrounding(params.systemPrompt, params.groundTruth, params.estimatedValues) + '\n\nThis output will be acted on AUTOMATICALLY, with no human review before it takes effect — be conservative, and prefer no action over a guessed one.'

  if (params.tools?.length && params.executeTool) {
    const loop = await callAnthropicWithTools({
      model: params.model ?? 'haiku',
      agentKey: params.agentKey,
      role: params.role,
      businessId: params.businessId,
      maxTokens: params.maxTokens ?? 1500,
      timeoutMs: params.timeoutMs,
      systemPrompt: groundedSystem,
      userPrompt: params.userPrompt,
      tools: params.tools,
      executeTool: params.executeTool,
    })
    const guardedLoop = safeAIOutput(loop.raw, '', { label: `grounded/action-planner/${params.agentKey}` })
    const ungroundedLoop = await auditUngroundedNumbers(guardedLoop, params.groundTruth, params.businessId, `grounded/action-planner/${params.agentKey}`)
    await auditEstimateHonesty(guardedLoop, params.estimatedValues, params.businessId, `grounded/action-planner/${params.agentKey}`)
    const cleaned = guardedLoop.replace(/^```(?:json)?\s*/m, '').replace(/\s*```\s*$/m, '').trim()
    const data = cleaned ? parseLLMJsonOr<T>(cleaned, params.fallback, `grounded/action-planner/${params.agentKey}`, params.shape ?? 'object') : params.fallback
    if (params.auditLog && loop.success) await writeActionAudit(params.businessId, params.auditLog)
    const contractLoop = buildContract({ answer: guardedLoop, figures: params.contractFigures, recommendedActions: params.recommendedActions, ungroundedValues: ungroundedLoop, actionAlreadyExecuted: !!(params.auditLog && loop.success) })
    return { ...loop, data, contract: contractLoop }
  }

  const resp = await callAnthropic<T>({
    model: params.model ?? 'haiku',
    agentKey: params.agentKey,
    role: params.role,
    businessId: params.businessId,
    maxTokens: params.maxTokens ?? 1500,
    timeoutMs: params.timeoutMs,
    systemPrompt: groundedSystem,
    userPrompt: params.userPrompt,
  }, params.fallback)
  const guarded = safeAIOutput(resp.raw, '', { label: `grounded/action-planner/${params.agentKey}` })
  const ungrounded = await auditUngroundedNumbers(guarded, params.groundTruth, params.businessId, `grounded/action-planner/${params.agentKey}`)
  await auditEstimateHonesty(guarded, params.estimatedValues, params.businessId, `grounded/action-planner/${params.agentKey}`)
  const cleaned = guarded.replace(/^```(?:json)?\s*/m, '').replace(/\s*```\s*$/m, '').trim()
  const data = cleaned ? parseLLMJsonOr<T>(cleaned, resp.data, `grounded/action-planner/${params.agentKey}`, params.shape ?? 'object') : resp.data
  if (params.auditLog && resp.success) await writeActionAudit(params.businessId, params.auditLog)
  const contract = buildContract({ answer: guarded, figures: params.contractFigures, recommendedActions: params.recommendedActions, ungroundedValues: ungrounded, actionAlreadyExecuted: !!(params.auditLog && resp.success) })
  return { data, raw: resp.raw, success: resp.success, cost_cents: resp.cost_cents, latency_ms: resp.latency_ms, provider: resp.provider, contract }
}

async function writeActionAudit(businessId: string | undefined, entry: AuditEntry): Promise<void> {
  if (!businessId) return
  try {
    const { error } = await supabaseAdmin.from('aria_action_log').insert({
      business_id: businessId,
      action_type: entry.action_type,
      entity_type: entry.entity_type,
      entity_ids: entry.entity_ids,
      before_state: entry.before_state,
      after_state: entry.after_state,
      triggered_by: entry.triggered_by,
      message_excerpt: entry.message_excerpt ?? null,
      executed_at: new Date().toISOString(),
    })
    if (error) console.error('[grounded/action-planner] aria_action_log insert failed:', error.message)
  } catch (e) { console.error('[non-fatal]', e) }
}

/**
 * 4. runBackgroundAgent — internal/background cron work that isn't owner-facing analysis and isn't
 * an autonomous mutation either (memory extraction/summarisation, internal classification feeding
 * another pipeline stage, batch pre-processing). The least constrained of the five — still grounded
 * and logged, without the customer-facing safety pass or the action-planner audit trail.
 */
export async function runBackgroundAgent<T = Record<string, unknown>>(
  params: BaseParams & { fallback: T; shape?: 'object' | 'array' },
): Promise<GroundedResult<T>> {
  const resp = await callAnthropic<T>({
    model: params.model ?? 'haiku',
    agentKey: params.agentKey,
    role: params.role,
    businessId: params.businessId,
    maxTokens: params.maxTokens ?? 1200,
    timeoutMs: params.timeoutMs,
    systemPrompt: withGrounding(params.systemPrompt, params.groundTruth, params.estimatedValues),
    userPrompt: params.userPrompt,
  }, params.fallback)
  const guarded = safeAIOutput(resp.raw, '', { label: `grounded/background/${params.agentKey}` })
  const ungrounded = await auditUngroundedNumbers(guarded, params.groundTruth, params.businessId, `grounded/background/${params.agentKey}`)
  await auditEstimateHonesty(guarded, params.estimatedValues, params.businessId, `grounded/background/${params.agentKey}`)
  const cleaned = guarded.replace(/^```(?:json)?\s*/m, '').replace(/\s*```\s*$/m, '').trim()
  const data = cleaned ? parseLLMJsonOr<T>(cleaned, resp.data, `grounded/background/${params.agentKey}`, params.shape ?? 'object') : resp.data
  const contract = buildContract({ answer: guarded, figures: params.contractFigures, recommendedActions: params.recommendedActions, ungroundedValues: ungrounded })
  return { data, raw: resp.raw, success: resp.success, cost_cents: resp.cost_cents, latency_ms: resp.latency_ms, provider: resp.provider, contract }
}

/**
 * 5. runVisionOrMedia — image input analysis (receipt/document OCR, photo understanding). Routes
 * through callAnthropic's image content-block support (AI-GROUNDING-1 addition to providers/
 * anthropic.ts — additive, every existing text-only caller is unaffected). Does NOT cover image/video
 * GENERATION (Higgsfield/Remotion studio routes) — that's a different system with its own provider
 * and is out of scope here; see AI-GROUNDING-1-REPORT.md's filed list.
 */
export async function runVisionOrMedia<T = Record<string, unknown>>(
  params: BaseParams & { fallback: T; shape?: 'object' | 'array'; imageBase64: string; imageMimeType: string },
): Promise<GroundedResult<T>> {
  const resp = await callAnthropic<T>({
    model: params.model ?? 'sonnet',
    agentKey: params.agentKey,
    role: params.role,
    businessId: params.businessId,
    maxTokens: params.maxTokens ?? 1500,
    timeoutMs: params.timeoutMs,
    systemPrompt: withGrounding(params.systemPrompt, params.groundTruth, params.estimatedValues),
    userPrompt: params.userPrompt,
    imageBase64: params.imageBase64,
    imageMimeType: params.imageMimeType,
  }, params.fallback)
  const guarded = safeAIOutput(resp.raw, '', { label: `grounded/vision/${params.agentKey}` })
  const ungrounded = await auditUngroundedNumbers(guarded, params.groundTruth, params.businessId, `grounded/vision/${params.agentKey}`)
  await auditEstimateHonesty(guarded, params.estimatedValues, params.businessId, `grounded/vision/${params.agentKey}`)
  const cleaned = guarded.replace(/^```(?:json)?\s*/m, '').replace(/\s*```\s*$/m, '').trim()
  const data = cleaned ? parseLLMJsonOr<T>(cleaned, resp.data, `grounded/vision/${params.agentKey}`, params.shape ?? 'object') : resp.data
  const contract = buildContract({ answer: guarded, figures: params.contractFigures, recommendedActions: params.recommendedActions, ungroundedValues: ungrounded })
  return { data, raw: resp.raw, success: resp.success, cost_cents: resp.cost_cents, latency_ms: resp.latency_ms, provider: resp.provider, contract }
}
