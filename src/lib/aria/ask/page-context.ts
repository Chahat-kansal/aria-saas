/**
 * OTHER-AI-45 P3 — ASK ARIA ANYWHERE KNOWS THE RECORD (Gemini's side panel / Copilot's "this page", flipped).
 *
 * The floating Ask (AriaFloatingPanel) has sent `page_context: { route, page_name }` on every turn since it was
 * built — and the server never read it (no reader anywhere in the ask route: "exists, looks correct, does
 * nothing"). Now the ROUTE is read for one thing only: when the owner is on a record's own page, that record
 * joins the turn as an @-mention — the same `{ type, id }` envelope PARITY-10 built, re-read server-side by id
 * AND business id (mentions.ts), so a foreign or made-up id resolves to nothing. Never a screenshot, never the
 * client's copy of the record.
 *
 * GAPS-1 (L4 / #33) — every record page, not staff alone. A route (or the record a page has open in a
 * panel, `page_context.record`) maps to a type. The four types @-mentions already read join the turn as a
 * mention; the rest are read by page-block.ts. `/dashboard/customers/<id>` is the CRM `customers` table, NOT
 * the `pos_customers` a customer mention resolves, so it has its own type and can never attach the wrong person.
 */
import { MENTION_TYPES, type MentionRef, type MentionType } from '@/lib/aria/mention-types'

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
const UUID_RE = new RegExp('^' + UUID + '$', 'i')
export const PAGE_RECORD_TYPES = ['product', 'staff', 'supplier', 'customer', 'crm_customer', 'invoice', 'sale', 'wholesale_order'] as const
type PageType = (typeof PAGE_RECORD_TYPES)[number]
const LABEL: Record<PageType, string> = {
  product: 'this product', staff: 'this staff member', supplier: 'this supplier', customer: 'this customer',
  crm_customer: 'this customer', invoice: 'this invoice', sale: 'this sale', wholesale_order: 'this order',
}
const route = (path: string, type: PageType) => ({ re: new RegExp('^' + path + '/(' + UUID + ')/?$', 'i'), type })
const RECORD_ROUTES: Array<{ re: RegExp; type: PageType }> = [
  route('/dashboard/staff', 'staff'),
  route('/pos/products', 'product'),
  route('/pos/customers', 'customer'),
  route('/dashboard/customers', 'crm_customer'),
  route('/pos/sales-history', 'sale'),
  route('/dashboard/wholesale', 'wholesale_order'),
]

export interface PageRecord { type: PageType; id: string; label: string; mention: boolean }
const isMention = (t: string): t is MentionType => (MENTION_TYPES as readonly string[]).includes(t)

/** The route as a bare path, or '' when it is not one. */
export function pagePath(r: unknown): string {
  return typeof r === 'string' && r.length <= 200 && r.startsWith('/') ? r.split(/[?#]/)[0].replace(/\/$/, '') || '/' : ''
}

/** The record this page is about: the one open in a panel, else the one in the address. Pure. */
export function pageRecord(pageContext: unknown): PageRecord | null {
  const c = (pageContext ?? null) as { route?: unknown; record?: { type?: unknown; id?: unknown } | null } | null
  const t = c?.record?.type, id = c?.record?.id
  if (typeof t === 'string' && (PAGE_RECORD_TYPES as readonly string[]).includes(t) && typeof id === 'string' && UUID_RE.test(id)) {
    return { type: t as PageType, id: id.toLowerCase(), label: LABEL[t as PageType], mention: isMention(t) }
  }
  const path = pagePath(c?.route)
  for (const r of path ? RECORD_ROUTES : []) {
    const m = path.match(r.re)
    if (m) return { type: r.type, id: m[1].toLowerCase(), label: LABEL[r.type], mention: isMention(r.type) }
  }
  return null
}

/** The record a page ROUTE is about, when it is one an @-mention can carry. Pure. */
export function pageRecordMention(r: unknown): (MentionRef & { label: string }) | null {
  const rec = pageRecord({ route: r })
  return rec && isMention(rec.type) ? { type: rec.type, id: rec.id, label: rec.label } : null
}

/** Add the page's record to the turn's mentions (deduped; explicit @-mentions keep their order first). */
export function withPageRecord(mentions: MentionRef[], pageContext: unknown): MentionRef[] {
  const rec = pageRecord(pageContext)
  if (!rec || !isMention(rec.type)) return mentions
  const type = rec.type
  if (mentions.some(m => m.type === rec.type && m.id === rec.id)) return mentions
  return [...mentions, { type, id: rec.id }].slice(0, 8)
}
