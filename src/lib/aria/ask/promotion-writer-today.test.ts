import { describe, it, expect } from 'vitest'
import { buildPromotionRow } from './promotion-writer'

// FIX-ROSTER-TZ P4 — buildPromotionRow defaults starts_at to the caller's VENUE date when given one.
// Mutation: ignore `p.today` → the first assertion goes red.
describe('buildPromotionRow — today', () => {
  it('uses the venue date passed in; an explicit startsAt still wins', () => {
    const a = buildPromotionRow({ businessId: 'b', name: 'X', kind: 'percentage', value: 10, today: '2026-12-21' })
    expect(a.ok && a.row.starts_at).toBe('2026-12-21')
    const b = buildPromotionRow({ businessId: 'b', name: 'X', kind: 'percentage', value: 10, today: '2026-12-21', startsAt: '2027-01-05' })
    expect(b.ok && b.row.starts_at).toBe('2027-01-05')
  })
})
