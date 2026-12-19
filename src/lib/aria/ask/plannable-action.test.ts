import { describe, it, expect } from 'vitest'
import { isPlannableAction, type PlannedAction } from './action-planner'

/** ASK-QUALITY-2 P7 — only a real, supported plan may be staged as a pending action (Approve card). */
const REAL = { type: 'create_promotion' as PlannedAction['type'], title: 'Create 10% off muffins', description: '', preview: [] as string[], affected_count: 3, payload: { discount_amount: 10 } as Record<string, unknown>, estimated_impact: '', reversible: true, risk: 'low' as const, requires_confirmation: true as const } satisfies PlannedAction

describe('isPlannableAction', () => {
  it('a real supported plan is plannable', () => {
    expect(isPlannableAction(REAL)).toBe(true)
  })
  it('the live 20 Dec failure — "How to Add Products — Not a Supported Action" — is not', () => {
    expect(isPlannableAction({ ...REAL, type: 'mark_products', title: 'How to Add Products — Not a Supported Action', affected_count: 0, payload: {} })).toBe(false)
  })
  it('an unknown type, create_agent (composer-only), a missing payload, or null is not', () => {
    expect(isPlannableAction({ ...REAL, type: 'create_product' as never })).toBe(false)
    expect(isPlannableAction({ ...REAL, type: 'create_agent' })).toBe(false)
    expect(isPlannableAction({ ...REAL, payload: undefined })).toBe(false)
    expect(isPlannableAction(null)).toBe(false)
  })
  it('self-described unsupported / not possible in the description is not', () => {
    expect(isPlannableAction({ ...REAL, description: 'This is unsupported in Aria.' })).toBe(false)
    expect(isPlannableAction({ ...REAL, estimated_impact: 'No action — cannot be done here' })).toBe(false)
  })
})
