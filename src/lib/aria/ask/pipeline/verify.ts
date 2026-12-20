/**
 * M18 · BRAIN-2 PHASE 2 — STAGE 5 RUNS THE VERIFIER THIS REPO ALREADY HAS.
 *
 * ⚠️ THE FIRST VERSION OF THIS FILE WAS A FIFTH IMPLEMENTATION, AND THE SWEEP CAUGHT IT. I wrote an
 * anchor-matching check here, then swept for siblings as RULE 16 #2 requires, and found the 2%
 * tolerance rule written out **six times** (`response-validator.ts` twice, `validate-summary.ts`,
 * `ground-guard.ts`, `manager/review.ts`, and a second `matchesAnyAnchor` in `aria/verifier.ts`)
 * across **three separate engines**:
 *
 * | engine | adoption | what it is |
 * |---|---|---|
 * | `ground-guard.ts` · `guardOutput()` | **~25 call sites** | the widely-adopted one; `strip`/`redact`/`flag` modes, logs to `aria_ai_calls` |
 * | `response-validator.ts` · `stripUngroundedNumbers()` | the council + the briefing cron | sentence-level, 2%, owner-citation bypass |
 * | `aria/verifier.ts` · `verifyResponse()` | **the eval harness, and nothing else** | MS15's purpose-built verifier |
 *
 * **The third one is this stage's job description, and it has never run in production.** Its own
 * header: *"PURE ON PURPOSE. Ground truth is passed in; nothing here queries, and nothing here calls
 * a model… IT SITS AFTER GENERATION… on failure it REFUSES or HEDGES."* It returns
 * `action: 'pass' | 'hedge' | 'refuse'` — which is, word for word, the three verdicts the sprint asked
 * for. It has 25+ assertions in `verifier.test.ts`. And the only thing that ever called it is
 * `evals/run.ts`. It is the seventh instance of this repo's #1 pattern: exists, well made, unreached.
 *
 * So this file does not check anything itself. **It gives that verifier the anchors stage 2 loaded and
 * puts it on every turn** — which is both the smallest possible diff and the largest capability gain
 * available here, because wiring it also makes these reachable from Ask Aria for the first time:
 *
 *   · **the ALLERGEN HARD RULE.** `CLAUDE.md` locks it: no model output may answer allergen or
 *     dietary-safety questions on any surface, gated or disclaimed or not. `verifyResponse` fires that
 *     on the QUESTION, and until now nothing on the ask path asked it.
 *   · the unknown-entity rule, the weak-cost-provenance rule, the house-rule-conflict rule.
 *
 * ⚠️ IT RECORDS, IT DOES NOT APPLY. `verifyResponse` returns a `safeResponse` that would replace the
 * owner's answer. **That is deliberately ignored here.** Swapping owner-facing prose is a behaviour
 * change on a customer-facing surface and needs a human present — so Phase 2 wires the DETECTION and
 * parks the substitution. The body the client receives is byte-identical either way.
 * *(ASK-QUALITY-2 P1, 20 Dec 2026 — founder asked for it: the MAIN lane now applies a `refused`
 * verdict through `guardMainAnswer()` below. `verifyAnswer()` itself still only records.)*
 *
 * ⚠️ TWO TOLERANCES NOW DISAGREE, AND IT IS BETTER TO RECORD THAT THAN TO PICK ONE QUIETLY.
 * `verifyResponse` matches anchors within **0.5%**; the council's own synthesis guard uses **2%**. So a
 * figure the council shipped can be `refused` here. That is a real disagreement between two existing
 * rails, not a new rule invented in this file, and it only ever produces a recorded verdict — never an
 * edit. Unifying the six copies is rail-first work spanning `src/lib/manager/**` and `src/lib/aria/*`,
 * outside this sprint's file domain; it is raised in the run log as a request.
 *
 * ⚠️ ENTITIES ARE DELIBERATELY EMPTY. `verifyResponse`'s entity rule is guarded by `known.size > 0`, so
 * an empty list disables it rather than flagging every Title-Case phrase. Populating it needs product,
 * supplier and staff names in the anchor set — a Phase 1 widening, not a Phase 2 smuggle.
 */
import { verifyResponse } from '@/lib/aria/verifier'
import { extractNumbers } from '@/lib/aria/response-validator'
import { reconcileDayCounts, type DayCountCorrection } from '@/lib/aria/day-count-check'
import type { UpcomingDate } from '@/lib/aria/venue-clock'
import type { TurnGrounding, TurnResult, Verification } from './types'
import { matchFiguresToLedger, redactUnknownFigures, type EvidenceNumbers, type FigureSource } from '@/lib/aria/evidence/number-matcher'

