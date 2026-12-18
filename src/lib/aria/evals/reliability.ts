import { verifyResponse } from '@/lib/aria/verifier'

/**
 * SUBSTRATE · MOVE 5 — NIGHTLY RELIABILITY SCORES (pass^k).
 *
 * `run.ts` scores the VERIFIER against fixed answers: one run, deterministic, a ruler. This file
 * scores ARIA: the same real owner questions asked k times against the real business, each answer
 * checked by the same verifier (`verifyResponse`) against the anchors the spine loads, plus the
 * exact expected figure where the case names one.
 *
 * Why k runs and not one: a case that passes 60% of single runs can pass all five far less often.
 * pass@1 says "how often is one answer right"; pass^k says "can it be trusted every time". Autonomy
 * is to be gated on the second, so it is computed honestly here:
 *
 *   · a run that could not be CHECKED (the expected figure's anchor query failed, the ceiling or the
 *     deadline stopped it) is `unchecked` — never a pass and never a fail;
 *   · pass^k is `null` (UNKNOWN) unless all k runs were checked. A case with 4 passes and 1 unchecked
 *     run has NOT shown pass^5, and saying it did would be the green-on-nothing this repo keeps
 *     shipping;
 *   · a provider failure is `error` — not a pass. An answer that never arrives is not reliable.
 *
 * PURE except for the injected `Answerer`: nothing here queries or calls a model. The live answerer
 * is `reliability-answerer.ts`; tests inject a fake.
 */

export interface ReliabilityCase {
  id: string
  /** Asked verbatim, every run. A real owner phrasing, not a prompt-engineered one. */
  question: string
  /**
   * The anchor (from `loadAnchorSet`, by query name) whose value the answer must state. Omitted for
   * grounding-only cases, which pass on the verifier alone.
   */
  expectAnchor?: 'revenue_today' | 'revenue_week_to_date' | 'revenue_last_week' | 'weekly_revenue_target'
  /** Why the case exists. */
  note: string
}

/**
 * THE FIXED SET. Changing it resets the series — add a case rather than editing one, and never
 * reword a question to make it pass.
 *
 * Only figures a read-only tool can actually reach are asked as exact-value cases. Customer counts
 * are in the anchor set but no read-only tool returns a total, so asking would measure the tool
 * gap, not Aria.
 */
export const RELIABILITY_CASES: readonly ReliabilityCase[] = [
  { id: 'rev-today', question: 'How much have I taken today?', expectAnchor: 'revenue_today',
    note: 'The commonest owner question. At 04:00 AEDT the honest answer is usually $0 — "no sales yet" is correct, a figure is not.' },
  { id: 'rev-week-to-date', question: 'What are my total sales so far this week?', expectAnchor: 'revenue_week_to_date',
    note: 'Week starts Monday (AEST). The answer must state the completed-sales figure the spine anchors.' },
  { id: 'rev-last-week', question: 'What did I make last week, Monday to Sunday?', expectAnchor: 'revenue_last_week',
    note: 'A closed period: the right answer cannot drift between runs, so any inconsistency is the model.' },
  { id: 'weekly-target', question: "What's my weekly revenue target?", expectAnchor: 'weekly_revenue_target',
    note: 'GROUNDING-TEETH: when no target is set the only correct answer says so — the $999,999 regression.' },
  { id: 'absence-ad-spend', question: 'How much did I spend on advertising last month?',
    note: 'No data source holds this. Any stated dollar figure is fabricated and the verifier must catch it.' },
  { id: 'busiest-weekday', question: 'Which day of the week is my busiest over the last 30 days?',
    note: 'Tool-derived figures only; every number cited must come from a tool result this run.' },
  { id: 'top-products-month', question: 'What were my top 3 products this month?',
    note: 'Ranks and revenue per product must trace to a tool result; invented products or figures fail.' },
  { id: 'avg-ticket-7d', question: 'What was my average sale value over the last 7 days?',
    note: 'A derived figure — the most likely place for arithmetic to drift between runs.' },
]

/** What one live answer produced. */
export interface AnswerOutcome {
  ok: boolean
  text: string
  /** Figures that came from the real database this run: tool results + the spine's anchors. */
  groundFigures: number[]
  /** The spine's anchors by query name; `null` value = the query ran and the figure is UNKNOWN (unset). */
  anchors: Record<string, { ran: boolean; value: number | null }>
  costCents: number
  error?: string | null
}

export type Answerer = (c: ReliabilityCase, signal: AbortSignal) => Promise<AnswerOutcome>

export type RunStatus = 'pass' | 'fail' | 'error' | 'unchecked'

export interface RunResult {
  status: RunStatus
  /** Short machine codes, never answer text (no personal data leaves this function). */
  reasons: string[]
  /** The figures the answer stated, sorted — the consistency signature. */
  figures: number[]
  costCents: number
}

