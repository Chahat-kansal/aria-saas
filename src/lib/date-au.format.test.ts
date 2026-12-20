import { describe, it, expect } from 'vitest'
import { formatAuDate } from './date-au'

// FIX-ROUND-3B Phase 6 (formatAuDate in date-au.ts) — MUTATION CHECK: return `${mo}/${d}/${y}` (US order) → 1 red (01/01 is order-symmetric).
describe('formatAuDate', () => {
  it('renders an ISO calendar date as dd/mm/yyyy', () => {
    expect(formatAuDate('2026-12-20')).toBe('20/12/2026')
    expect(formatAuDate('2027-02-03')).toBe('03/02/2027')
  })
  it('never shifts the day through a timezone (no Date parsing)', () => {
    expect(formatAuDate('2026-01-01')).toBe('01/01/2026')
  })
  it('returns empty for empty, partial or invalid values (the field then shows its hint)', () => {
    for (const v of ['', null, undefined, '2026-13-01', '2026-00-10', '20/12/2026', '2026-12']) {
      expect(formatAuDate(v as string)).toBe('')
    }
  })
})