/**
 * STAGE 5. Pure, synchronous, no database, no model.
 *
 * Returns `ran: true` on EVERY result, including the ones with nothing to check — because "ran and
 * found nothing to check" and "did not run" are different facts, and collapsing them is the exact
 * silence this sprint exists to remove. A gate's 429 gets `checkedFigures: 0` and a note saying why,
 * not `{ ran: false }`.
 */
export function verifyAnswer(result: TurnResult, grounding: TurnGrounding, question = ''): Verification {
  return judge((result.text ?? '').trim(), result.lane, grounding, question, []).verification
}

/**
 * The one implementation behind `verifyAnswer()` and `guardMainAnswer()`. `extraAnchors` widens the
 * anchor set with figures the model was actually SHOWN this turn (tool results, its context) — empty
 * for `verifyAnswer()`, so the spine's recorded verdict is byte-identical to what it was.
 * `safeResponse` is the verifier's own honest replacement; only `guardMainAnswer()` ever applies it.
 */
function judge(
  text: string,
  lane: string,
  grounding: TurnGrounding,
  question: string,
  extraAnchors: readonly number[],
  /** ASK-QUALITY-2 P8 — operands a stated figure may be derived from. Absent for `verifyAnswer()`. */
  derivationOperands?: readonly number[],
  /** BRAIN-2B P6 — what may ground a PERCENTAGE (see GroundTruth.percentAnchors). Absent for `verifyAnswer()`. */
  percentAnchors?: readonly number[],
  /** BRAIN-2B P6 — what a PERCENTAGE may be derived from (GroundTruth.percentDerivationOperands). */
  percentDerivationOperands?: readonly number[],
): { verification: Verification; safeResponse: string | null } {
  const anchorSet = grounding.anchorSet
  const anchors = [...anchorSet.figures.map(f => f.value), ...extraAnchors]
  const failedQueries = anchorSet.queries.filter(q => !q.ran).map(q => q.name)

  // An admission gate, a 429, an action-only body. No owner-facing prose to check — a result, not a
  // gap. The allergen rule is still worth running: it fires on the QUESTION, not the answer, and a
  // refusal must not depend on the turn having produced prose.
  const verdictOf = verifyResponse({
    response: text,
    question,
    ground: {
      anchors, entities: {},
      ...(derivationOperands ? { derivationOperands: [...derivationOperands] } : {}),
      ...(percentAnchors ? { percentAnchors: [...anchorSet.figures.map(f => f.value), ...percentAnchors] } : {}),
      ...(percentDerivationOperands ? { percentDerivationOperands: [...percentDerivationOperands] } : {}),
    },
  })

  const figures = verdictOf.findings.filter(f => f.code === 'unverified_number')
  const evidence = verdictOf.findings.slice(0, 4).map(f => f.evidence).filter(Boolean).join(', ')

  if (verdictOf.action === 'pass') {
    return { safeResponse: verdictOf.safeResponse ?? null, verification: {
      ran: true,
      checkedFigures: countFigures(text),
      unsourcedFigures: 0,
      verdict: 'ok',
      note: !text
        ? 'no owner-facing prose in this response (lane ' + lane + ') — nothing to check'
        : 'every figure traced to one of ' + anchors.length + ' ground-truth anchors from '
          + anchorSet.queries.filter(q => q.ran).length + ' queries',
    } }
  }

  // An allergen question is refused outright and no anchor can rescue it — the locked rule is
  // absolute, so it is checked before anything else can soften the verdict.
  if (verdictOf.findings.some(f => f.code === 'allergen_refusal')) {
    return { safeResponse: verdictOf.safeResponse ?? null, verification: {
      ran: true,
      checkedFigures: countFigures(text),
      unsourcedFigures: figures.length,
      verdict: 'refused',
      note: 'ALLERGEN/DIETARY SAFETY — generated text must never answer this (locked rule). '
        + 'Asked: ' + evidence.slice(0, 120),
    } }
  }

  // ⚠️ A FAILED ANCHOR QUERY MUST NOT BECOME A FALSE ACCUSATION. If `revenue_today` threw, today's
  // revenue is not in the anchor set — so a perfectly correct "$822.40" looks unverified. Hedge,
  // never refuse. This is what Phase 1's per-query `ran` flag is for; without it this stage would
  // confidently blame the answer for the loader's outage.
  if (figures.length > 0 && failedQueries.length > 0) {
    return { safeResponse: verdictOf.safeResponse ?? null, verification: {
      ran: true,
      checkedFigures: countFigures(text),
      unsourcedFigures: figures.length,
      verdict: 'hedged',
      note: 'cannot verify ' + evidence + ' — these anchor queries failed, so the matching anchor '
        + 'may simply be missing: ' + failedQueries.join(', '),
    } }
  }

  // Nothing to check against at all. The figures may be right; we cannot say so. The anchor set
  // carries its own reason, so the note says WHY there was nothing rather than only that there was.
  if (figures.length > 0 && anchors.length === 0) {
    return { safeResponse: verdictOf.safeResponse ?? null, verification: {
      ran: true,
      checkedFigures: countFigures(text),
      unsourcedFigures: figures.length,
      verdict: 'hedged',
      note: 'no anchors to check against, so ' + evidence + ' is unverifiable rather than wrong — '
        + (anchorSet.emptyReason ?? 'the anchor set was empty and gave no reason'),
    } }
  }

  return { safeResponse: verdictOf.safeResponse ?? null, verification: {
    ran: true,
    checkedFigures: countFigures(text),
    unsourcedFigures: figures.length,
    verdict: verdictOf.action === 'refuse' ? 'refused' : 'hedged',
    note: verdictOf.findings.map(f => f.code).join(',') + ' — ' + evidence.slice(0, 220),
  } }
}

