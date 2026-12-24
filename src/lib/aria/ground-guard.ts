import { supabaseAdmin } from '@/lib/supabase-admin'
import { matchesAny } from './evidence/number-matcher'

// FAB-FIX-2 — reusable single-model GROUND GUARD. Mirrors the GROUNDING-TEETH-V2 number-strip logic
// (src/lib/aria/response-validator.ts → stripUngroundedNumbers / RISKY_NUMERIC_RE) but is STANDALONE and
// opt-in for ANY LLM surface, not just the Ask-Aria council path. Given an LLM output + the set of REAL
// figures the caller passes as ground truth, it removes/flags/redacts any $ or % figure that is NOT within
// 2% of an allowed value. Deterministic, never invents — it only deletes or flags ungrounded figures.
// Logs a `ground_guard` row to aria_ai_calls (provider/role 'other', valid post-LOGGING-AUDIT-3) when it fires.

// Same token shapes as GROUNDING-TEETH-V2's RISKY_NUMERIC_RE: $-currency, word-form dollars, percentages,
// multiplier comparisons, and bare count + data-noun (>=10).
const RISKY_NUMERIC_RE = /(\$\s?[\d,]+(?:\.\d+)?)|(\b\d[\d,]*(?:\.\d+)?\s?dollars?\b)|(\b\d{1,3}(?:\.\d+)?\s?%)|(\b\d+(?:\.\d+)?\s?[x×]\s?(?:higher|lower|more|less))|(\b\d{2,}(?:,\d{3})*\s?(?:customers?|sales|orders?|transactions?|bookings?|reviews?|visits?|sign[\s-]?ups?))/gi

// BRAIN-3 P2 — the 2% rule lives in evidence/number-matcher.ts as 'relative_2pct'.

export interface GuardResult {
  text: string         // healed output (strip removes ungrounded sentences; redact removes ungrounded tokens; flag = unchanged)
  ok: boolean          // true when NO ungrounded figure was found
  stripped: string[]   // sentences removed (strip) or flagged (flag)
  flagged: number[]    // the ungrounded numeric values detected
}

export interface GuardOptions {
  mode?: 'strip' | 'flag' | 'redact'  // strip = drop the offending sentence; redact = delete just the bad token; flag = report only
  ignorePercent?: boolean             // true → % tokens are allowed (e.g. an owner-chosen discount); only $/counts guarded
  businessId?: string
  surface?: string                    // identifies the call site in the guard log
  log?: boolean                       // default true when businessId present
}

function grounded(v: number, allowed: number[]): boolean {
  return matchesAny(v, allowed, 'relative_2pct')
}

function isPercentToken(token: string): boolean { return /%\s*$/.test(token.trim()) }

/** Extract every numeric literal from a string — for building an allowed-set out of ground-truth prose. */
export function numbersIn(corpus: string): number[] {
  const out: number[] = []
  // MIND-4 — a date is not a figure. On 25 December "2026-12-25" let an invented $25.00 through as "read from the records".
  corpus = corpus.replace(/\b\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?/g, ' ')
  for (const m of corpus.match(/\d[\d,]*(?:\.\d+)?/g) ?? []) {
    const v = parseFloat(m.replace(/,/g, ''))
    if (Number.isFinite(v)) out.push(v)
  }
  return out
}

async function logGuard(businessId: string, surface: string, mode: string, count: number, flagged: number[]): Promise<void> {
  try {
    await supabaseAdmin.from('aria_ai_calls').insert({
      business_id: businessId, agent_key: 'ground_guard', provider: 'other', model_id: 'none', role: 'other',
      success: true, request_summary: surface.slice(0, 200), response_summary: `${mode}:${count}`,
      learning_signal: `guard_fired:ground_guard:${surface}:${flagged.slice(0, 5).join(',')}`.slice(0, 300),
    })
  } catch { /* non-fatal */ }
}

// INTEL-TRUTH-1 — a SEPARATE honesty axis from "is this number real" above: a number can be a
// perfectly grounded, real allowed value yet still misrepresent its own certainty if it's an
// ESTIMATE (a forecast/projection — Grounding==='estimated') stated as a settled fact with no hedge
// language nearby. Checked ONLY against values the caller explicitly marks as estimated — stating a
// verified fact plainly is correct, not a violation, so this never touches verified/derived numbers.
const ESTIMATE_LANGUAGE_RE = /\b(estimat\w*|project\w*|forecast\w*|predict\w*|approx\w*|around|roughly|about|expect\w*|likely|anticipat\w*|could|may|might)\b|~/i
const ESTIMATE_CONTEXT_CHARS = 45

export interface EstimateHonestyResult {
  text: string          // healed text (redact mode strips unhedged estimate mentions)
  ok: boolean           // true when every estimated value that appears is hedged
  violations: number[]  // estimated values stated with no nearby hedge language
}

export interface EstimateHonestyOptions {
  mode?: 'flag' | 'redact' // redact = delete the bare number (safe for prose); flag = report only (safe for JSON, never mutates)
  businessId?: string
  surface?: string
  log?: boolean
}