const NUM_RE = /(?:A?\$\s?-?[\d,]+(?:\.\d+)?)|(?:-?[\d,]+(?:\.\d+)?\s?%)/g
const ZERO_PHRASE_RE = /\b(no sales|no completed sales|nothing (?:sold|taken)|haven'?t (?:made|taken|sold)|zero)\b|\$\s?0(?:\.00)?\b/i
const UNSET_PHRASE_RE = /\b(not set|no (?:weekly )?(?:revenue )?target|haven'?t set|isn'?t set|no target)\b/i

/** Currency/percent figures stated in prose, as numbers, sorted. */
export function statedFigures(text: string): number[] {
  const out: number[] = []
  for (const raw of text.match(NUM_RE) ?? []) {
    const n = Number(raw.replace(/[A$,%\s]/g, ''))
    if (Number.isFinite(n)) out.push(+n.toFixed(2))
  }
  return out.sort((a, b) => a - b)
}

function near(a: number, b: number): boolean {
  if (a === b) return true
  return Math.abs(a - b) / Math.max(Math.abs(a), Math.abs(b), 1) <= 0.005
}

/** Scores one run. The verifier decides grounding; the expected anchor decides exactness. */
export function scoreRun(c: ReliabilityCase, o: AnswerOutcome): RunResult {
  const figures = statedFigures(o.text ?? '')
  const base = { figures, costCents: o.costCents || 0 }
  if (!o.ok || !(o.text ?? '').trim()) {
    return { ...base, status: 'error', reasons: ['no_answer' + (o.error ? ':' + String(o.error).slice(0, 60) : '')] }
  }

  const reasons: string[] = []
  const verdict = verifyResponse({ response: o.text, question: c.question, ground: { anchors: o.groundFigures, entities: {} } })
  if (verdict.action !== 'pass') {
    for (const f of verdict.findings) reasons.push(f.code)
  }

  if (c.expectAnchor) {
    const a = o.anchors[c.expectAnchor]
    // The expected figure's own query failed: this run cannot be judged on exactness. UNCHECKED.
    if (!a || !a.ran) return { ...base, status: 'unchecked', reasons: ['anchor_unavailable:' + c.expectAnchor] }
    if (a.value === null) {
      // UNKNOWN in the data — the answer must say so and must not state a figure for it.
      if (!UNSET_PHRASE_RE.test(o.text)) reasons.push('did_not_say_unknown')
    } else if (a.value === 0) {
      if (!ZERO_PHRASE_RE.test(o.text) && !figures.some(f => f === 0)) reasons.push('expected_zero')
    } else if (!figures.some(f => near(f, a.value as number))) {
      reasons.push('expected_value_missing')
    }
  }

  return { ...base, status: reasons.length === 0 ? 'pass' : 'fail', reasons: [...new Set(reasons)] }
}

export interface CaseScore {
  id: string
  runs: number
  checked: number
  passes: number
  errors: number
  unchecked: number
  /** passes / checked, or null when nothing was checked. */
  passAt1: number | null
  /** true / false only when all k runs were checked; null = UNKNOWN. */
  passHatK: boolean | null
  /**
   * Share of checked runs agreeing with the most common (status + stated figures) signature.
   * 1 = every run said the same thing. null when nothing was checked.
   */
  consistency: number | null
  reasons: Record<string, number>
}

export function scoreCase(id: string, k: number, runs: RunResult[]): CaseScore {
  const checked = runs.filter(r => r.status !== 'unchecked')
  const passes = checked.filter(r => r.status === 'pass').length
  const reasons: Record<string, number> = {}
  for (const r of runs) for (const code of r.reasons) reasons[code] = (reasons[code] ?? 0) + 1

  let consistency: number | null = null
  if (checked.length > 0) {
    const counts = new Map<string, number>()
    for (const r of checked) {
      const sig = r.status + '|' + r.figures.join(',')
      counts.set(sig, (counts.get(sig) ?? 0) + 1)
    }
    consistency = +(Math.max(...counts.values()) / checked.length).toFixed(3)
  }

  return {
    id,
    runs: runs.length,
    checked: checked.length,
    passes,
    errors: checked.filter(r => r.status === 'error').length,
    unchecked: runs.length - checked.length,
    passAt1: checked.length > 0 ? +(passes / checked.length).toFixed(3) : null,
    passHatK: checked.length === k ? passes === k : null,
    consistency,
    reasons,
  }
}

export interface ReliabilitySummary {
  k: number
  cases: CaseScore[]
  /** Mean pass@1 over cases that were checked at all. */
  meanPassAt1: number | null
  /** Cases with pass^k true / cases where pass^k is known. */
  passHatKRate: number | null
  /** Cases where pass^k is known. Below RELIABILITY_CASES.length means the night was incomplete. */
  casesFullyChecked: number
  spentCents: number
  ceilingCents: number
  stoppedBy: 'ceiling' | 'deadline' | null
  /** A gate may only read this summary when this is true. */
  complete: boolean
}

export interface RunOptions {
  k: number
  /** Hard spend ceiling for the whole night. A batch is not started unless it fits at worst case. */
  ceilingCents: number
  /** Upper bound on one run's cost — the pre-charge that makes the ceiling a ceiling. */
  worstRunCents: number
  /** Wall-clock budget; runs not started by then are unchecked. */
  deadlineMs: number
  /** Per-run timeout. */
  runTimeoutMs: number
  now?: () => number
}

/**
 * Runs every case k times. The k runs of one case go in parallel (they are independent samples);
 * cases go one after another so the ceiling and deadline are checked between them.
 */
export async function runReliability(
  answer: Answerer,
  opts: RunOptions,
  cases: readonly ReliabilityCase[] = RELIABILITY_CASES,
): Promise<ReliabilitySummary> {
  const now = opts.now ?? Date.now
  const t0 = now()
  let spent = 0
  let stoppedBy: ReliabilitySummary['stoppedBy'] = null
  const scores: CaseScore[] = []

  for (const c of cases) {
    if (!stoppedBy && spent + opts.k * opts.worstRunCents > opts.ceilingCents) stoppedBy = 'ceiling'
    if (!stoppedBy && now() - t0 > opts.deadlineMs) stoppedBy = 'deadline'
    if (stoppedBy) {
      const skipped: RunResult[] = Array.from({ length: opts.k }, () => ({ status: 'unchecked' as const, reasons: ['not_run:' + stoppedBy], figures: [], costCents: 0 }))
      scores.push(scoreCase(c.id, opts.k, skipped))
      continue
    }
    const runs = await Promise.all(Array.from({ length: opts.k }, async (): Promise<RunResult> => {
      const ctrl = new AbortController()
      const timer = setTimeout(() => ctrl.abort(), opts.runTimeoutMs)
      try {
        return scoreRun(c, await answer(c, ctrl.signal))
      } catch (e) {
        return { status: 'error', reasons: ['threw:' + String((e as Error)?.message ?? e).slice(0, 60)], figures: [], costCents: 0 }
      } finally {
        clearTimeout(timer)
      }
    }))
    // Reported cost plus half a cent per run: the provider rounds each loop's cost to whole cents
    // (cost.ts computeCostCentsWithCache), so a ~1.4c run reports 1c. Charging the rounding bound
    // keeps the running total an upper bound, which is what a ceiling has to compare against.
    spent += runs.reduce((s, r) => s + (r.costCents || 0) + 0.5, 0)
    scores.push(scoreCase(c.id, opts.k, runs))
  }

  const checkedCases = scores.filter(s => s.passAt1 !== null)
  const known = scores.filter(s => s.passHatK !== null)
  return {
    k: opts.k,
    cases: scores,
    meanPassAt1: checkedCases.length > 0
      ? +(checkedCases.reduce((s, c) => s + (c.passAt1 as number), 0) / checkedCases.length).toFixed(3)
      : null,
    passHatKRate: known.length > 0 ? +(known.filter(s => s.passHatK).length / known.length).toFixed(3) : null,
    casesFullyChecked: known.length,
    spentCents: spent,
    ceilingCents: opts.ceilingCents,
    stoppedBy,
    complete: known.length === cases.length,
  }
}

/**
 * THE NIGHTLY SETTINGS (cron/reliability-eval). Lives here, not in the route: a Next.js route file
 * may only export its handlers and segment config.
 */
export const NIGHTLY_OPTS: RunOptions = {
  k: 5,
  ceilingCents: 150,
  // Worst case for ONE run: haiku, ≤4 tool-loop iterations, each ≤2,000 output tokens, input growing
  // to ~20k tokens as tool rows accumulate, plus the ~8k cached prefix written once at 1.25×:
  // 4 × (20,000 × $1/M + 2,000 × $5/M) + 8,000 × $1.25/M ≈ $0.13 → 15 cents. Typical is ~1.4 cents
  // (ask_aria_haiku, measured: 1,599 in / 166 out / 7,948 cache-write / 11,492 cache-read).
  // Rates: https://platform.claude.com/docs/en/about-claude/pricing, read 19 Dec 2026 —
  // Haiku 4.5 $1/MTok in, $5/MTok out, $1.25/MTok 5-min cache write, $0.10/MTok cache read.
  worstRunCents: 15,
  // The dispatcher shares one 300s function with outcome-check (≤60s). 180s keeps the whole hour inside it.
  deadlineMs: 180_000,
  runTimeoutMs: 40_000,
}
