import { supabaseAdmin } from '@/lib/supabase-admin'
import { inspectGeminiTruncation, classifyOutcome, truncationSignal } from './truncation'
import { safeParseJSON } from './safe-json'
import { resolveBusinessTimezone } from './business-timezone'

export type ContextBrainOutput = {
  external_factors: string[]
  risk_flags: string[]
  opportunities: string[]
  confidence: 'high' | 'medium' | 'low'
  sources_used: string[]
  failed?: boolean
}

const FAILED: ContextBrainOutput = {
  external_factors: [], risk_flags: [], opportunities: [],
  confidence: 'low', sources_used: [], failed: true,
}

// S9 PHASE 4 (#4) — this file's private safeParseJSON is gone. It differed from council's only in
// whether the code-fence regexes also consumed a newline, which safe-json.test.ts proves is
// immaterial: both then trim and slice first `{` to last `}`. Two definitions of "did this parse"
// is where N-copies drift starts, so one survives.

async function logCall(params: {
  business_id: string; success: boolean; input_tokens: number;
  output_tokens: number; error_message?: string
}) {
  try {
    await supabaseAdmin.from('aria_ai_calls').insert({
      business_id: params.business_id,
      agent_key: 'council_context',
      provider: 'google',
      model_id: 'gemini-2.5-flash',
      role: 'analysis',
      input_tokens: params.input_tokens,
      output_tokens: params.output_tokens,
      success: params.success,
      error_message: params.error_message ?? null,
    })
  } catch (e) { console.error('[non-fatal]', e) }
}

/**
 * REPAIR-6 P6 — the week's start as the VENUE reads it ("Mon Dec 21 2026", the same shape
 * Date.toDateString() printed). `weekStart` is the true UTC instant of the venue's Monday 00:00
 * (answer-council.ts), and toDateString() renders it in the SERVER's zone — on Vercel (UTC) an
 * Australian Monday midnight is still Sunday, so the prompt said the week started on a Sunday.
 */
export function formatWeekStartForVenue(weekStart: Date, timezone: string): string {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: timezone, weekday: 'short', month: 'short', day: '2-digit', year: 'numeric',
  }).formatToParts(weekStart).map(p => [p.type, p.value]))
  return `${parts.weekday} ${parts.month} ${parts.day} ${parts.year}`
}

export async function runContextBrain(
  business: { trading_name: string; industry: string; city: string; state: string },
  weekStart: Date,
  businessId: string,
): Promise<ContextBrainOutput> {
  const apiKey = process.env.GEMINI_API_KEY
  if (!apiKey) {
    console.error('[context-brain] GEMINI_API_KEY not set — Gemini Context Brain disabled')
    return { ...FAILED }
  }

  const weekLabel = formatWeekStartForVenue(weekStart, await resolveBusinessTimezone(businessId))

  const query = `You are a business intelligence agent for an Australian small business.
Business: ${business.trading_name} — a ${business.industry} business in ${business.city}, ${business.state}, Australia.
Week starting: ${weekLabel}

Search for and report ONLY information directly relevant to this business for this specific week:
1. Public holidays in ${business.state} this week or next (if any)
2. Major local events near ${business.city} (festivals, sport, concerts, markets) that would increase or decrease foot traffic
3. Current weather forecast for ${business.city} this week
4. Any news about ${business.industry} businesses in Australia this week (price changes, supply issues, regulatory changes, competitor news)
5. Any competitor businesses opening, closing, or running promotions near ${business.city} in the ${business.industry} industry

Return ONLY valid JSON, no preamble:
{
  "external_factors": ["specific, current fact relevant to this business"],
  "risk_flags": ["specific external risk this week"],
  "opportunities": ["specific external opportunity this week"],
  "confidence": "high|medium|low",
  "sources_used": ["what you searched for"]
}

If you find nothing relevant, return external_factors: [], risk_flags: [], opportunities: [], confidence: "low". Never invent facts.`

  const body = {
    contents: [{ parts: [{ text: query }] }],
    tools: [{ googleSearch: {} }],
    generationConfig: { maxOutputTokens: 1500, temperature: 0.1 },
  }

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 45000)

  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: controller.signal,
      },
    )
    clearTimeout(timer)

    if (!res.ok) {
      const errText = await res.text()
      throw new Error(`Gemini ${res.status}: ${errText.slice(0, 200)}`)
    }

    const data = await res.json() as Record<string, unknown>
    const candidates = data.candidates as Array<Record<string, unknown>> | undefined
    const content = candidates?.[0]?.content as Record<string, unknown> | undefined
    const parts = content?.parts as Array<Record<string, unknown>> | undefined
    const raw = (parts?.[0]?.text as string) ?? ''

    const usage = (data.usageMetadata ?? {}) as Record<string, number>
    const inputTokens = usage.promptTokenCount ?? Math.round(query.length / 4)
    const outputTokens = usage.candidatesTokenCount ?? Math.round(raw.length / 4)

    await logCall({ business_id: businessId, success: true, input_tokens: inputTokens, output_tokens: outputTokens })

    // S8 PHASE 5 (open-bugs #4) — WHY it stopped, not just that it did. Before this, a context
    // brain that ran out of room at maxOutputTokens returned `failed: true`, which is exactly what
    // a network error returns — so a budget problem and an outage were the same event, and neither
    // could be counted. Same classification as the Anthropic advisors, same module: hitting the
    // ceiling is only a FAILURE when the structure did not survive it.
    const parsed = safeParseJSON(raw)
    const gTrunc = inspectGeminiTruncation(data)
    const gOutcome = classifyOutcome(gTrunc, !!parsed)
    if (gTrunc.hitCeiling) {
      console.error('[context-brain] hit its token ceiling — outcome=' + gOutcome
        + ' output_tokens=' + (gTrunc.outputTokens ?? '?'))
      await logCall({
        business_id: businessId,
        success: gOutcome !== 'truncated_mid_structure',
        input_tokens: 0,
        output_tokens: gTrunc.outputTokens ?? 0,
        error_message: truncationSignal('context_brain', gTrunc, gOutcome),
      })
    }
    if (!parsed) return { ...FAILED }

    const conf = parsed.confidence as string
    return {
      external_factors: Array.isArray(parsed.external_factors) ? (parsed.external_factors as string[]) : [],
      risk_flags: Array.isArray(parsed.risk_flags) ? (parsed.risk_flags as string[]) : [],
      opportunities: Array.isArray(parsed.opportunities) ? (parsed.opportunities as string[]) : [],
      confidence: (['high', 'medium', 'low'].includes(conf) ? conf as 'high' | 'medium' | 'low' : 'low'),
      sources_used: Array.isArray(parsed.sources_used) ? (parsed.sources_used as string[]) : [],
      failed: false,
    }
  } catch (e) {
    clearTimeout(timer)
    const msg = (e as Error).message
    console.error('[context-brain] failed:', msg)
    await logCall({
      business_id: businessId,
      success: false,
      input_tokens: Math.round(query.length / 4),
      output_tokens: 0,
      error_message: msg,
    })
    return { ...FAILED }
  }
}
