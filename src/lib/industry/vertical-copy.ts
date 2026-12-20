// FIX-ROUND-4B Phase 2 — ONE place for wording that depends on what kind of business is looking.
// Phone audit rows 34, 35, 51, 53, N19, T10: a retail shop was shown café words ("10th coffee",
// "Recipes suggested", "menu", a "Services" tab, "happy hour"). Every such string on an owner page
// routes through here, keyed by the business's EFFECTIVE type.
//
// Effective type is derived from the canonical resolver (lib/industry/registry.ts →
// resolveProductIndustry), so a MISSING industry is retail — the same default the dashboard takes
// (app/dashboard/page.tsx: `business.industry ?? 'retail'`). Bakery reads as café. Every retail
// subtype (liquor, fashion, convenience, pharmacy) reads as retail.

import { resolveProductIndustry } from './registry'

export type CopyVertical = 'retail' | 'cafe' | 'restaurant'

export function copyVertical(industry?: string | null, subtype?: string | null): CopyVertical {
  const kind = resolveProductIndustry(industry, subtype)
  if (kind === 'cafe' || kind === 'bakery') return 'cafe'
  if (kind === 'restaurant') return 'restaurant'
  return 'retail'
}

export interface VerticalCopy {
  /** Custom features: example chip for a punch-card tracker. */
  punchCardExample: string
  /** Custom features: the "closest to their 10th …" phrase in the request placeholder. */
  tenthVisit: string
  /** In-store kiosk: metric tile label (counts recipes_suggested). */
  kioskIdeasMetric: string
  /** In-store kiosk: settings toggle label (writes recipe_suggestions). */
  kioskIdeasToggle: string
  /** In-store kiosk: line printed on the QR poster. */
  kioskPosterLine: string
  /** Online ordering: what the customer browses ("menu" / "shop"). */
  orderingCatalogue: string
  /** Invoices: tab label, button, modal title and empty state for the billable catalogue. */
  billablesTab: string
  billableAdd: string
  billableNewTitle: string
  billableEditTitle: string
  billablesEmpty: string
  /** Social: example post requests (content calendar). */
  socialPostPlaceholder: string
  /** Social: hashtag library placeholder. */
  socialHashtagPlaceholder: string
  /** Social: CSV bulk-import example row. */
  socialCsvPlaceholder: string
  /** Loyalty: example reward text. */
  rewardExample: string
  /** Loyalty tiers: example perks. */
  perksExample: string
  /** Loyalty triggers: example category. */
  categoryExample: string
  /** Website chat: example product list. */
  productListExample: string
  /** Reels / Studio: example video / image prompts. */
  reelPrompt: string
  studioPrompt: string
  /** Studio (image): FIX-ROUND-5 P6 (audit 4 U3) — the drinks-promo quick template and the prompt placeholder. */
  studioPromoLabel: string
  studioPromoPrompt: string
  studioImagePlaceholder: string
  /** FIX-ROUND-5 P6 (audit row 60) — the booking slug is optional for a shop; said plainly, nothing removed. */
  bookingSlugLabel: string
  bookingSlugNote: string
  hubBookingSetText: string
  /** Community profile Bio placeholder — a complete "e.g." sentence (FIX-ROUND-7 P5, audit V7: the old
   *  fragment "friendly advice, a great range and fair prices." read as cut off). */
  knownForExample: string
  /** Delivery connect: example store name. */
  storeNameExample: string
  /** Staff training: example role tags. */
  roleTagsExample: string
  /** Settings › Trading hours: where the hours are shown (FIX-ROUND-8 P4, audit 6 W8 — "menu" on a retail shop). */
  tradingHoursShownOn: string
}

const RETAIL: VerticalCopy = {
  punchCardExample: '10th purchase reward — punch card tracker',
  tenthVisit: 'closest to their 10th purchase',
  kioskIdeasMetric: 'Ideas suggested',
  kioskIdeasToggle: 'Product ideas & pairings',
  kioskPosterLine: "Scan to ask us anything — recommendations, ideas, what's new in store.",
  orderingCatalogue: 'shop',
  billablesTab: 'Items',
  billableAdd: '+ Add Item',
  billableNewTitle: 'New Item',
  billableEditTitle: 'Edit Item',
  billablesEmpty: 'No billable items yet. Add the items you bill for to use them in invoices.',
  socialPostPlaceholder: 'e.g. "Promote our new arrivals this weekend"\ne.g. "Announce closed Dec 24-26 for stocktake"',
  socialHashtagPlaceholder: '#shoplocal #melbourne #newarrivals',
  socialCsvPlaceholder: 'date,time,platform,caption,image_url\n2026-06-01,09:00,instagram,New stock just landed,https://…',
  rewardExample: 'e.g. $10 off your next purchase',
  perksExample: 'Perks (e.g. Members-only prices, early access)',
  categoryExample: 'Category (e.g. Wine)',
  productListExample: 'e.g. Pinot Noir 750ml ($24), Gift box ($35), Phone case ($19)…',
  reelPrompt: 'e.g. Walks into the shop, picks a product off the shelf, smiles at camera',
  studioPrompt: 'e.g. A hand placing a product on a well-lit shelf, warm in-store atmosphere, golden hour lighting…',
  studioPromoLabel: 'Flash Sale',
  studioPromoPrompt: 'Limited-time in-store flash sale, bold price tags on the shelf, energetic shopping atmosphere, bright clean retail lighting',
  studioImagePlaceholder: 'e.g. Weekend sale — new arrivals on a clean shelf display, bright in-store lighting, premium feel…',
  bookingSlugLabel: 'Booking link slug (only if you take bookings)',
  bookingSlugNote: 'Most shops can leave this blank — it only matters if you take bookings or appointments.',
  hubBookingSetText: 'Only if you take bookings — set it up',
  knownForExample: 'e.g. Your local shop for friendly advice, a great range and fair prices.',
  storeNameExample: 'e.g. My Shop Brunswick',
  roleTagsExample: 'sales, manager',
  tradingHoursShownOn: 'Shown on your online shop and booking pages',
}

