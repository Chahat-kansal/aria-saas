import { callAnthropic } from '../providers/anthropic'
import { parseLLMJsonOr } from '@/lib/ai-json'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { buildAskAriaContext } from './business-context'
import { getOpenLoops } from '../open-loops'
import { getBusinessLifecycle, type BusinessLifecycle } from '../business-lifecycle'
import { costQuestion } from '../business-kind'
import { shapeChips, stageChips, MAX_CHIP_CHARS } from './chip-text'

/**
 * S4 PHASE 4 — how long the owner may be kept waiting for four suggested questions.
 *
 * Measured before choosing: the route was taking 16.5s. This is a page-load nicety, not the
 * product — it must never be the reason a page feels broken.
 */
export const SUGGESTION_BUDGET_MS = 6_000

/** Distinct from `undefined`/`null`, either of which a provider could legitimately return. */
export const TIMED_OUT = Symbol('suggestion-budget-exceeded')

/** Resolves to TIMED_OUT rather than throwing, so a slow model is a decision, not an exception. */
export function withBudget<T>(ms: number, work: Promise<T>): Promise<T | typeof TIMED_OUT> {
  return new Promise(resolve => {
    const timer = setTimeout(() => resolve(TIMED_OUT), ms)
    work.then(
      v => { clearTimeout(timer); resolve(v) },
      () => { clearTimeout(timer); resolve(TIMED_OUT) },
    )
  })
}

// BRAIN-QUALITY-3 P4 — every entry here is ≤ MAX_CHIP_CHARS; chip-text.test.ts pins that.
export const FALLBACK_SUGGESTIONS = [
  "Where am I losing the most money right now?",
  "Which products should I reorder this week?",
  "How does my revenue compare to last week?",
  "Which customers haven't been back recently?",
]

