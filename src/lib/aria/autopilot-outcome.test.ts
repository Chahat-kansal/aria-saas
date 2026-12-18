import { describe, it, expect } from 'vitest'
import { readOutcomeFields, OUTCOME_NOTE_MAX } from './autopilot-outcome'

// LIVE-REPAIR-2 phase 3 — "Save outcome" on the Autopilot page must be able to save.
//
// MUTATION CHECK: make readOutcomeFields return `{ ok: true, fields: {} }` unconditionally (what
// the route effectively did before — it read `status` only) and the first test goes red.

describe('readOutcomeFields', () => {
  it('reads what the Autopilot page sends', () => {
    expect(readOutcomeFields({ outcome_note: 'Sold out by Friday', outcome_revenue_cents: 12050 }))
      .toEqual({ ok: true, fields: { outcome_note: 'Sold out by Friday', outcome_revenue_cents: 12050 } })
  })

  it('the page sends null for an empty box — that clears the field, it is not an error', () => {
    expect(readOutcomeFields({ outcome_note: null, outcome_revenue_cents: null }))
      .toEqual({ ok: true, fields: { outcome_note: null, outcome_revenue_cents: null } })
  })

  it('an approve / reject body is left alone: no outcome field is written', () => {
    expect(readOutcomeFields({ status: 'approved' })).toEqual({ ok: true, fields: {} })
    expect(readOutcomeFields(undefined)).toEqual({ ok: true, fields: {} })
  })

  it('never stores a figure that is not whole cents', () => {
    expect(readOutcomeFields({ outcome_revenue_cents: 120.5 })).toEqual({ ok: false, error: 'outcome_revenue_cents must be whole cents' })
    expect(readOutcomeFields({ outcome_revenue_cents: '12050' })).toEqual({ ok: false, error: 'outcome_revenue_cents must be whole cents' })
    expect(readOutcomeFields({ outcome_revenue_cents: Number.NaN })).toEqual({ ok: false, error: 'outcome_revenue_cents must be whole cents' })
  })

  it('refuses a note that is not text and caps a very long one', () => {
    expect(readOutcomeFields({ outcome_note: { a: 1 } })).toEqual({ ok: false, error: 'outcome_note must be text' })
    const r = readOutcomeFields({ outcome_note: 'x'.repeat(OUTCOME_NOTE_MAX + 50) })
    expect(r.ok && r.fields.outcome_note?.length).toBe(OUTCOME_NOTE_MAX)
  })

  it('a blank note is stored as empty, not as spaces', () => {
    expect(readOutcomeFields({ outcome_note: '   ' })).toEqual({ ok: true, fields: { outcome_note: null } })
  })
})
