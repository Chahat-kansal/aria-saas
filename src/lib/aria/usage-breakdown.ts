/**
 * PARITY-15A PHASE 4 — "WHAT DID ARIA COST, AND ON WHAT?" (parity row P4).
 *
 * The owner's usage & spend view over the last 7 or 30 days, by feature and by model, read from
 * `aria_ai_calls` — the ledger every model call writes to (RULE 8 intelligence rule).
 *
 * ── WHAT THE LEDGER CAN AND CANNOT SAY (live schema read 20 Dec 2026) ───────────────────────────
 *   · `cost_usd_cents integer NULL` — US cents, WHOLE cents. Two honest consequences:
 *       1. NULL means the cost was never recorded. It is counted as UNKNOWN, never as 0
 *          (GROUNDING-TEETH; standing decision table: "render unknown, never zero").
 *       2. A call that cost a fraction of a cent is stored as 0. Sip's 234 daily-briefing calls in
 *          the last 30 days carry 93k tokens and 0¢. Those are reported as "under 1¢ each,
 *          recorded as 0¢" — not as free, and not re-priced from tokens (that would be an estimate
 *          presented as fact).
 *   · There is NO tag / cost-centre column. "By tag" (parity A18) needs DDL and is PARKED; the
 *     breakdown here is by `agent_key` (the feature that made the call) and by `model_id`.
 *   · The amounts are US dollars. They are labelled US$ and are NOT converted to A$ — no exchange
 *     rate is stored anywhere this could honestly read one from.
 *
 * Pure functions: the route reads rows, this turns them into the view.
 */

export const USAGE_WINDOWS = [7, 30] as const
export type UsageWindow = (typeof USAGE_WINDOWS)[number]

export interface UsageRow {
  agent_key: string | null
  model_id: string | null
  cost_usd_cents: number | null
  input_tokens: number | null
  output_tokens: number | null
  success: boolean | null
  created_at: string
}

export interface UsageBucket {
  key: string
  label: string
  calls: number
  failed_calls: number
  /** sum of the costs that WERE recorded, in US cents */
  known_cost_cents: number
  /** calls whose cost was never recorded (NULL) */
  unknown_cost_calls: number
  /** calls recorded as 0¢ that used tokens — cheaper than one whole cent each */
  sub_cent_calls: number
  input_tokens: number
  output_tokens: number
}

export interface UsageDay {
  date: string            // YYYY-MM-DD, Australia/Melbourne
  calls: number
  known_cost_cents: number
  unknown_cost_calls: number
}

export interface UsageSummary {
  window_days: UsageWindow
  since: string
  currency: 'USD'
  totals: Omit<UsageBucket, 'key' | 'label'>
  /** null when NO call in the window has a recorded cost (and there were calls) — "unknown", not 0 */
  total_cost_cents: number | null
  by_feature: UsageBucket[]
  by_model: UsageBucket[]
  daily: UsageDay[]
}

/** `?days=` → 7 or 30. Missing → 30. Anything else → null (the route answers 400). */
export function parseUsageWindow(raw: string | null | undefined): UsageWindow | null {
  if (raw === null || raw === undefined || raw === '') return 30
  const n = Number(raw)
  return (USAGE_WINDOWS as readonly number[]).includes(n) ? (n as UsageWindow) : null
}