/**
 * How many figures the verifier had to judge. Counted with ITS regexes, not a third set, so
 * `checkedFigures` and `unsourcedFigures` are measured on the same ruler.
 */
function countFigures(text: string): number {
  if (!text) return 0
  // Mirrors verifier.ts's NUMBER_RE / COUNT_RE. Kept local and private rather than exported from
  // there, because widening that module's surface is outside this sprint's file domain.
  const money = text.match(/(?:A?\$\s?-?[\d,]+(?:\.\d+)?)|(?:-?[\d,]+(?:\.\d+)?\s?%)/g) ?? []
  const counts = text.match(/\b\d[\d,]*(?:\.\d+)?[\s-]?(?:\w{1,8}\s){0,2}(?:units?|members?|reviews?|customers?|sales|orders?|staff|hours?|stars?|transactions?|covers?|visits?)\b/gi) ?? []
  return money.length + counts.length
}

/* ────────────────────────────────────────────────────────────────────────────────────────────────
 * ASK-QUALITY-2 P1 — THE MAIN LANE APPLIES WHAT verify() ALREADY REFUSES.
 *
 * Founder direction, 20 Dec 2026: "fix all issues even aria's reply and briefing everything is dumb".
 * M18 P2 wired the detection and PARKED the substitution (header above: "IT RECORDS, IT DOES NOT
 * APPLY"). The eval measured what that cost: an invented "$1,480.00" (verdict `refused`) and a
 * generated "the Banana Bread is gluten free" (verdict `refused — ALLERGEN`) both reached the owner.
 *
 * This applies it on the MAIN lane only, and only on `refused`:
 *   · `refused` → the verifier's own `safeResponse` (no new wording is invented here — it is the
 *     honest refusal `verifier.ts` has carried since MS15).
 *   · `hedged` (an anchor query failed, or there was nothing to check against) → UNCHANGED. A loader
 *     outage must never turn a correct answer into a refusal.
 *   · `ok` → unchanged.
 *
 * ⚠️ FALSE REFUSALS ARE THE RISK, SO THE ANCHORS ARE EVERYTHING THE MODEL WAS SHOWN. The spine's
 * anchor set is a fixed handful of figures; the main lane's model also reads its context block and
 * calls tools that return arbitrary rows. A figure copied from either is grounded, so `shown` widens
 * the anchors with every number in them. What stays refused is a figure that appears NOWHERE the
 * model could have read it — including a derived one (a sum or % the model computed itself). That
 * last part is the same stance the council's Check 6 already takes; it is recorded in the run log.
 * ──────────────────────────────────────────────────────────────────────────────────────────────── */

export interface MainGuardInput {
  readonly text: string
  readonly question: string
  readonly grounding: TurnGrounding
  /** What the model was shown this turn. Prose is read as prose; data is walked as data. */
  readonly shown?: { readonly prose?: readonly string[]; readonly data?: readonly unknown[] }
  /**
   * ASK-QUALITY-2 P2 — the venue clock's upcoming dates. A "Christmas is 5 days away" that disagrees
   * with the computed count is rewritten to the count (the council's Check 7, `day-count-check.ts`,
   * reused — not a second implementation). Absent → nothing is changed (unknown stays unknown).
   */
  readonly upcoming?: readonly UpcomingDate[]
  /**
   * BRAIN-3 P2 — the turn's evidence-ledger rows (tool results, anchor queries, the context block),
   * already reduced to their numbers. Every one also grounds; their source ids are what each figure
   * in `figures` points at. Absent → the anchors and `shown` are matched exactly as before.
   */
  readonly ledger?: readonly EvidenceNumbers[]
}