// PLAN-PERSISTENCE-1 (I5) Part 4: an executed action awaiting follow-up becomes a clickable
// "how did it go?" suggestion. Prepended (highest intent) and capped at 4 so the count is unchanged.
async function openLoopSuggestion(businessId: string): Promise<string | null> {
  try {
    const loops = await getOpenLoops(businessId)
    const ready = loops.filter(l => l.outcome_status === 'ready_to_review')
    if (ready.length === 0) return null
    // BRAIN-QUALITY-3 P4 — the chip must fit MAX_CHIP_CHARS; trimmed at a word with an ellipsis.
    const room = MAX_CHIP_CHARS - 'How did "" go?'.length
    let title = ready[0].title.replace(/["“”]/g, '').trim()
    if (title.length > room) title = title.slice(0, room - 1).replace(/\s+\S*$/, '') + '…'
    return `How did "${title}" go?`
  } catch { return null }
}

function mergeOpenLoop(list: string[], q: string | null, fallback: string[] = FALLBACK_SUGGESTIONS): string[] {
  // BRAIN-QUALITY-3 P4 — every list (generated, cached, fallback) passes the chip rule: ≤60 chars,
  // plain, no internal tokens. A too-long generated chip is replaced from the stage-grounded fallback.
  const shaped = shapeChips(list, fallback)
  if (!q) return shaped
  const deduped = shaped.filter(s => s.toLowerCase() !== q.toLowerCase())
  return [q, ...deduped].slice(0, 4)
}

/** The lifecycle, or null when it cannot be read (then nothing stage-specific is claimed). */
async function lifecycleOrNull(businessId: string): Promise<BusinessLifecycle | null> {
  try { return await getBusinessLifecycle(businessId) } catch (e) {
    console.error('[suggestions] lifecycle read failed:', (e as Error).message)
    return null
  }
}

/** C-D5 — the cost question for this kind of shop, right after anything still open. By code; unreadable or not picked = the list as it was. */
async function costLead(businessId: string): Promise<string | null> {
  try {
    const { data, error } = await supabaseAdmin.from('businesses').select('industry, industry_subtype').eq('id', businessId).maybeSingle()
    if (error) { console.error('[suggestions] kind of shop not read:', error.message); return null }
    return costQuestion(data as { industry?: string | null; industry_subtype?: string | null } | null)
  } catch (e) { console.error('[suggestions] kind of shop not read:', (e as Error).message); return null }
}
export const withCost = (list: string[], cost: string | null, open: string | null): string[] => {
  if (!cost) return list
  const rest = list.filter(s => s.toLowerCase() !== cost.toLowerCase() && s !== open && s !== FALLBACK_SUGGESTIONS[0])
  return [...(open && list[0] === open ? [open] : []), cost, ...rest].slice(0, 4)
}

export async function generateSuggestions(businessId: string): Promise<string[]> {
  // SPEED-1 — three independent reads (each already handles its own failure), started together.
  const cachedQ = Promise.resolve(supabaseAdmin
    .from('aria_suggestions')
    .select('suggestions, expires_at')
    .eq('business_id', businessId)
    .order('generated_at', { ascending: false })
    .limit(1)
    .maybeSingle())
  cachedQ.catch(() => { /* awaited below, where a rejection still surfaces; a setup business never reaches it */ })
  const [openLoopQ, lc, cost] = await Promise.all([openLoopSuggestion(businessId), lifecycleOrNull(businessId), costLead(businessId)])

  // BRAIN-QUALITY-3 P4 — a business in SETUP has no trading to ask about. Its chips are its next
  // setup steps, deterministic, no model call ($0), never cached (they change as steps complete).
  // Live 19 Dec: this business got "Why is my revenue $0.00 today and this entire week? Should I
  // investigate if there's a technical issue…" — a question its own data could never answer.
  const stageFallback = lc ? [...stageChips(lc), ...FALLBACK_SUGGESTIONS] : FALLBACK_SUGGESTIONS
  if (lc?.stage === 'setup') return mergeOpenLoop(stageChips(lc), openLoopQ, stageFallback)

  // Check cache first (valid for 4 hours)
  const { data: cached } = await cachedQ

  if (cached && new Date(String(cached.expires_at)).getTime() > Date.now()) {
    return withCost(mergeOpenLoop((cached.suggestions as string[]).slice(0, 4), openLoopQ, stageFallback), cost, openLoopQ)
  }

  try {
    // ── S4 PHASE 4 — A TIME BUDGET. ───────────────────────────────────────────────────────────
    // This route was taking 16.5 SECONDS on every uncached page load: buildAskAriaContext runs
    // 19 DB queries, then an Anthropic call that has been failing for 24h, then a Gemini fallback
    // that truncated and failed to parse. Nobody waits 16 seconds for four suggested questions,
    // and nothing on screen said anything had gone wrong.
    //
    // Generation now races a budget. Past it, the generic set is returned IMMEDIATELY. Four
    // generic-but-useful questions in under a second beat four generic questions after sixteen.
    const budgetMs = SUGGESTION_BUDGET_MS
    const ctx = await buildAskAriaContext(businessId)

    const userPrompt = `Business: ${ctx.business_name} (${ctx.industry})
Revenue today: $${((ctx.revenue_today_cents) / 100).toFixed(2)}
Revenue this week: $${((ctx.revenue_week_cents) / 100).toFixed(2)}
Low stock items: ${ctx.low_stock_items.length}
Open tickets: ${ctx.open_support_tickets}
Pending recommendations: ${ctx.pending_aria_actions}${lc ? `\nStage: ${lc.stage_fact}${lc.history_note ? ' ' + lc.history_note : ''}` : ''}

Generate 4 questions this owner would tap to ask their AI advisor right now, about their actual situation. Each at most ${MAX_CHIP_CHARS} characters, one short plain question, no figures. Return JSON: {"suggestions":["...","...","...","..."]}`

    const result = await withBudget(budgetMs, callAnthropic<{ suggestions?: string[] }>(
      {
        model: 'haiku',
        systemPrompt: 'You generate specific, data-driven questions for a business owner to ask their AI advisor. Make them concrete and actionable based on the live business data provided. JSON only.',
        userPrompt,
        // S4 PHASE 4 — WAS 300, AND THAT IS THE BUG ITSELF.
        // Live log: "[gemini] response truncated at maxOutputTokens=300 for agent ask_suggestions
        // — raw output was likely cut off mid-structure", then parse_failed_all_strategies.
        // Four specific, data-referencing questions plus the JSON envelope do not fit in 300
        // tokens; the model was being asked for something it could not physically emit. The
        // parser was never wrong, so the parser is NOT what changed — widening it to accept
        // truncated JSON would have turned a loud failure into a silent half-answer.
        maxTokens: 700,
        businessId,
        agentKey: 'ask_suggestions',
        role: 'chat',
      },
      { suggestions: FALLBACK_SUGGESTIONS },
    ))

    // A blown budget is not a result. Return the generic set now rather than keep the owner
    // waiting, and — critically — do NOT treat it as generated (see the cache guard below).
    if (result === TIMED_OUT) {
      console.error('[suggestions] generation exceeded ' + budgetMs + 'ms — serving the generic set')
      return withCost(mergeOpenLoop(stageFallback, openLoopQ, stageFallback), cost, openLoopQ)
    }

    const parsed = parseLLMJsonOr<{ suggestions?: string[] }>(result.raw, {}, 'suggestions/generate')

    // S4 PHASE 4 — DID THIS ACTUALLY WORK? The old code could not tell: a parse failure fell
    // through to FALLBACK_SUGGESTIONS and was then CACHED FOR FOUR HOURS as though it were a real
    // generation, so one truncated response poisoned every page load until the cache expired.
    const generated = Array.isArray(parsed.suggestions) && parsed.suggestions.length > 0
    if (!generated) {
      console.error('[suggestions] model returned no parseable suggestions — serving the generic set, NOT caching it')
      return withCost(mergeOpenLoop(stageFallback, openLoopQ, stageFallback), cost, openLoopQ)
    }
    // BRAIN-QUALITY-3 P4 — cache only chips that pass the rule; topped up from the stage fallback.
    const suggestions = shapeChips(parsed.suggestions, stageFallback)

    // Cache the LLM-generated set (without the open loop — that is merged fresh each call so a
    // just-executed action surfaces without waiting for the 4h cache to expire)
    void (async () => { try { await supabaseAdmin.from('aria_suggestions').insert({ business_id: businessId, suggestions, expires_at: new Date(Date.now() + 4 * 3600_000).toISOString() }) } catch (e) { console.error('[suggestions] cache write failed:', e) } })()

    return withCost(mergeOpenLoop(suggestions, openLoopQ, stageFallback), cost, openLoopQ)
  } catch (e) {
    console.error('[suggestions] generation failed, using fallback:', e)
    return withCost(mergeOpenLoop(stageFallback, openLoopQ, stageFallback), cost, openLoopQ)
  }
}
