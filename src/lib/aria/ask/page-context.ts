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
 * Only routes whose id is the SAME table the mention reader uses are mapped:
 *   /dashboard/staff/<uuid>  → staff (staff_members.id — the page reads /api/staff/members/<id>)
 * NOT mapped, on purpose: /dashboard/customers/<id> reads the `customers` table, while a customer mention
 * resolves `pos_customers` — mapping it would attach the wrong (or no) person.
 */
import type { MentionRef } from '@/lib/aria/mentions'

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
const RECORD_ROUTES: Array<{ re: RegExp; type: MentionRef['type']; label: string }> = [
  { re: new RegExp('^/dashboard/staff/(' + UUID + ')/?$', 'i'), type: 'staff', label: 'this staff member' },
]

/** The record a page route is about, or null. Pure. */
export function pageRecordMention(route: unknown): (MentionRef & { label: string }) | null {
  if (typeof route !== 'string' || route.length > 200) return null
  const path = route.split(/[?#]/)[0]
  for (const r of RECORD_ROUTES) {
    const m = path.match(r.re)
    if (m) return { type: r.type, id: m[1].toLowerCase(), label: r.label }
  }
  return null
}

/** Add the page's record to the turn's mentions (deduped; explicit @-mentions keep their order first). */
export function withPageRecord(mentions: MentionRef[], pageContext: unknown): MentionRef[] {
  const rec = pageRecordMention((pageContext as { route?: unknown } | null | undefined)?.route)
  if (!rec) return mentions
  if (mentions.some(m => m.type === rec.type && m.id === rec.id)) return mentions
  return [...mentions, { type: rec.type, id: rec.id }].slice(0, 8)
}