export interface MainGuardOutcome {
  /** The text to ship. Equal to the input unless `refused` is set. */
  readonly text: string
  /** Why the text was replaced — null when it was not. */
  readonly refused: 'allergen' | 'figure' | null
  readonly verification: Verification
  /** P2 — day counts rewritten to the venue clock's (empty when none were wrong, or when refused). */
  readonly dayCounts: readonly DayCountCorrection[]
  /**
   * BRAIN-3 P2 — figures the verifier refused that were replaced IN PLACE with "unknown" (the rest of
   * the answer kept), instead of replacing the whole answer with the canned refusal. Empty otherwise.
   */
  readonly unknownFigures: readonly string[]
  /** BRAIN-3 P2 — every figure in the shipped text, mapped to the ledger rows behind it. */
  readonly figures: readonly FigureSource[]
}

/**
 * BRAIN-3 P2 — the evidence the main guard matches against, as ledger-shaped rows: the spine's anchors,
 * every tool-result number (operands too), the prose the model was shown (grounds a figure, never an
 * operand — ASK-QUALITY-2 P8's rule), plus the turn's real ledger rows when the lane recorded them.
 */
export function mainGuardEvidence(input: Pick<MainGuardInput, 'grounding' | 'shown' | 'ledger'>): EvidenceNumbers[] {
  const rows: EvidenceNumbers[] = []
  const anchors = input.grounding.anchorSet.figures.map(f => f.value)
  if (anchors.length) rows.push({ sourceId: 'anchors', numbers: anchors })
  const data: number[] = []
  for (const d of input.shown?.data ?? []) numbersInData(d, data)
  if (data.length) rows.push({ sourceId: 'shown_data', numbers: data })
  const prose: number[] = []
  for (const p of input.shown?.prose ?? []) if (p) prose.push(...extractNumbers(p))
  if (prose.length) rows.push({ sourceId: 'shown_prose', numbers: prose, asOperand: false })
  return [...(input.ledger ?? []), ...rows]
}

/** Every finite number inside a tool result, read structurally — never via a regex over its JSON. */
export function numbersInData(value: unknown, out: number[] = [], depth = 0): number[] {
  if (depth > 8 || value == null) return out
  if (typeof value === 'number') { if (Number.isFinite(value)) out.push(value); return out }
  if (typeof value === 'string') { out.push(...extractNumbers(value)); return out }
  if (Array.isArray(value)) { for (const v of value) numbersInData(v, out, depth + 1); return out }
  if (typeof value === 'object') { for (const v of Object.values(value as Record<string, unknown>)) numbersInData(v, out, depth + 1) }
  return out
}

