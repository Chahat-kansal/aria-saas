// LIVE-REPAIR-2 — the owner's own record of how an action went.
//
// The Autopilot page has a "Save outcome" form: a note, and the revenue the owner says the action
// recovered. It PATCHes { outcome_note, outcome_revenue_cents } to /api/aria/autopilot. That
// handler read `status` and nothing else, so neither field was ever written — the page updated its
// own list as if it had saved, and the entry was gone on the next load. `outcome_note` and
// `outcome_revenue_cents` have been columns on aria_autopilot_actions the whole time.
//
// The figure is the OWNER'S statement. It is stored exactly as given, in whole cents, and is never
// estimated, rounded or filled in here (GROUNDING-TEETH).

export const OUTCOME_NOTE_MAX = 2000

export type OutcomeFields = { outcome_note?: string | null; outcome_revenue_cents?: number | null }

export type OutcomeRead =
  | { ok: true; fields: OutcomeFields }
  | { ok: false; error: string }

/** Reads the two outcome fields off a PATCH body. A field that is absent is left untouched. */
export function readOutcomeFields(body: unknown): OutcomeRead {
  const fields: OutcomeFields = {}
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { ok: true, fields }
  const b = body as Record<string, unknown>

  if ('outcome_note' in b) {
    const note = b.outcome_note
    if (note === null || note === undefined) fields.outcome_note = null
    else if (typeof note === 'string') fields.outcome_note = note.trim() ? note.slice(0, OUTCOME_NOTE_MAX) : null
    else return { ok: false, error: 'outcome_note must be text' }
  }

  if ('outcome_revenue_cents' in b) {
    const cents = b.outcome_revenue_cents
    if (cents === null || cents === undefined) fields.outcome_revenue_cents = null
    else if (typeof cents === 'number' && Number.isInteger(cents)) fields.outcome_revenue_cents = cents
    else return { ok: false, error: 'outcome_revenue_cents must be whole cents' }
  }

  return { ok: true, fields }
}