const CAFE: VerticalCopy = {
  punchCardExample: '10th coffee free — punch card tracker',
  tenthVisit: 'closest to their 10th coffee',
  kioskIdeasMetric: 'Recipes suggested',
  kioskIdeasToggle: 'Recipe suggestions',
  kioskPosterLine: "Scan to ask us anything — recommendations, recipes, what's good today.",
  orderingCatalogue: 'menu',
  billablesTab: 'Services',
  billableAdd: '+ Add Service',
  billableNewTitle: 'New Service',
  billableEditTitle: 'Edit Service',
  billablesEmpty: 'No services yet. Add your billable services to use them in invoices.',
  socialPostPlaceholder: 'e.g. "Promote our happy hour this Friday at 5pm"\ne.g. "Announce closed Dec 24-26 for renovation"',
  socialHashtagPlaceholder: '#cafe #melbourne #coffee',
  socialCsvPlaceholder: 'date,time,platform,caption,image_url\n2026-06-01,09:00,instagram,Morning coffee call,https://…',
  rewardExample: 'e.g. Free coffee on your birthday',
  perksExample: 'Perks (e.g. Free coffee, priority service)',
  categoryExample: 'Category (e.g. Coffee)',
  productListExample: 'e.g. Oat flat white ($5.50), Bacon roll ($8), House blend beans ($18/250g)…',
  reelPrompt: 'e.g. Walks into a warm café, picks up a flat white, smiles at camera',
  studioPrompt: 'e.g. A barista pouring latte art in slow motion, warm café atmosphere, golden hour lighting…',
  studioPromoLabel: 'Happy Hour',
  studioPromoPrompt: 'Happy hour drinks promotion, vibrant atmosphere, premium cocktails, warm ambient bar lighting',
  studioImagePlaceholder: 'e.g. Weekend brunch special — smashed avo on sourdough, golden morning light, warm café atmosphere…',
  bookingSlugLabel: 'Booking link slug',
  bookingSlugNote: '',
  hubBookingSetText: 'No booking link yet — set it up',
  knownForExample: 'e.g. Your local café for single-origin coffee and fresh pastries every morning.',
  storeNameExample: 'e.g. Sip Café Brunswick',
  roleTagsExample: 'barista, manager',
  tradingHoursShownOn: 'Shown on your menu and booking pages',
}

const RESTAURANT: VerticalCopy = {
  ...CAFE,
  punchCardExample: '10th meal free — punch card tracker',
  tenthVisit: 'closest to their 10th visit',
  socialPostPlaceholder: 'e.g. "Promote our weekend specials this Friday"\ne.g. "Announce closed Dec 24-26 for renovation"',
  socialHashtagPlaceholder: '#restaurant #melbourne #dinner',
  socialCsvPlaceholder: 'date,time,platform,caption,image_url\n2026-06-01,17:00,instagram,Tonight\'s special,https://…',
  rewardExample: 'e.g. Free dessert on your birthday',
  perksExample: 'Perks (e.g. Free dessert, priority booking)',
  categoryExample: 'Category (e.g. Mains)',
  productListExample: 'e.g. Margherita pizza ($22), Caesar salad ($16), Tiramisu ($12)…',
  reelPrompt: 'e.g. Walks into a busy restaurant, takes a seat, smiles at camera as the food arrives',
  studioPrompt: 'e.g. A chef plating a dish in slow motion, warm restaurant atmosphere, golden hour lighting…',
  studioImagePlaceholder: 'e.g. Weekend BBQ special — sizzling prawns, golden sunset, Australian summer, premium menu feel, warm atmosphere…',
  knownForExample: 'e.g. Wood-fired pizza and a warm welcome every night.',
  storeNameExample: 'e.g. My Restaurant Brunswick',
  roleTagsExample: 'chef, waiter, manager',
}

const BY_VERTICAL: Record<CopyVertical, VerticalCopy> = { retail: RETAIL, cafe: CAFE, restaurant: RESTAURANT }

export function verticalCopy(industry?: string | null, subtype?: string | null): VerticalCopy {
  return BY_VERTICAL[copyVertical(industry, subtype)]
}
