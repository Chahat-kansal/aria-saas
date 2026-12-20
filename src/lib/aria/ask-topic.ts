/**
 * FIX-SWEEP-A PHASE 2 — `/dashboard/ask-aria?topic=<page>`.
 *
 * Every AriaSays banner links "Ask more" to `?topic=<its page key>`, and the default Ask surface
 * ignored the parameter, so every "Ask more" opened a blank Ask Aria. This turns the page key into a
 * starting question for the composer.
 *
 * PREFILLED, NOT SENT. `?q=` auto-sends because `q` is the owner's own words (the command bar puts
 * what they typed there). `topic` is a page label the product chose, so sending it would spend a
 * model call on a question the owner never asked. The composer is filled; the owner presses send.
 *
 * Unknown keys still produce a question from the key itself, so a new AriaSays page never falls
 * back to the blank screen. Anything that is not a plain page key (empty, too long, odd characters)
 * returns null — a hand-made URL cannot put arbitrary text in the composer.
 */

const TOPIC_LABELS: Record<string, string> = {
  'ad-network': 'my ad network',
  bookings: 'my bookings',
  bundles: 'my bundles',
  'cash-flow': 'my cash flow',
  community: 'my community',
  'community-profile': 'my community profile',
  customers: 'my customers',
  // FIX-ROUND-3A P6 — the two pages are now separate topics (audit row 48: Parcel's "Ask more" asked about food delivery).
  delivery: 'my deliveries',
  'parcel-tracking': 'my parcel deliveries and carriers',
  'dynamic-pricing': 'my dynamic pricing',
  'in-store': 'in-store trade',
  invoices: 'my invoices',
  loyalty: 'my loyalty program',
  marketing: 'my marketing',
  marketplace: 'the marketplace',
  'missed-demand': 'missed demand',
  orders: 'my orders',
  'quote-builder': 'my quotes',
  reviews: 'my reviews',
  seo: 'my SEO',
  'shift-reports': 'my shift reports',
  'slow-day': 'my slow days',
  staff: 'my staff',
  stocktake: 'my stocktake',
  suppliers: 'my suppliers',
  variance: 'my stock variance',
  'weekly-reports': 'my weekly reports',
}

const TOPIC_KEY_RE = /^[a-z0-9][a-z0-9-]{0,39}$/

/** The composer text for a `?topic=` value, or null when there is nothing safe to prefill. */
export function topicPrompt(topic: string | null | undefined): string | null {
  if (typeof topic !== 'string') return null
  const key = topic.trim().toLowerCase()
  if (!TOPIC_KEY_RE.test(key)) return null
  const label = TOPIC_LABELS[key] ?? key.replace(/-/g, ' ')
  return `Tell me more about ${label} — what stands out, and what should I do next?`
}