const FEATURE_LABELS: Record<string, string> = {
  ask_aria: 'Ask Aria',
  daily_briefing: 'Daily briefings', daily_briefing_batch: 'Daily briefings', briefing: 'Daily briefings',
  parallel_merge: 'Daily briefings (merge)',
  hypothesis_engine_batch: 'Pattern finding',
  agents_council: 'Aria council', council: 'Aria council',
  // FIX-ROUND-4A P3 (audit T3) — runAriaCouncil's advisors (Ask Aria answers, briefings, weekly report),
  // NOT the daily Revenue Council plan. Named so AI usage cannot be read as "the daily council ran".
  council_synthesis: 'Council answers · synthesis', council_growth: 'Council answers · growth advisor',
  council_risk: 'Council answers · risk advisor', council_context: 'Council answers · context advisor',
  council_strategy: 'Council answers · strategy advisor', council_reasoning: 'Council answers · reasoning',
  council_setup_coach: 'Ask Aria setup coach', council_outcome: 'Council answers · outcome log',
  reliability_eval: 'Answer quality checks',
  schedule: 'Rostering', roster_edit: 'Rostering', hiring_summary: 'Hiring', staff_writer: 'Job ads and lessons', bas_compliance: 'BAS & compliance',
  inventory_financing: 'Stock forecasting', signal_engine_synth: 'Business signals',
  deliverable: 'Documents made for you', reconciliation: 'Cash-up reconciliation',
  seo_fix: 'SEO fixes', autopilot: 'Autopilot', competitor_intel: 'Competitor intel',
  bundle_builder: 'Bundle builder', generic: 'Other analysis',
  // FIX-ROUND-7 P6 (phone audit 5, V8) — AI usage showed raw keys ("aria intent classifier", "intent
  // classifier", "ops narrative", "ask aria router"). Every agent_key in aria_ai_calls over the last 60
  // days (read live 20 Dec 2026) now has an owner name. The two classifier keys are the same job to an
  // owner and share ONE label, so the views (which bucket by label) show one row. Data is untouched.
  aria_intent_classifier: 'Ask Aria · understanding your question',
  intent_classifier: 'Ask Aria · understanding your question',
  ask_aria_router: 'Ask Aria · choosing how to answer',
  ask_suggestions: 'Ask Aria · suggested questions', skill_inject: 'Ask Aria · skills',
  ops_narrative: 'Operations summary', outcome_check: 'Result checks',
  business_brain_daily: 'Business brain (daily)', business_brain_daily_repair: 'Business brain (daily, retry)',
  advisor_guard: 'Answer safety checks', ground_guard: 'Answer fact checks',
  goal_context: 'Goal tracking', goal_aware: 'Goal tracking',
  memory_extractor: 'Remembering your preferences', health_signals: 'Business health signals',
  pattern_detector: 'Pattern finding', reel_suggestions: 'Reel ideas', heal: 'Self-repair',
  model_supply_down: 'Model availability checks', weekly_promos: 'Weekly promotions',
  ai_log_failure: 'Error logging', deliverable_pdf: 'Documents made for you',
}

/** Every agent_key seen in aria_ai_calls (live read, 20 Dec 2026, last 60 days). A rail test keeps each one labelled. */
export const KNOWN_AGENT_KEYS = [
  'daily_briefing_batch', 'generic', 'parallel_merge', 'schedule', 'inventory_financing', 'hypothesis_engine_batch',
  'ops_narrative', 'reliability_eval', 'agents_council', 'bas_compliance', 'signal_engine_synth', 'ask_aria_router',
  'outcome_check', 'intent_classifier', 'aria_intent_classifier', 'business_brain_daily', 'business_brain_daily_repair',
  'ask_aria', 'ask_suggestions', 'deliverable', 'council_outcome', 'council_setup_coach', 'council_context',
  'council_growth', 'council_risk', 'council_strategy', 'reconciliation', 'council_synthesis', 'council_reasoning',
  'advisor_guard', 'goal_context', 'memory_extractor', 'health_signals', 'pattern_detector', 'goal_aware',
  'reel_suggestions', 'heal', 'ground_guard', 'model_supply_down', 'weekly_promos', 'ai_log_failure', 'skill_inject',
  'deliverable_pdf',
] as const

/** True when the key has an owner name (not the de-underscored fallback). */
export function hasFeatureLabel(key: string): boolean {
  return Object.prototype.hasOwnProperty.call(FEATURE_LABELS, key)
}

/** Owner-readable name for an agent key; an unmapped key is shown as itself, de-underscored. */
export function featureLabel(key: string | null): string {
  if (!key) return 'Unlabelled'
  return FEATURE_LABELS[key] ?? key.replace(/_/g, ' ')
}

/** YYYY-MM-DD in Melbourne — an Australian owner's "day", not UTC's. */
export function melbourneDay(iso: string | Date): string {
  const d = typeof iso === 'string' ? new Date(iso) : iso
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Melbourne', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d)
}

function emptyCounts(): Omit<UsageBucket, 'key' | 'label'> {
  return { calls: 0, failed_calls: 0, known_cost_cents: 0, unknown_cost_calls: 0, sub_cent_calls: 0, input_tokens: 0, output_tokens: 0 }
}

