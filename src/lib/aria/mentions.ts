/**
 * PARITY-10 P3 — `@` MENTIONS: products, staff, suppliers, customers.
 *
 * The composer sends `{ type, id }` pairs — never a record's content (a client's text would be an injection
 * point and a second copy of a row). The server re-reads each one BY ID AND BUSINESS ID and hands the turn a
 * small, fixed set of fields as grounded context. An id from another business, or one that does not exist,
 * resolves to nothing and is said so.
 *
 * MINIMUM PERSONAL DATA (aria-privacy): staff → name, role, employment type (never pay, bank, TFN, visa,
 * contact); customers → name, visits, spend, last visit (never phone, email, address, notes).
 */
import { allRowsFor } from '@/lib/pos/read-all'
import { supabaseAdmin } from '@/lib/supabase-admin'

// GAPS-1 — in its own file because the floating Ask (client) reads page-context.ts, which needs them.
import { MENTION_TYPES, type MentionType, type MentionRef } from '@/lib/aria/mention-types'
export { MENTION_TYPES, type MentionType, type MentionRef }
export interface MentionHit { type: MentionType; id: string; label: string; sub: string | null }

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export const MAX_MENTIONS = 8

/** Parse the request's `mentions` — anything odd is dropped, never refused (an old client sends none). */
export function parseMentions(raw: unknown): MentionRef[] {
  if (!Array.isArray(raw)) return []
  const out: MentionRef[] = []
  const seen = new Set<string>()
  for (const m of raw) {
    const t = (m as { type?: unknown })?.type, id = (m as { id?: unknown })?.id
    if (typeof t !== 'string' || !(MENTION_TYPES as readonly string[]).includes(t) || typeof id !== 'string' || !UUID_RE.test(id)) continue
    const k = t + ':' + id
    if (seen.has(k)) continue
    seen.add(k)
    out.push({ type: t as MentionType, id })
    if (out.length >= MAX_MENTIONS) break
  }
  return out
}

/** `%` and `_` are wildcards to ilike; a name containing them must match literally. Commas break .or(). */
function likeTerm(q: string): string {
  return q.replace(/[\\%_]/g, c => '\\' + c).replace(/[,()]/g, ' ').trim()
}

/** Search all four record kinds for the composer's `@` list (5 each), tenant-filtered. */
export async function searchMentions(businessId: string, q: string, only?: MentionType | null): Promise<MentionHit[]> {
  const term = likeTerm(q.slice(0, 40))
  if (term.length < 1) return []
  const pat = '%' + term + '%'
  const want = (t: MentionType) => !only || only === t
  const [prod, staff, sup, cust] = await Promise.all([
    want('product') ? supabaseAdmin.from('pos_products').select('id, name, price, category').eq('business_id', businessId).eq('is_active', true).ilike('name', pat).limit(5) : null,
    want('staff') ? supabaseAdmin.from('staff_members').select('id, first_name, last_name, preferred_name, position').eq('business_id', businessId).eq('status', 'active').or(`first_name.ilike.${pat},last_name.ilike.${pat},preferred_name.ilike.${pat}`).limit(5) : null,
    want('supplier') ? supabaseAdmin.from('pos_suppliers').select('id, name, contact_name').eq('business_id', businessId).ilike('name', pat).limit(5) : null,
    want('customer') ? supabaseAdmin.from('pos_customers').select('id, name, visit_count').eq('business_id', businessId).is('deleted_at', null).is('merged_into', null).ilike('name', pat).limit(5) : null,
  ])
  for (const [label, r] of [['pos_products', prod], ['staff_members', staff], ['pos_suppliers', sup], ['pos_customers', cust]] as const) {
    if (r?.error) throw new Error(label + ' mention search failed: ' + r.error.message)
  }
  const hits: MentionHit[] = []
  for (const p of (prod?.data ?? []) as Array<{ id: string; name: string | null; price: number | null; category: string | null }>) hits.push({ type: 'product', id: String(p.id), label: String(p.name ?? 'Product'), sub: [p.category, p.price != null ? '$' + (Number(p.price) || 0).toFixed(2) : null].filter(Boolean).join(' · ') || null })
  for (const s of (staff?.data ?? []) as Array<{ id: string; first_name: string | null; last_name: string | null; preferred_name: string | null; position: string | null }>) hits.push({ type: 'staff', id: String(s.id), label: [s.preferred_name || s.first_name, s.last_name].filter(Boolean).join(' ') || 'Staff member', sub: s.position ?? null })
  for (const s of (sup?.data ?? []) as Array<{ id: string; name: string | null; contact_name: string | null }>) hits.push({ type: 'supplier', id: String(s.id), label: String(s.name ?? 'Supplier'), sub: s.contact_name ?? null })
  for (const c of (cust?.data ?? []) as Array<{ id: string; name: string | null; visit_count: number | null }>) hits.push({ type: 'customer', id: String(c.id), label: String(c.name ?? 'Customer'), sub: c.visit_count != null ? c.visit_count + ' visits' : null })
  return hits
}

