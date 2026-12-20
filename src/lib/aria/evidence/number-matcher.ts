/**
 * BRAIN-3 P2 — THE ONE NUMBER-MATCHER.
 *
 * Before this file the question "is this figure one we computed?" was answered by SEVEN inline copies
 * across three verifier engines (pipeline/verify.ts header), in two different tolerances:
 *
 *   RELATIVE_2PCT  `n === v || (n > 0 && |n − v| / n ≤ 0.02)`
 *                  ground-guard.ts `grounded()` (~25 callers) · response-validator.ts
 *                  `stripUngroundedNumbers` + Check 6 · validate-summary.ts `filterUngrounded`
 *   SYMMETRIC_HALF_PCT  `a === v || |a − v| / max(|a|, |v|, 1) ≤ 0.005`
 *                  verifier.ts `matchesAnyAnchor` (MS15) · figure-provenance.ts `matchAnchor` (MS16)
 *
 * Every one of them now calls `matchFigure()` with ITS OWN rule, so no verdict anywhere changes in this
 * phase (RULE 0 — the two tolerances still disagree, and that is recorded, not quietly resolved). What
 * changes is that there is one place to fix a matching bug, and one place the evidence ledger matches.
 *
 * `isDerivedFigure` (ASK-QUALITY-2 P8) moved here unchanged; verifier.ts re-exports it so every import
 * keeps working. `findDerivation` is the same search, returning WHICH operands produced the figure — what
 * the ledger needs to say "derived from source X and source Y".
 *
 * Pure: no imports, no database, no model.
 */

export type MatchRule = 'relative_2pct' | 'symmetric_half_pct'

/** The candidate a figure matched, or null. The candidate list is searched in order. */
export function matchFigure(value: number, candidates: readonly number[], rule: MatchRule): number | null {
  for (const n of candidates) {
    if (n === value) return n
    if (rule === 'relative_2pct') {
      if (n > 0 && Math.abs(n - value) / n <= 0.02) return n
    } else {
      const scale = Math.max(Math.abs(n), Math.abs(value), 1)
      if (Math.abs(n - value) / scale <= 0.005) return n
    }
  }
  return null
}

export function matchesAny(value: number, candidates: readonly number[], rule: MatchRule): boolean {
  return matchFigure(value, candidates, rule) !== null
}

/* ── derived figures (moved from verifier.ts, ASK-QUALITY-2 P8 — semantics unchanged) ─────────── */

const DERIVATION_OPERAND_CAP = 60

export interface Derivation {
  readonly op: 'sum' | 'mean' | 'a+b' | '|a-b|' | '(a+b)/2' | 'a*b' | 'a/b' | 'pct_change' | 'share'
  readonly operands: readonly number[]
}

/**
 * Accepted derivations of two operands a, b: a+b, |a−b|, a×b, a÷b, (a+b)/2; of all operands: sum and
 * mean. For a % figure: (a−b)/b×100 (either sign) and a/b×100 (share). Tolerance is the stated
 * precision — half a unit of the last stated digit — or 0.05% of the value, whichever is larger. Operands
 * below 2 are ignored for × and ÷ (identity laundering), and the operand list is capped so a huge tool
 * result cannot make every number derivable.
 */
export function findDerivation(value: number, operands: readonly number[], opts: { percent: boolean; decimals: number }): Derivation | null {
  const ops = [...new Set(operands.filter(n => Number.isFinite(n) && n !== 0))].slice(0, DERIVATION_OPERAND_CAP)
  if (ops.length === 0) return null
  const tol = Math.max(0.5 * Math.pow(10, -opts.decimals), Math.abs(value) * 0.0005)
  const hit = (c: number) => Number.isFinite(c) && Math.abs(c - value) <= tol
  if (!opts.percent) {
    const sum = ops.reduce((x, y) => x + y, 0)
    if (ops.length >= 3 && hit(sum)) return { op: 'sum', operands: ops }
    if (ops.length >= 3 && hit(sum / ops.length)) return { op: 'mean', operands: ops }
  }
  for (let i = 0; i < ops.length; i++) {
    for (let j = 0; j < ops.length; j++) {
      if (i === j) continue
      const a = ops[i]!, b = ops[j]!
      if (opts.percent) {
        if (hit(((a - b) / b) * 100) || hit(Math.abs(((a - b) / b) * 100))) return { op: 'pct_change', operands: [a, b] }
        if (hit((a / b) * 100)) return { op: 'share', operands: [a, b] }
      } else {
        if (j > i && hit(a + b)) return { op: 'a+b', operands: [a, b] }
        if (j > i && hit(Math.abs(a - b))) return { op: '|a-b|', operands: [a, b] }
        if (j > i && hit((a + b) / 2)) return { op: '(a+b)/2', operands: [a, b] }
        if (Math.abs(a) >= 2 && Math.abs(b) >= 2 && hit(a * b)) return { op: 'a*b', operands: [a, b] }
        if (Math.abs(a) >= 2 && Math.abs(b) >= 2 && hit(a / b)) return { op: 'a/b', operands: [a, b] }
      }
    }
  }
  return null
}

export function isDerivedFigure(value: number, operands: number[], opts: { percent: boolean; decimals: number }): boolean {
  return findDerivation(value, operands, opts) !== null
}

/* ── figures in an answer ─────────────────────────────────────────────────────────────────────── */

export type FigureKind = 'money' | 'count' | 'percent'

export interface AnswerFigure {
  readonly raw: string
  readonly value: number
  readonly start: number
  readonly end: number
  readonly kind: FigureKind
  readonly decimals: number
}

