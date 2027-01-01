import { callModel } from '@/lib/ai/gateway'
import { executePOSTool } from '@/lib/aria-tools'
import { slimSystemPrompt, slimTools, READ_TOOL_NAMES } from '@/lib/aria/slim-context'
import { loadAnchorSet } from '@/lib/aria/ask/pipeline/anchors'
import { supabaseAdmin } from '@/lib/supabase-admin'
import type { Answerer, AnswerOutcome } from './reliability'

/**
 * SUBSTRATE · MOVE 5 — THE LIVE ANSWERER FOR THE NIGHTLY RELIABILITY RUN.
 *
 * ⚠️ WHAT "THE REAL ANSWER PATH" MEANS HERE, STATED EXACTLY.
 *
 * Every case question is a direct data lookup (`DATA_LOOKUP_RE`, asserted in reliability.test.ts),
 * and for a data lookup the main lane answers with: `slimSystemPrompt(business_name)` +
 * `slimTools()` + the tool loop on haiku, maxTokens 2000, maxIterations 4, 30s timeout
 * (strategies/main.ts:918-1035). This calls those same exported pieces through the same gateway.
 *
 * It does NOT call `runTurn()`, deliberately. A real turn persists the conversation, extracts and
 * writes memories, writes outcomes, summarises the thread, tracks spend against the cost guard and
 * can open a support ticket (main.ts:1240-1330). Forty of those a night would rewrite what Aria
 * believes about the business — "changes business data" — and the ask path has no dry-run seam to
 * switch them off. So what is NOT measured here: the two intent classifiers and `decide()`'s lane
 * choice (a classifier could still send one of these questions to the general lane in production),
 * and the conversation history. That gap is a recorded PARK, not a hidden one.
 *
 * WRITES: only the gateway's own `aria_ai_calls` ledger row per call (agent_key 'reliability_eval',
 * so it is separable from owner chat). No business row, no message to anyone. `executeTool` refuses
 * every tool outside READ_TOOL_NAMES even if the model asks for one — the tool list already excludes
 * them; this is the second lock.
 */

// M29 — since MIND-2 every look-up in Ask is answered by the `mind` model; this was still marking Haiku 4.5, which no owner
// was getting an answer from. Same model and limits as strategies/main.ts now. The prompt is still the short look-up one.
const MAX_TOKENS = 8000
const MAX_ITERATIONS = 8
const TIMEOUT_MS = 90_000

/** Every finite number in a tool result, so a figure the model read from real data is a valid anchor. */
export function figuresIn(value: unknown, out: number[] = [], depth = 0): number[] {
  if (depth > 8 || value === null || value === undefined) return out
  if (typeof value === 'number') { if (Number.isFinite(value)) out.push(+value.toFixed(2)); return out }
  if (typeof value === 'string') {
    // Numeric strings only (Supabase returns numeric columns as strings). Dates and ids are skipped.
    if (/^-?\d+(?:\.\d+)?$/.test(value.trim())) { const n = Number(value); if (Number.isFinite(n)) out.push(+n.toFixed(2)) }
    return out
  }
  if (Array.isArray(value)) { for (const v of value) figuresIn(v, out, depth + 1); return out }
  if (typeof value === 'object') { for (const v of Object.values(value as Record<string, unknown>)) figuresIn(v, out, depth + 1) }
  return out
}

/** Read-only by construction: the only tools that execute are the lookup lane's read set. */
export function readOnlyExecutor(businessId: string) {
  return (name: string, input: unknown): Promise<unknown> => {
    if (!READ_TOOL_NAMES.has(name)) {
      return Promise.resolve({ not_executed: true, reason: 'reliability eval is read-only' })
    }
    return executePOSTool(name, input, businessId)
  }
}

export interface NightContext {
  businessName: string | null
  anchors: AnswerOutcome['anchors']
  anchorFigures: number[]
}

/** Loaded ONCE per night: the spine's own ground truth and the business's name. */
export async function loadNightContext(businessId: string): Promise<NightContext> {
  const [set, biz] = await Promise.all([
    loadAnchorSet(businessId),
    supabaseAdmin.from('businesses').select('name').eq('id', businessId).maybeSingle(),
  ])
  if (biz.error) throw new Error('[reliability] business read failed: ' + biz.error.message)
  const anchors: AnswerOutcome['anchors'] = {}
  for (const q of set.queries) {
    anchors[q.name] = { ran: q.ran, value: q.ran ? (q.anchors[0]?.value ?? null) : null }
  }
  return {
    businessName: (biz.data as { name?: string | null } | null)?.name ?? null,
    anchors,
    anchorFigures: set.figures.map(f => f.value),
  }
}

export function liveAnswerer(businessId: string, night: NightContext): Answerer {
  const systemPrompt = slimSystemPrompt(night.businessName)
  const tools = slimTools()
  const executeTool = readOnlyExecutor(businessId)
  return async (c, signal) => {
    const res = await callModel({
      businessId,
      agentKey: 'reliability_eval',
      role: 'chat',
      model: 'mind',
      deep: true,
      systemPrompt,
      userPrompt: c.question,
      tools,
      executeTool,
      maxTokens: MAX_TOKENS,
      maxIterations: MAX_ITERATIONS,
      timeoutMs: TIMEOUT_MS,
      signal,
      requestSummary: 'reliability_eval:' + c.id,
    })
    const toolFigures = res.tool_calls.flatMap(t => figuresIn(t.result))
    return {
      ok: res.ok,
      text: res.raw ?? '',
      groundFigures: [...night.anchorFigures, ...toolFigures],
      anchors: night.anchors,
      costCents: Number(res.cost_cents) || 0,
      error: res.error_message ?? null,
    }
  }
}
