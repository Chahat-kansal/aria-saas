/**
 * BRAIN-3 P2 — WHAT THE TURN'S RESPONSE SAYS ABOUT ITS NUMBERS.
 *
 * After stage 5, the spine maps every figure in the answer to the ledger rows behind it
 * (`matchFiguresToLedger`) and carries the map in the response — ADDITIVELY, inside `provenance`:
 *
 *   provenance.evidence = { turn_id, figures: [{ text, value, status, source_ids, derivation? }],
 *                           sources: [{ source_id, tool_name, computed_at, row_count }] }
 *
 * Why inside `provenance`: the Ask surface already passes `result.provenance` straight to the answer
 * renderer and stores it with the thread message (S3 P1), so the receipt UI gets the map with no change
 * to the surface's data flow, and a reopened thread keeps it. Every existing key of `provenance` is
 * untouched; a lane that had no provenance gets `{ anchors: [], anchorLabels: {}, evidence }`, which the
 * renderer reads exactly as it read "no provenance" before (empty anchors), plus the evidence.
 *
 * Every consumer of the field is in this repo (AnswerMarkdown / AskAriaTransition / figure-provenance).
 * Pure.
 */
import { makeTurnResult, type TurnResult } from '../ask/pipeline/types'
import { matchFiguresToLedger, type FigureStatus } from './number-matcher'
import type { TurnLedger } from './ledger'
import { extractNumbers } from '../response-validator'

export const MAX_EVIDENCE_FIGURES = 100
export const MAX_EVIDENCE_SOURCES = 50

export interface EvidenceFigure {
  readonly text: string
  readonly value: number
  readonly status: FigureStatus
  readonly source_ids: string[]
  readonly derivation?: string
}

export interface EvidenceSource {
  readonly source_id: string
  readonly tool_name: string
  readonly computed_at: string
  readonly row_count: number | null
}

export interface TurnEvidence {
  readonly turn_id: string
  readonly figures: EvidenceFigure[]
  readonly sources: EvidenceSource[]
}

/** The evidence for an answer, or null when there is no prose, no figure, or nothing was recorded this turn. */
export function buildTurnEvidence(ledger: TurnLedger, text: string | null, question = ''): TurnEvidence | null {
  if (!text || !text.trim() || ledger.size === 0) return null
  const figures = matchFiguresToLedger(text, ledger.numbers(), extractNumbers(question))
  // No figure in the answer → nothing to say about figures: absent, not an empty object (the body of a
  // figure-free answer is rendered byte-for-byte as before).
  if (figures.length === 0) return null
  const used = new Set(figures.flatMap(f => f.sourceIds))
  const sources = ledger.entries()
    .filter(e => used.has(e.sourceId))
    .slice(0, MAX_EVIDENCE_SOURCES)
    .map(e => ({ source_id: e.sourceId, tool_name: e.toolName, computed_at: e.computedAt, row_count: e.rowCount }))
  return {
    turn_id: ledger.turnId,
    figures: figures.slice(0, MAX_EVIDENCE_FIGURES).map(f => ({
      text: f.raw, value: f.value, status: f.status, source_ids: [...f.sourceIds],
      ...(f.derivation ? { derivation: f.derivation } : {}),
    })),
    sources,
  }
}

/** The result with `provenance.evidence` added. Every other key of the body is kept, in order. */
export function withEvidence(result: TurnResult, evidence: TurnEvidence): TurnResult {
  const prior = result.body.provenance
  const provenance = prior && typeof prior === 'object' && !Array.isArray(prior)
    ? { ...(prior as Record<string, unknown>), evidence }
    : { anchors: [], anchorLabels: {}, evidence }
  return makeTurnResult(result.lane, { ...result.body, provenance }, result.status)
}

/** Narrowing for evidence read back out of a response or stored JSONB. */
export function isTurnEvidence(x: unknown): x is TurnEvidence {
  if (!x || typeof x !== 'object') return false
  const e = x as Record<string, unknown>
  return typeof e.turn_id === 'string' && Array.isArray(e.figures) && Array.isArray(e.sources)
}
