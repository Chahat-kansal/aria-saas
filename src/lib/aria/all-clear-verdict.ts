/**
 * FIX-ROUND-3A Phase 2 — "all clear" only when there was something to check.
 *
 * Phone audit 2 found two new false all-clears on a business with no products and no staff:
 *   N3  dashboard "Inventory health — All stock levels healthy ✓"  (0 products; also shown when the
 *       products request failed, because the catch returned an empty list)
 *   N5  staff "No visa expiry risks in the next 30 days — your team's compliance is clear"  (0 staff;
 *       the model was told "0 staff members have visa expiring" and filled in the reassurance)
 * Same class FIX-HONESTY-1 fixed on eight other pages: an empty list is not a verdict. Pure so the
 * branch logic is behaviour-tested, not just source-railed.
 */

export type StockVerdict = 'low' | 'healthy' | 'no-products' | 'unknown'

/**
 * @param productCount products Aria could see; null = the read failed
 * @param lowCount     products at or below their reorder point
 */
export function stockVerdict(productCount: number | null, lowCount: number): StockVerdict {
  if (lowCount > 0) return 'low'
  if (productCount == null) return 'unknown'
  if (productCount === 0) return 'no-products'
  return 'healthy'
}

export interface VisaFacts {
  /** All staff records for the business. */
  staffTotal: number
  /** Staff with a visa expiry date recorded at all. */
  withVisaDate: number
  /** Staff whose recorded visa expires within the next 30 days. */
  expiringSoon: number
}

export type VisaInsight =
  | { kind: 'no_data' }
  | { kind: 'text'; text: string }
  | { kind: 'llm' }

/**
 * Decide what the staff-compliance strip may say. Only when someone's visa is actually expiring is a
 * model asked to phrase it; the quiet cases are stated deterministically, and never as "compliance
 * is clear" — Aria only knows the dates it has been given.
 */
export function visaInsight(f: VisaFacts): VisaInsight {
  if (f.staffTotal <= 0) return { kind: 'no_data' }
  if (f.expiringSoon > 0) return { kind: 'llm' }
  if (f.withVisaDate === 0) {
    return { kind: 'text', text: `None of your ${f.staffTotal} staff have a visa expiry date recorded, so Aria can't check visa expiries yet.` }
  }
  const missing = f.staffTotal - f.withVisaDate
  return {
    kind: 'text',
    text: `No recorded visa expiries in the next 30 days.` +
      (missing > 0 ? ` ${missing} of ${f.staffTotal} staff have no visa date recorded, so they aren't checked.` : ''),
  }
}

/** FIX-ROUND-3A P2 (audit N8) — the place a forecast is for; never a city the venue isn't in. */
export function weatherPlaceLabel({ hasCoords, place }: { hasCoords: boolean; place?: string | null }): string {
  if (!hasCoords) return 'Melbourne (default)'
  const p = (place ?? '').trim()
  return p || 'your area'
}
