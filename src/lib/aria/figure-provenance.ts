/**
 * MS16 PHASE 4 — CLICKABLE FIGURES THAT EXPAND THEIR PROVENANCE.
 *
 * The contract shows every number in an answer underlined and clickable, opening a panel that says
 * where it came from. That is only honest if the provenance is REAL, so this module does not
 * invent one: it reuses MS15's verifier anchors (the values actually computed from the business's
 * rows this turn) and MS9's cost-provenance tiers.
 *
 * THE RULE THIS ENFORCES (decision table): "any figure that would render without a provenance tier
 * is not ready — show the figure with its tier, or don't show the figure." So a figure gets one of
 * three treatments and never a fourth:
 *
 *   verified   — matches a value computed this turn. Blue underline, source named.
 *   estimated  — matches, but the cost beneath it is catalogue/unknown tier. Amber underline.
 *   plain      — no anchors were supplied for this turn, so nothing is claimed about it. NOT
 *                underlined, NOT clickable. An un-underlined number makes no promise; a blue one
 *                that turns out to be unbacked is the lie.
 *
 * Pure and dependency-free, so the same function runs in the route and in a test.
 */

import { isReceipt, type FigureKind, type FigureReceipt } from './figure-receipt'
import { matchFigure } from './evidence/number-matcher'

/**
 * TRUST-1 adds a fourth treatment, `untraced`, and it is OPT-IN (`markUntraced`).
 *
 *   untraced   — a dollar or percentage figure the answer states that matches NOTHING computed from
 *                the business's rows this turn. Rendered unknown-styled, and tapping it says why. It
 *                is never presented as fact. Only the Ask Aria answer renderer opts in; every other
 *                caller (Works plans and reports) keeps the original three-tier contract unchanged.
 */
export type FigureTier = 'verified' | 'estimated' | 'plain' | 'untraced'

export interface FigureSegment {
  kind: 'text' | 'figure'
  text: string
  tier?: FigureTier
  /** Owner-facing sentence: where this number came from. Present only for verified/estimated. */
  source?: string
  /** TRUST-1 — table, window and computed-at, when the code that ran the query recorded them. */
  receipt?: FigureReceipt
  /** TRUST-1 — present only on `untraced`: why this number could not be traced. */
  reason?: string
  /** BRAIN-3 P2 — the evidence-ledger rows behind this figure (this turn), when the turn recorded them. */
  evidence?: FigureEvidence
}

/**
 * BRAIN-3 P2 — the per-turn figure→ledger map the spine attaches as `provenance.evidence`
 * (lib/aria/evidence/turn-evidence.ts). Declared structurally HERE because this module runs in the
 * browser and must not import the server-side evidence modules.
 */
export interface ProvenanceEvidence {
  turn_id: string
  figures: Array<{ text: string; value: number; status: 'sourced' | 'derived' | 'unknown' | 'absence'; source_ids: string[]; derivation?: string }>
  sources: Array<{ source_id: string; tool_name: string; computed_at: string; row_count: number | null }>
}

export interface FigureEvidence {
  turnId: string
  status: 'sourced' | 'derived'
  sourceIds: string[]
  sources: ProvenanceEvidence['sources']
  derivation?: string
}

/** Same shape the verifier already matches on. Kept identical on purpose. */
const FIGURE_RE = /(?:A?\$\s?-?[\d,]+(?:\.\d+)?)|(?:-?[\d,]+(?:\.\d+)?\s?%)/g

/** 0.5% — a rounded citation of a real figure is the same figure, not a different one.
 *  BRAIN-3 P2: the rule lives in evidence/number-matcher.ts as 'symmetric_half_pct'. */

export interface ProvenanceInput {
  /** Values computed from real rows this turn. EMPTY means "we know nothing" — not "nothing matches". */
  anchors?: number[]
  /** Optional per-anchor label, keyed by the anchor value, e.g. 954 → "completed sales, this week". */
  anchorLabels?: Record<string, string>
  /** Cost tiers in play this turn (resolve-cost.ts vocabulary). */
  weakCostTiers?: boolean
  /** TRUST-1 — per-anchor receipt, keyed exactly like `anchorLabels`. Absent on older turns. */
  receipts?: Record<string, FigureReceipt>
  /** TRUST-1 — mark unbacked $/% figures `untraced` instead of `plain`. Opt-in; see FigureTier. */
  markUntraced?: boolean
  /** TRUST-1 — also recognise counts ("954 sales"), matched ONLY against count-kind receipts. */
  matchCounts?: boolean
  /** BRAIN-3 P2 — the turn's ledger map. Only ever ADDS a source; never downgrades a figure. */
  evidence?: ProvenanceEvidence
}