async function logEstimateHonesty(businessId: string, surface: string, mode: string, violations: number[]): Promise<void> {
  try {
    await supabaseAdmin.from('aria_ai_calls').insert({
      business_id: businessId, agent_key: 'estimate_honesty_guard', provider: 'other', model_id: 'none', role: 'other',
      success: true, request_summary: surface.slice(0, 200), response_summary: `${mode}:${violations.length}`,
      learning_signal: `guard_fired:estimate_honesty:${surface}:${violations.slice(0, 5).join(',')}`.slice(0, 300),
    })
  } catch { /* non-fatal */ }
}

/**
 * For each value in `estimatedValues` that appears (as a grounded $/%/count token) in `text`, check
 * the ~45 characters immediately before it for hedge language ("estimated", "projected",
 * "approximately", "likely", ...). A match with none nearby is a violation — an estimate presented
 * as if it were a settled fact, exactly the conflation Business Truth typing exists to prevent.
 */
export async function checkEstimateHonesty(text: string, estimatedValues: number[], opts: EstimateHonestyOptions = {}): Promise<EstimateHonestyResult> {
  const { mode = 'flag', businessId, surface = 'estimate_honesty', log = true } = opts
  if (!text || !text.trim()) return { text, ok: true, violations: [] }
  const allowed = (estimatedValues ?? []).filter(n => Number.isFinite(n))
  if (!allowed.length) return { text, ok: true, violations: [] }

  const violations: number[] = []
  const cuts: Array<[number, number]> = []
  const re = new RegExp(RISKY_NUMERIC_RE.source, 'gi')
  let m: RegExpExecArray | null
  while ((m = re.exec(text)) !== null) {
    const tok = m[0]
    const v = parseFloat(tok.replace(/[^0-9.]/g, ''))
    if (!Number.isFinite(v) || !grounded(v, allowed)) continue
    const context = text.slice(Math.max(0, m.index - ESTIMATE_CONTEXT_CHARS), m.index)
    if (!ESTIMATE_LANGUAGE_RE.test(context)) {
      violations.push(v)
      if (mode === 'redact') cuts.push([m.index, m.index + tok.length])
    }
  }

  let healed = text
  if (mode === 'redact' && cuts.length) {
    for (const [s, e] of cuts.sort((a, b) => b[0] - a[0])) healed = healed.slice(0, s) + healed.slice(e)
    healed = healed.replace(/\s{2,}/g, ' ').replace(/\s+([.,!?])/g, '$1').trim()
  }

  const ok = violations.length === 0
  if (!ok && log && businessId) await logEstimateHonesty(businessId, surface, mode, violations)
  return { text: healed, ok, violations }
}

/**
 * Validate `text` against the caller's REAL figures. Any $/% (or count) not within 2% of an allowed value
 * is ungrounded. `mode` decides the repair: drop the sentence ('strip'), delete just the token ('redact'),
 * or leave the text untouched and only report ('flag'). Never empties on 'strip' (returns original instead).
 */
export async function guardOutput(text: string, allowedValues: number[], opts: GuardOptions = {}): Promise<GuardResult> {
  const { mode = 'strip', ignorePercent = false, businessId, surface = 'ground_guard', log = true } = opts
  if (!text || !text.trim()) return { text, ok: true, stripped: [], flagged: [] }
  const allowed = (allowedValues ?? []).filter(n => Number.isFinite(n))
  const flagged: number[] = []

  // redact — remove only the ungrounded tokens, keep the surrounding text intact (best for short SMS/captions).
  if (mode === 'redact') {
    const healed = text.replace(RISKY_NUMERIC_RE, (tok) => {
      if (ignorePercent && isPercentToken(tok)) return tok
      const v = parseFloat(tok.replace(/[^0-9.]/g, ''))
      if (!Number.isFinite(v)) return tok
      if (grounded(v, allowed)) return tok
      flagged.push(v)
      return ''
    }).replace(/\s{2,}/g, ' ').replace(/\s+([.,!?])/g, '$1').trim()
    const ok = flagged.length === 0
    if (!ok && log && businessId) await logGuard(businessId, surface, 'redact', flagged.length, flagged)
    return { text: healed, ok, stripped: [], flagged }
  }

  // strip / flag — per-sentence.
  const sentences = text.split(/(?<=[.!?])\s+/)
  const kept: string[] = []
  const stripped: string[] = []
  for (const sentence of sentences) {
    const matches = sentence.match(RISKY_NUMERIC_RE) ?? []
    let bad = false
    for (const m of matches) {
      if (ignorePercent && isPercentToken(m)) continue
      const v = parseFloat(m.replace(/[^0-9.]/g, ''))
      if (!Number.isFinite(v)) continue
      if (!grounded(v, allowed)) { bad = true; flagged.push(v) }
    }
    if (bad) { stripped.push(sentence); if (mode === 'flag') kept.push(sentence) }
    else kept.push(sentence)
  }

  const ok = stripped.length === 0
  let healed = text
  if (mode === 'strip' && !ok) healed = kept.length > 0 ? kept.join(' ').trim() : text // safety: never empty
  if (!ok && log && businessId) await logGuard(businessId, surface, mode, stripped.length, flagged)
  return { text: healed, ok, stripped, flagged }
}