function add(b: Omit<UsageBucket, 'key' | 'label'>, r: UsageRow): void {
  const inT = Number(r.input_tokens) || 0
  const outT = Number(r.output_tokens) || 0
  b.calls += 1
  if (r.success === false) b.failed_calls += 1
  b.input_tokens += inT
  b.output_tokens += outT
  if (r.cost_usd_cents === null || r.cost_usd_cents === undefined || !Number.isFinite(Number(r.cost_usd_cents))) {
    b.unknown_cost_calls += 1
    return
  }
  const c = Number(r.cost_usd_cents)
  b.known_cost_cents += c
  if (c === 0 && inT + outT > 0) b.sub_cent_calls += 1
}

function sortBuckets(m: Map<string, UsageBucket>): UsageBucket[] {
  return [...m.values()].sort((a, b) => b.known_cost_cents - a.known_cost_cents || b.calls - a.calls || a.label.localeCompare(b.label))
}

export function summariseUsage(rows: UsageRow[], days: UsageWindow, now: Date = new Date()): UsageSummary {
  const since = new Date(now.getTime() - days * 86_400_000)
  const totals = emptyCounts()
  const byFeature = new Map<string, UsageBucket>()
  const byModel = new Map<string, UsageBucket>()

  // one entry per Melbourne day in the window, oldest first, so a quiet day shows as a quiet day
  const daily = new Map<string, UsageDay>()
  for (let i = days - 1; i >= 0; i--) {
    const d = melbourneDay(new Date(now.getTime() - i * 86_400_000))
    if (!daily.has(d)) daily.set(d, { date: d, calls: 0, known_cost_cents: 0, unknown_cost_calls: 0 })
  }

  for (const r of rows) {
    const at = new Date(r.created_at)
    if (!(at >= since) || at > now) continue
    add(totals, r)

    // Label decides the row — two keys that are the same feature to an owner are one line.
    const fLabel = featureLabel(r.agent_key)
    const f = byFeature.get(fLabel) ?? { key: r.agent_key ?? 'unlabelled', label: fLabel, ...emptyCounts() }
    add(f, r); byFeature.set(fLabel, f)

    const mKey = r.model_id ?? 'unknown'
    const m = byModel.get(mKey) ?? { key: mKey, label: r.model_id ?? 'Model not recorded', ...emptyCounts() }
    add(m, r); byModel.set(mKey, m)

    const day = daily.get(melbourneDay(at))
    if (day) {
      day.calls += 1
      if (r.cost_usd_cents === null || r.cost_usd_cents === undefined || !Number.isFinite(Number(r.cost_usd_cents))) day.unknown_cost_calls += 1
      else day.known_cost_cents += Number(r.cost_usd_cents)
    }
  }

  const allUnknown = totals.calls > 0 && totals.unknown_cost_calls === totals.calls
  return {
    window_days: days,
    since: since.toISOString(),
    currency: 'USD',
    totals,
    total_cost_cents: allUnknown ? null : totals.known_cost_cents,
    by_feature: sortBuckets(byFeature),
    by_model: sortBuckets(byModel),
    daily: [...daily.values()],
  }
}

/**
 * US cents → "US$1.19" (RULE 6: `(Number(x)||0).toFixed(2)`). Null → "unknown" — never "US$0.00".
 */
export function formatUsd(cents: number | null): string {
  if (cents === null || !Number.isFinite(cents)) return 'unknown'
  return 'US$' + ((Number(cents) || 0) / 100).toFixed(2)
}

/** What one bucket's cost cell says, honestly, including the parts the ledger could not price. */
export function costCell(b: Pick<UsageBucket, 'calls' | 'known_cost_cents' | 'unknown_cost_calls' | 'sub_cent_calls'>): { amount: string; note: string | null } {
  if (b.calls > 0 && b.unknown_cost_calls === b.calls) {
    return { amount: 'unknown', note: `cost not recorded for ${b.calls === 1 ? 'this call' : `these ${b.calls} calls`}` }
  }
  const notes: string[] = []
  if (b.unknown_cost_calls > 0) notes.push(`+ ${b.unknown_cost_calls} call${b.unknown_cost_calls === 1 ? '' : 's'} with unknown cost`)
  if (b.sub_cent_calls > 0) notes.push(`${b.sub_cent_calls} call${b.sub_cent_calls === 1 ? '' : 's'} under 1¢ each, recorded as 0¢`)
  return { amount: formatUsd(b.known_cost_cents), note: notes.length ? notes.join(' · ') : null }
}