function isEvidence(x: unknown): x is ProvenanceEvidence {
  if (!x || typeof x !== 'object') return false
  const e = x as Record<string, unknown>
  return typeof e.turn_id === 'string' && Array.isArray(e.figures) && Array.isArray(e.sources)
}

/** The ledger rows behind this figure, matched by its text first, then its value. null when none. */
function evidenceFor(ev: ProvenanceEvidence | undefined, raw: string, value: number | null): FigureEvidence | undefined {
  if (!isEvidence(ev) || value === null) return undefined
  const backed = ev.figures.filter(f => (f.status === 'sourced' || f.status === 'derived') && Array.isArray(f.source_ids) && f.source_ids.length > 0)
  const hit = backed.find(f => f.text === raw) ?? backed.find(f => f.value === value)
  if (!hit) return undefined
  const ids = new Set(hit.source_ids)
  return {
    turnId: ev.turn_id,
    status: hit.status as 'sourced' | 'derived',
    sourceIds: [...hit.source_ids],
    sources: ev.sources.filter(s => ids.has(s.source_id)),
    ...(hit.derivation ? { derivation: hit.derivation } : {}),
  }
}

/** Owner-facing names for the ledger's tool names. Unlisted names are shown as they are. */
const TOOL_LABEL: Record<string, string> = {
  anchor_query: 'completed sales and records Aria checked this turn',
  lane_provenance: 'figures Aria computed for this answer',
  buildAskAriaContext: 'your business summary Aria read this turn',
}

function evidenceSentence(e: FigureEvidence): string {
  const names = [...new Set(e.sources.map(s => TOOL_LABEL[s.tool_name] ?? s.tool_name.replace(/_/g, ' ')))]
  const from = names.length ? names.join('; ') : 'your records, this turn'
  return e.status === 'derived' ? `Worked out from ${from}.` : `From ${from}.`
}

function evidenceReceipt(e: FigureEvidence, kind: FigureKind): FigureReceipt | undefined {
  const at = e.sources.map(s => s.computed_at).filter(Boolean).sort().pop()
  if (!at) return undefined
  return { source: [...new Set(e.sources.map(s => s.tool_name))].join(' + ') + ' · evidence ledger', computedAt: at, kind }
}

/**
 * A count is a whole number followed by a noun that names countable records. Deliberately narrow:
 * a bare "18" is as likely a date as a count, and an unmatched count is never flagged — only a
 * receipt of kind `count` with the exact same value can claim it.
 */
const COUNT_SRC = '(?<![\\d.,$])\\b\\d[\\d,]*(?=\\s+(?:completed\\s+|paid\\s+|new\\s+)?'
  + '(?:sales|transactions|orders|customers|members|visits|bookings|items|products|units)\\b)'
const FIGURE_WITH_COUNTS_RE = new RegExp(
  '(?:A?\\$\\s?-?[\\d,]+(?:\\.\\d+)?)|(?:-?[\\d,]+(?:\\.\\d+)?\\s?%)|(?:' + COUNT_SRC + ')', 'g',
)

function kindOf(raw: string): FigureKind {
  if (/\$/.test(raw)) return 'money'
  if (/%/.test(raw)) return 'percent'
  return 'count'
}

function receiptFor(receipts: Record<string, FigureReceipt> | undefined, anchor: number): FigureReceipt | undefined {
  if (!receipts) return undefined
  const r = receipts[String(anchor)] ?? receipts[anchor.toFixed(2)]
  return isReceipt(r) ? r : undefined
}

/** Reasons are owner-facing. They say what is true and stop — no hedging, no blame. */
export const UNTRACED_NO_ANCHORS =
  'No figures computed from your records came with this answer, so Aria cannot show where this number came from. Treat it as unverified.'
