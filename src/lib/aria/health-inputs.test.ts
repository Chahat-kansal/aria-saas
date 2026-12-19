import { describe, it, expect } from 'vitest'
import { hasHealthInputs } from './health-inputs'

const none = { products: 0, customers: 0, salesThisWeek: 0, salesLastWeek: 0, unansweredReviews: 0, expiringStaff: 0 }
describe('hasHealthInputs — FIX-HONESTY-1: an empty business gets no grade, not an "A"', () => {
  it('nothing to measure → false', () => { expect(hasHealthInputs(none)).toBe(false) })
  it('any one input → true', () => {
    for (const k of Object.keys(none) as Array<keyof typeof none>) expect(hasHealthInputs({ ...none, [k]: 1 })).toBe(true)
  })
})
