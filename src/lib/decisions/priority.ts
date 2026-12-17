// LIVE-REPAIR-1 — the one place a decision's priority word is made safe for the database.
//
// `aria_autopilot_actions_priority_check` allows exactly: urgent | important | routine.
// Callers speak other vocabularies (high/medium/low from model output, critical from agents),
// and a word outside the three is REJECTED by the constraint: the decision is never created and
// the owner never sees it. Measured on production 17 Dec 2026 15:00 UTC:
//   [createDecision] insert failed parallel_review … violates check constraint
//   "aria_autopilot_actions_priority_check"   (parallel-orchestrator passes 'medium')
//
// The mapping is the one `aria/brain.ts` and the cashup/stocktake routes already apply by hand;
// it lives here so createDecision applies it for every caller instead of each caller remembering.

export type DecisionPriority = 'urgent' | 'important' | 'routine'

/**
 * null / undefined / empty → null (the column is left unset, as before).
 * Anything else is mapped onto the three words the database accepts.
 */
export function normalizeDecisionPriority(raw: string | null | undefined): DecisionPriority | null {
  if (raw === null || raw === undefined) return null
  const p = String(raw).trim().toLowerCase()
  if (p === '') return null
  if (p === 'urgent' || p === 'critical' || p === 'high') return 'urgent'
  if (p === 'important' || p === 'medium') return 'important'
  return 'routine'
}