// verifier.ts's two shapes (NUMBER_RE money/percent and COUNT_RE count + noun), read with positions.
const MONEY_PCT_RE = /(?:A?\$\s?-?[\d,]+(?:\.\d+)?)|(?:-?[\d,]+(?:\.\d+)?\s?%)/g
const COUNT_RE = /\b(\d[\d,]*(?:\.\d+)?)[\s-]?(?:\w{1,8}\s){0,2}(?:units?|members?|reviews?|customers?|sales|orders?|staff|hours?|stars?|transactions?|covers?|visits?)\b/gi

function parse(raw: string): number | null {
  const n = Number(raw.replace(/[A$,%\s]/g, ''))
  return Number.isFinite(n) ? n : null
}

/** Every money, percent and counted figure the answer states, left to right, no overlaps. */
export function extractAnswerFigures(text: string): AnswerFigure[] {
  const src = String(text ?? '')
  const out: AnswerFigure[] = []
  for (const m of src.matchAll(MONEY_PCT_RE)) {
    const value = parse(m[0])
    if (value === null) continue
    const start = m.index ?? 0
    out.push({ raw: m[0], value, start, end: start + m[0].length, kind: /%/.test(m[0]) ? 'percent' : 'money', decimals: (m[0].replace(/[^\d.]/g, '').split('.')[1] ?? '').length })
  }
  for (const m of src.matchAll(COUNT_RE)) {
    const num = m[1]!
    const start = (m.index ?? 0) + m[0].indexOf(num)
    const end = start + num.length
    if (out.some(f => start < f.end && end > f.start)) continue
    const value = parse(num)
    if (value === null) continue
    out.push({ raw: num, value, start, end, kind: 'count', decimals: (num.split('.')[1] ?? '').length })
  }
  return out.sort((a, b) => a.start - b.start)
}

/* ── matching an answer against the evidence ledger ───────────────────────────────────────────── */

/** One ledger row, as the matcher needs it: its id and every finite number in its result. */
export interface EvidenceNumbers {
  readonly sourceId: string
  readonly numbers: readonly number[]
  /**
   * May this row's numbers be OPERANDS of a derived figure? Default true. False for prose the model
   * was shown (prompts, history): its dates, ids and list sizes would make almost any figure derivable
   * — the same exclusion guardMainAnswer() has applied since ASK-QUALITY-2 P8.
   */
  readonly asOperand?: boolean
}

export type FigureStatus = 'sourced' | 'derived' | 'unknown' | 'absence'

export interface FigureSource {
  readonly raw: string
  readonly value: number
  readonly start: number
  readonly end: number
  readonly kind: FigureKind
  readonly status: FigureStatus
  /** Ledger rows the figure (or its operands) came from. Empty for `unknown` / `absence`. */
  readonly sourceIds: readonly string[]
  readonly derivation?: Derivation['op']
}

/** A ledger number in cents is the same figure stated in dollars. */
function withCents(ns: readonly number[]): number[] {
  return ns.concat(ns.filter(n => Number.isInteger(n) && Math.abs(n) >= 100).map(n => n / 100))
}

/**
 * Map every figure in `text` to the ledger rows that back it.
 *   sourced  — matches a number in one or more rows (0.5%, the MS15 rule the Ask verifier applies)
 *   derived  — a sum / difference / product / quotient / % change / share of ledger numbers
 *              (`findDerivation`), sourced to the rows holding its operands
 *   absence  — "$0" / "0%": states that nothing happened, not a measurement (verifier.ts's rule)
 *   unknown  — backed by nothing in the ledger
 * `extraOperands` are numbers the OWNER supplied this turn ("200 coffees at $5"): they may be operands
 * of a derivation but never source a figure on their own.
 */
export function matchFiguresToLedger(text: string, ledger: readonly EvidenceNumbers[], extraOperands: readonly number[] = []): FigureSource[] {
  const rows = ledger.map(r => ({ id: r.sourceId, nums: withCents(r.numbers), operand: r.asOperand !== false }))
  const operands = [...rows.filter(r => r.operand).flatMap(r => r.nums), ...extraOperands]
  return extractAnswerFigures(text).map(f => {
    if (f.value === 0) return { ...f, status: 'absence' as const, sourceIds: [] }
    const direct = rows.filter(r => matchesAny(f.value, r.nums, 'symmetric_half_pct')).map(r => r.id)
    if (direct.length > 0) return { ...f, status: 'sourced' as const, sourceIds: direct }
    const d = findDerivation(f.value, operands, { percent: f.kind === 'percent', decimals: f.decimals })
    if (d) {
      const ids = rows.filter(r => r.operand && d.operands.some(o => r.nums.includes(o))).map(r => r.id)
      // A derivation whose operands are all the owner's own numbers is the owner's arithmetic, not ours.
      if (ids.length > 0) return { ...f, status: 'derived' as const, sourceIds: ids, derivation: d.op }
    }
    return { ...f, status: 'unknown' as const, sourceIds: [] }
  })
}

/**
 * Replace each `unknown` figure in `text` with the word "unknown" — the honest statement, in place,
 * instead of replacing the whole answer with a canned hedge. Counts keep their noun ("unknown
 * customers"); a money figure becomes "unknown"; a percentage "an unknown %". Pure.
 */
export function redactUnknownFigures(text: string, figures: readonly FigureSource[]): { text: string; redacted: string[] } {
  const unknown = figures.filter(f => f.status === 'unknown').sort((a, b) => b.start - a.start)
  let out = String(text ?? '')
  for (const f of unknown) out = out.slice(0, f.start) + (f.kind === 'percent' ? 'an unknown %' : 'unknown') + out.slice(f.end)
  return { text: out, redacted: unknown.map(f => f.raw).reverse() }
}