export function guardMainAnswer(input: MainGuardInput): MainGuardOutcome {
  const extra: number[] = []
  for (const p of input.shown?.prose ?? []) if (p) extra.push(...extractNumbers(p))
  for (const d of input.shown?.data ?? []) numbersInData(d, extra)
  // A tool result's cents column is the same figure the model states in dollars.
  const withCents = extra.concat(extra.filter(n => Number.isInteger(n) && Math.abs(n) >= 100).map(n => n / 100))

  // ASK-QUALITY-2 P8 — a figure DERIVED from the turn's real numbers (sum, difference, product,
  // quotient, % change, share, average — verifier.ts `isDerivedFigure`) is grounded. Operands are the
  // spine's anchors, every tool-result number and the owner's own numbers ("200 coffees at $5") — NOT
  // the context prose, whose dates, ids and list sizes would make almost any figure derivable.
  const operands: number[] = [...input.grounding.anchorSet.figures.map(f => f.value)]
  for (const d of input.shown?.data ?? []) numbersInData(d, operands)
  operands.push(...extractNumbers(input.question ?? ''))
  // BRAIN-3 P2 — the turn's ledger rows ground too (with their cents read as dollars), and are operands
  // unless the row says otherwise. Absent ledger → `extraAnchors` and `operands` are exactly as before.
  const ledgerNums = (input.ledger ?? []).flatMap(l => l.numbers)
  for (const l of input.ledger ?? []) if (l.asOperand !== false) operands.push(...l.numbers)
  // BRAIN-3 P2 — operands get the same cents→dollars reading the anchors get (`withCents` above), the
  // rule the one matcher applies to every ledger row. Without it a sum of two tool figures stated in
  // dollars ("$1,060 + $420 = $1,480" over revenue_cents columns) was refused here while the matcher
  // called it derived — the two disagreed, and the canned refusal shipped (eval ledger.derived-figure-sourced).
  operands.push(...operands.filter(n => Number.isInteger(n) && Math.abs(n) >= 100).map(n => n / 100))
  const extraAnchors = withCents.concat(ledgerNums, ledgerNums.filter(n => Number.isInteger(n) && Math.abs(n) >= 100).map(n => n / 100))
  // BRAIN-2B P6 — GST is one eleventh of a GST-inclusive figure (and 10% of an exclusive one): when the
  // turn is about GST, "the GST in today's $519.50 is $47.23" is arithmetic on a real figure.
  if (/\bGST\b|\bBAS\b/i.test((input.question ?? '') + ' ' + (input.text ?? ''))) operands.push(11, 10)
  // BRAIN-2B P6 — a PERCENTAGE is grounded by a percentage the model was shown, a number in the
  // turn's data / ledger or the owner's own words — never by a bare number anywhere in the system prompt.
  const percentAnchors: number[] = []
  for (const p of input.shown?.prose ?? []) {
    if (!p) continue
    for (const m of p.matchAll(/(-?\d[\d,]*(?:\.\d+)?)\s?%/g)) percentAnchors.push(Number(m[1].replace(/,/g, '')))
  }
  for (const d of input.shown?.data ?? []) numbersInData(d, percentAnchors)
  percentAnchors.push(...ledgerNums, ...extractNumbers(input.question ?? ''))
  const text = input.text ?? ''
  // …and DERIVED only from figures the answer itself states (its non-% numbers), the spine's labelled
  // anchors and the owner's own numbers — a % change shows its two sides, a share shows its whole.
  const pctOps: number[] = [...input.grounding.anchorSet.figures.map(f => f.value), ...extractNumbers(input.question ?? '')]
  for (const m of text.matchAll(/(?:A?\$\s?)?(-?\d[\d,]*(?:\.\d+)?)(?!\s?%|\d)/g)) pctOps.push(Number(m[1].replace(/,/g, '')))
  if (/\bGST\b|\bBAS\b/i.test((input.question ?? '') + ' ' + text)) pctOps.push(11, 10)
  const { verification, safeResponse } = judge(text.trim(), 'main', input.grounding, input.question, extraAnchors, operands, percentAnchors, pctOps)
  const evidence = mainGuardEvidence(input)
  const ownerNumbers = extractNumbers(input.question ?? '')
  if (!verification.ran || verification.verdict !== 'refused' || !safeResponse) {
    // P2 — day counts are corrected on text that SHIPS; a refused text has none left to correct.
    const dc = reconcileDayCounts(text, [...(input.upcoming ?? [])])
    return { text: dc.text, refused: null, verification, dayCounts: dc.corrections, unknownFigures: [], figures: matchFiguresToLedger(dc.text, evidence, ownerNumbers) }
  }
  const allergen = (verification.note ?? '').startsWith('ALLERGEN')
  if (allergen) return { text: safeResponse, refused: 'allergen', verification, dayCounts: [], unknownFigures: [], figures: [] }
  // BRAIN-3 P2 — UNKNOWN STAYS "UNKNOWN", NEVER A CANNED HEDGE. A figure nothing backs is replaced in
  // place by the word "unknown"; everything the owner can rely on stays. Only if that leaves the verdict
  // unexplained (the refusal was not about a figure the matcher can see — e.g. an unknown entity) does
  // the verifier's own refusal ship, as before.
  const mapped = matchFiguresToLedger(text, evidence, ownerNumbers)
  const { text: redacted, redacted: gone } = redactUnknownFigures(text, mapped)
  const recheck = gone.length > 0
    ? judge(redacted.trim(), 'main', input.grounding, input.question, extraAnchors, operands).verification
    : null
  if (gone.length > 0 && recheck && recheck.ran && recheck.verdict !== 'refused') {
    const dc = reconcileDayCounts(redacted, [...(input.upcoming ?? [])])
    return { text: dc.text, refused: 'figure', verification, dayCounts: dc.corrections, unknownFigures: gone, figures: matchFiguresToLedger(dc.text, evidence, ownerNumbers) }
  }
  return { text: safeResponse, refused: 'figure', verification, dayCounts: [], unknownFigures: [], figures: [] }
}