export const UNTRACED_NO_MATCH =
  'This does not match any figure Aria computed from your records for this answer. Treat it as unverified.'

function parseFigure(raw: string): number | null {
  const n = Number(raw.replace(/[A$,%\s]/g, ''))
  return Number.isFinite(n) ? n : null
}

function matchAnchor(value: number, anchors: number[]): number | null {
  return matchFigure(value, anchors, 'symmetric_half_pct')
}

/**
 * Split an answer into text and figure segments, tagging each figure with its provenance.
 *
 * With NO anchors every figure comes back `plain` — deliberately. A turn whose ground truth was
 * never captured cannot retroactively vouch for its numbers, and dressing them in a blue underline
 * would be a claim the system cannot support.
 */
/**
 * S6 PHASE 2 — AN ANCHOR EXISTS ONLY IF ITS MEANING CAN BE STATED.
 *
 * A live turn stored 33 anchors and 4 labels, so 29 numbers were underlined-and-clickable with
 * nothing to say. Two separate causes, and both are fixed here rather than hidden at the renderer:
 *
 * 1. UNLABELLED VALUES. route.ts spreads four bare `number[]` sets into the anchor list —
 *    healthAnchors, goalAnchors, benchmarkAnchors, hypothesisAnchors. They carry no per-value
 *    provenance, so they contributed the junk: -800, -600, -100, 100. A chart axis or a percentage
 *    constant is not a source. They are still passed to the VERIFIER (Check 6 validates against a
 *    wider corpus, and more is better there) — they simply stop being stored as clickable sources.
 *
 * 2. COLLISIONS. anchorLabels is keyed by String(value), so two metrics that happen to share a
 *    value collapse to one key and the last write wins. On a quiet day revenue-today, the weekly
 *    target and a promo count are ALL 0 — the owner would click 0 and read whichever label
 *    happened to be assigned last. A number whose meaning is ambiguous cannot be a source, so an
 *    ambiguous value is dropped entirely rather than labelled with a coin-flip.
 *
 * The result is the invariant the UI needs: anchors and labels are the same length, and every
 * stored anchor resolves.
 */
export interface LabelledAnchor { value: number | null | undefined; label: string; receipt?: FigureReceipt }

export function buildProvenance(pairs: LabelledAnchor[]): {
  anchors: number[]; anchorLabels: Record<string, string>; receipts?: Record<string, FigureReceipt>
} {
  const byValue = new Map<string, { value: number; labels: Set<string>; receipt?: FigureReceipt }>()

  for (const { value, label, receipt } of pairs) {
    if (typeof value !== 'number' || !isFinite(value)) continue
    if (typeof label !== 'string' || !label.trim()) continue
    const key = String(value)
    const entry = byValue.get(key) ?? { value, labels: new Set<string>() }
    entry.labels.add(label.trim())
    if (!entry.receipt && isReceipt(receipt)) entry.receipt = receipt
    byValue.set(key, entry)
  }

  const anchors: number[] = []
  const anchorLabels: Record<string, string> = {}
  const receipts: Record<string, FigureReceipt> = {}
  for (const [key, { value, labels, receipt }] of byValue) {
    // Ambiguous: the same number means two different things this turn. Saying either would be a
    // coin-flip presented as a fact, so it is not offered as a source at all.
    if (labels.size !== 1) continue
    anchors.push(value)
    anchorLabels[key] = [...labels][0]!
    // TRUST-1 — the receipt travels only with an UNAMBIGUOUS anchor, for the same reason.
    if (receipt) receipts[key] = receipt
  }
  // `receipts` is present only when at least one exists, so a turn built without any keeps the
  // exact `{ anchors, anchorLabels }` shape every existing reader and test was written against.
  return Object.keys(receipts).length > 0 ? { anchors, anchorLabels, receipts } : { anchors, anchorLabels }
}