/**
 * The grounded block the turn is given: one line per mentioned record, re-read by id AND business id.
 * '' when nothing was mentioned. A record that does not resolve is named as not found — never guessed.
 */
export async function mentionContextBlock(businessId: string, refs: readonly MentionRef[]): Promise<string> {
  if (!refs.length) return ''
  const ids = (t: MentionType) => refs.filter(r => r.type === t).map(r => r.id)
  const [prod, inv, staff, sup, cust] = await Promise.all([
    ids('product').length ? allRowsFor(ids('product'), some => supabaseAdmin.from('pos_products').select('id, name, price, category').eq('business_id', businessId).in('id', some).order('id')) : null,
    ids('product').length ? allRowsFor(ids('product'), some => supabaseAdmin.from('pos_outlet_inventory').select('product_id, items_on_hand').eq('business_id', businessId).in('product_id', some).order('id')) : null,
    ids('staff').length ? supabaseAdmin.from('staff_members').select('id, first_name, last_name, preferred_name, position, employment_type, status').eq('business_id', businessId).in('id', ids('staff')) : null,
    ids('supplier').length ? supabaseAdmin.from('pos_suppliers').select('id, name, contact_name, delivery_days').eq('business_id', businessId).in('id', ids('supplier')) : null,
    ids('customer').length ? allRowsFor(ids('customer'), some => supabaseAdmin.from('pos_customers').select('id, name, visit_count, total_spent, last_visit').eq('business_id', businessId).in('id', some).order('id')) : null,
  ])
  for (const [label, r] of [['pos_products', prod], ['pos_outlet_inventory', inv], ['staff_members', staff], ['pos_suppliers', sup], ['pos_customers', cust]] as const) {
    if (r?.error) throw new Error(label + ' mention read failed: ' + r.error.message)
  }
  const onHand = new Map<string, number>()
  for (const r of (inv?.data ?? []) as Array<{ product_id: string; items_on_hand: number | null }>) onHand.set(String(r.product_id), (onHand.get(String(r.product_id)) ?? 0) + (Number(r.items_on_hand) || 0))
  const lines: string[] = []
  const found = new Set<string>()
  for (const p of (prod?.data ?? []) as Array<{ id: string; name: string | null; price: number | null; category: string | null }>) {
    found.add('product:' + p.id)
    lines.push(`- product "${p.name}" (id ${p.id}): price $${(Number(p.price) || 0).toFixed(2)}${p.category ? ', category ' + p.category : ''}, on hand ${onHand.has(String(p.id)) ? onHand.get(String(p.id)) : 'not tracked'}`)
  }
  for (const s of (staff?.data ?? []) as Array<{ id: string; first_name: string | null; last_name: string | null; preferred_name: string | null; position: string | null; employment_type: string | null; status: string | null }>) {
    found.add('staff:' + s.id)
    lines.push(`- staff member ${[s.preferred_name || s.first_name, s.last_name].filter(Boolean).join(' ')} (id ${s.id}): ${s.position ?? 'no role set'}, ${s.employment_type ?? 'employment type not set'}, ${s.status ?? 'status unknown'}`)
  }
  for (const s of (sup?.data ?? []) as Array<{ id: string; name: string | null; contact_name: string | null; delivery_days: number[] | null }>) {
    found.add('supplier:' + s.id)
    lines.push(`- supplier "${s.name}" (id ${s.id})${s.contact_name ? ', contact ' + s.contact_name : ''}, delivery days ${Array.isArray(s.delivery_days) && s.delivery_days.length ? s.delivery_days.map(d => ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][d] ?? d).join('/') : 'not set'}`)
  }
  for (const c of (cust?.data ?? []) as Array<{ id: string; name: string | null; visit_count: number | null; total_spent: number | null; last_visit: string | null }>) {
    found.add('customer:' + c.id)
    lines.push(`- customer ${c.name ?? 'unnamed'} (id ${c.id}): ${c.visit_count ?? 0} visits, $${(Number(c.total_spent) || 0).toFixed(2)} spent, last visit ${c.last_visit ? c.last_visit.slice(0, 10) : 'unknown'}`)
  }
  const missing = refs.filter(r => !found.has(r.type + ':' + r.id))
  if (missing.length) lines.push(`- ${missing.length} mentioned record(s) could not be found in this business — say so if asked about them, never guess`)
  return '\n\n[Records the owner @-mentioned in this question — read from this business just now; use these, by id, for anything about them]\n' + lines.join('\n')
}
