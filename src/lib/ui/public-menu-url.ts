/**
 * FIX-ROUND-3B Phase 4 — the customer-facing order/menu link for a business.
 *
 * Canonical public route is `/menu/<slug>` (src/app/menu/[slug]/page.tsx resolves it through
 * resolveBusinessId, which also accepts a raw business UUID). The owner's Online ordering page
 * built `/menu/<business uuid>` and only showed it on the Settings tab, so the queue's "Share your
 * menu link" pointed at nothing (phone audit row 51). Prefer the slug — it is what every other
 * link in the app uses (CX hub, order tracking SMS, /pos/menu, get-business-context) — and fall
 * back to the id only when the business has no slug, since that URL still resolves.
 */
export function publicMenuUrl(origin: string, slug: string | null | undefined, businessId: string | null | undefined): string | null {
  const key = (typeof slug === 'string' && slug.trim()) || (typeof businessId === 'string' && businessId.trim()) || ''
  if (!key) return null
  const base = (origin || '').replace(/\/+$/, '')
  return `${base}/menu/${encodeURIComponent(key)}`
}