export function segmentFigures(text: string, input: ProvenanceInput = {}): FigureSegment[] {
  const src = String(text ?? '')
  const anchors = input.anchors ?? []
  const labels = input.anchorLabels ?? {}
  const segments: FigureSegment[] = []
  let cursor = 0

  for (const m of src.matchAll(input.matchCounts ? FIGURE_WITH_COUNTS_RE : FIGURE_RE)) {
    const raw = m[0]
    const start = m.index ?? 0
    if (start > cursor) segments.push({ kind: 'text', text: src.slice(cursor, start) })

    const value = parseFigure(raw)
    const figKind = kindOf(raw)
    // TRUST-1 — kind-aware candidates. A receipt that says "count" cannot vouch for a dollar figure,
    // and a count can only be vouched for by a count receipt, at the exact value. Anchors without a
    // receipt (every turn stored before TRUST-1) keep their original behaviour for $ and %.
    const candidates = figKind === 'count'
      ? anchors.filter(a => receiptFor(input.receipts, a)?.kind === 'count')
      : anchors.filter(a => { const k = receiptFor(input.receipts, a)?.kind; return !k || k === figKind })
    // An unbacked count is never flagged: "3 items" in a list is the answer's own arithmetic, not a
    // claim about the ledger. GROUNDING-TEETH is about dollars and percentages.
    const flaggable = input.markUntraced === true && figKind !== 'count'
    // BRAIN-3 P2 — a figure an anchor cannot vouch for, but the turn's evidence ledger can, is verified
    // FROM THE LEDGER (its own source sentence and receipt). Evidence never downgrades: an anchor match
    // keeps its anchor label/receipt and simply carries the ledger rows too.
    const ev = evidenceFor(input.evidence, raw, value)
    const anchorHit = anchors.length === 0 || value === null ? null
      : figKind === 'count' ? (candidates.find(a => a === value) ?? null) : matchAnchor(value, candidates)
    if (ev && anchorHit === null) {
      const receipt = evidenceReceipt(ev, figKind)
      segments.push({
        kind: 'figure', text: raw, tier: input.weakCostTiers ? 'estimated' : 'verified',
        source: evidenceSentence(ev), evidence: ev, ...(receipt ? { receipt } : {}),
      })
    } else if (anchors.length === 0 || value === null) {
      // Nothing to check against — say nothing about it, unless the caller asked for the honest flag.
      segments.push(flaggable && value !== null
        ? { kind: 'figure', text: raw, tier: 'untraced', reason: UNTRACED_NO_ANCHORS }
        : { kind: 'figure', text: raw, tier: 'plain' })
    } else {
      const hit = figKind === 'count'
        ? (candidates.find(a => a === value) ?? null)
        : matchAnchor(value, candidates)
      if (hit === null) {
        // It matches nothing we computed. The VERIFIER blocks this case upstream; if one ever
        // reaches the UI it is shown plain rather than endorsed — or, opted in, flagged untraced.
        segments.push(flaggable
          ? { kind: 'figure', text: raw, tier: 'untraced', reason: UNTRACED_NO_MATCH }
          : { kind: 'figure', text: raw, tier: 'plain' })
      } else {
        const tier: FigureTier = input.weakCostTiers ? 'estimated' : 'verified'
        const label = labels[String(hit)] ?? labels[hit.toFixed(2)]
        const receipt = receiptFor(input.receipts, hit)
        segments.push({
          kind: 'figure',
          text: raw,
          tier,
          ...(receipt ? { receipt } : {}),
          ...(ev ? { evidence: ev } : {}),
          source: tier === 'estimated'
            ? `${label ?? 'Computed from your data this turn'} — but the cost behind it is an estimate, not a recorded purchase price, so treat the margin as indicative.`
            : (label ?? 'Computed from your data this turn.'),
        })
      }
    }
    cursor = start + raw.length
  }

  if (cursor < src.length) segments.push({ kind: 'text', text: src.slice(cursor) })
  return segments
}

/**
 * TRUST-1 — what the Ask Aria answer renderer passes. Opts into the honest flag and count matching,
 * but NEVER flags while streaming: provenance arrives with the finished answer, so flagging early
 * would flash every number grey and then blue. Lives here (not in the .tsx) so it is unit-tested.
 */
export function answerSurfaceInput(provenance: ProvenanceInput | null | undefined, streaming: boolean): ProvenanceInput {
  return { ...(provenance ?? {}), markUntraced: !streaming, matchCounts: true }
}

/** True when any figure in this answer carries real provenance — drives whether hints are shown. */
export function hasProvenance(segments: FigureSegment[]): boolean {
  return segments.some(s => s.kind === 'figure' && s.tier !== 'plain')
}
