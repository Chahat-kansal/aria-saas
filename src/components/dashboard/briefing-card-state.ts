// FIX-SWEEP-B (20 Dec 2026) — the dashboard's council briefing card could sit on "Council is deliberating..."
// for ever: its read had no timeout and swallowed failures, and for a business with no sales it auto-started a
// (paid) generation that had nothing to brief on. This decides which FINAL state the card shows; every input
// path ends in one of them. Pure, so it is tested without rendering.

export type BriefingCardState = 'loading' | 'briefing' | 'no_data' | 'error' | 'empty'

export interface BriefingCardInputs {
  /** The first reads (briefing + data quality) have not settled yet. Bounded by the read timeout. */
  loading: boolean
  hasBriefing: boolean
  /** The last briefing read failed or timed out (message shown to the owner). */
  error: string | null
  /**
   * data-quality's pos_score = min(100, completed-or-not-voided sales in 30 days). 0 → nothing to brief on.
   * null → data quality could not be read (unknown, so it does not block the existing path).
   */
  posScore: number | null
}

export function briefingCardState(i: BriefingCardInputs): BriefingCardState {
  if (i.loading) return 'loading'
  if (i.hasBriefing) return 'briefing'
  if (i.posScore === 0) return 'no_data'
  if (i.error) return 'error'
  return 'empty'
}

/** Only the 'empty' state may auto-start a generation; never with no data, never after a failure. */
export function shouldAutoGenerate(state: BriefingCardState, alreadyTried: boolean): boolean {
  return state === 'empty' && !alreadyTried
}
