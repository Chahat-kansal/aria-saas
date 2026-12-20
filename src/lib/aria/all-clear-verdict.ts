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

/**
 * FIX-ROUND-8 P2 (phone audit 6, W3) — /dashboard/daily-briefing said "All items well-stocked" and
 * "Low stock items 0" for a shop with no products in Aria. Same class as N3: zero low-stock items out of
 * zero products is not a verdict. The briefing snapshot already carries `product_count`; an older snapshot
 * (history rows, cached briefings) without it reads as unknown — no claim either way.
 */
export interface BriefingStock {
  /** Executive-summary line, or null for no line. */
  bullet: string | null
  /** "Low stock items" tile value. */
  tileValue: string
  /** Tile sub-line. */
  tileSub?: string
}

export function briefingStock(productCount: number | null | undefined, lowCount: number | null | undefined, lowNames: string[] = []): BriefingStock {
  const low = Number(lowCount) || 0
  const count = typeof productCount === 'number' && Number.isFinite(productCount) ? productCount : null
  switch (stockVerdict(count, low)) {
    case 'low':
      return {
        bullet: `${low} item${low > 1 ? 's' : ''} running low on stock${lowNames.length ? `: ${lowNames.slice(0, 2).join(', ')}` : ''}`,
        tileValue: String(low),
        tileSub: lowNames[0],
      }
    case 'healthy':
      return { bullet: 'All items well-stocked', tileValue: '0' }
    case 'no-products':
      return { bullet: 'No products in Aria yet, so there is no stock to check — add your products to track stock', tileValue: '—', tileSub: 'No products yet' }
    default:
      return { bullet: null, tileValue: '—' }
  }
}
