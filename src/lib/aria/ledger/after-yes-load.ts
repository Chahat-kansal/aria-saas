/** V20 — reads the yeses of the last 90 days and the till's own figures around them. Server only, reads only. A failed read throws: half a ledger shown as the whole is a wrong ledger. */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { allRowsFor } from '@/lib/pos/read-all'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { addDaysYmd, businessToday, toAESTEnd, toAESTStart, toAESTWallClock } from '@/lib/date-au'
import { getRevenueByDay } from '@/lib/aria/revenue-snapshot'
import { DAYS, linesFor, type Figures, type Line, type Yes } from './after-yes'

const BACK = 90
/** The newest ones only: each older item adds to one read of a small database. */
export const MOST = 40
const MOST_ITEMS = 20
type Row = Record<string, unknown>
const obj = (v: unknown): Row => (v && typeof v === 'object' && !Array.isArray(v) ? v as Row : {})
const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null)
const cents = (v: unknown) => (v !== null && v !== undefined && Number.isFinite(Number(v)) ? Number(v) : null)
/** Answers to alerts and to requests to look something up. Nothing was changed by them. */
const NOT_A_CHANGE = /^(security_|connector_read|till_|card_|roster_check|data_check|plan_step$)/
const ASK_WORDS: Record<string, string> = { mark_products: 'Changed items', adjust_stock: 'Changed stock', apply_category_discount: 'Put a category on discount', set_low_stock_threshold: 'Changed when stock counts as low', create_promotion: 'Made an offer', update_promotion: 'Changed an offer', create_invoice: 'Drafted an invoice', approve_po_draft: 'Approved a draft order', send_message: 'Sent a message', bulk_price_update: 'Changed prices', create_agent: 'Made a helper' }

/** Pure: three records → one list. */
export function yesesFrom(p: { decisions: Row[]; agents: Row[]; asks: Row[] }, dayOf: (iso: string) => string): Yes[] {
  const out: Yes[] = []
  const item = (d: Row) => { const id = str(d.product_id); return id ? { id, name: str(d.product_name) ?? str(d.name) } : null }
  for (const r of p.decisions) {
    const kind = [r.kind, r.action_type, r.category].map(x => str(x) ?? '').join(' ').trim(), at = str(r.approved_at) ?? str(r.executed_at) ?? str(r.resolved_at) ?? String(r.created_at), d = obj(r.action_data), v = obj(d.v20)
    if (NOT_A_CHANGE.test(str(r.kind) ?? str(r.action_type) ?? '')) continue
    const roster = r.kind === 'roster_edit_after_price'
    out.push({ id: String(r.id), from: 'decision', title: str(r.title) ?? 'A decision', on: dayOf(at), done: r.status === 'executed', kind, product: roster ? null : item(d),
      cost: roster ? { before: cents(obj(v.before).cost_cents), after: cents(obj(v.after).cost_cents), week: str(d.week_start) } : null })
  }
  for (const r of p.agents) {
    const d = obj(r.decision_data), type = String(r.agent_type), n = Array.isArray(d.lines) ? d.lines.length : 0, name = str(d.product_name), to = cents(d.suggested_price)
    out.push({ id: String(r.id), from: 'agent', on: dayOf(str(r.executed_at) ?? str(r.reviewed_at) ?? String(r.created_at)), done: !!r.executed_at, kind: type === 'pricing' ? 'price' : type, product: type === 'pricing' ? item(d) : null, cost: null,
      title: type === 'pricing' ? `Price of ${name ?? 'an item'}${to !== null ? ' to $' + to.toFixed(2) : ''}` : type === 'reorder' ? `Order${str(d.supplier_name) ? ' from ' + str(d.supplier_name) : ''}${n ? `, ${n} ${n === 1 ? 'item' : 'items'}` : ''}` : type === 'schedule' ? 'Roster published' : type })
  }
  for (const r of p.asks) {
    const a = obj(r.after_state), ids = Array.isArray(r.entity_ids) ? r.entity_ids as string[] : []
    if (a.error || a.outcome === 'refused' || a.outcome === 'failed' || r.rolled_back_at) continue
    const before = obj(r.before_state).products, one = ids.length === 1 && r.entity_type === 'pos_products' ? { id: ids[0], name: Array.isArray(before) ? str(obj(before[0]).name) : null } : null
    out.push({ id: String(r.id), from: 'ask', title: (ASK_WORDS[String(r.action_type)] ?? String(r.action_type).replace(/_/g, ' ')) + (one?.name ? ': ' + one.name : ''), on: dayOf(String(r.executed_at)), done: true, kind: String(r.action_type), product: /stock|threshold/.test(String(r.action_type)) ? null : one, cost: null })
  }
  return out.sort((a, b) => b.on.localeCompare(a.on))
}

export async function readAfterYes(businessId: string, now = new Date()): Promise<{ lines: Line[]; more: number; today: string }> {
  const tz = await resolveBusinessTimezone(businessId), today = businessToday(tz, now), since = toAESTStart(addDaysYmd(today, -BACK), tz), dayOf = (iso: string) => toAESTWallClock(iso, tz).toISOString().slice(0, 10)
  const [d, a, k] = await Promise.all([
    supabaseAdmin.from('aria_autopilot_actions').select('id, title, kind, action_type, category, status, action_data, created_at, approved_at, executed_at, resolved_at').eq('business_id', businessId).in('status', ['approved', 'executed']).gte('created_at', since).order('created_at', { ascending: false }).limit(100),
    supabaseAdmin.from('agent_decisions').select('id, agent_type, decision_data, created_at, reviewed_at, executed_at').eq('business_id', businessId).eq('status', 'approved').gte('created_at', since).order('created_at', { ascending: false }).limit(100),
    supabaseAdmin.from('aria_action_log').select('id, action_type, entity_type, entity_ids, before_state, after_state, executed_at, rolled_back_at').eq('business_id', businessId).eq('triggered_by', 'ask_aria').gte('executed_at', since).order('executed_at', { ascending: false }).limit(100),
  ])
  for (const r of [d, a, k]) if (r.error) throw new Error(r.error.message)
  const all = yesesFrom({ decisions: d.data ?? [], agents: a.data ?? [], asks: k.data ?? [] }, dayOf), yeses = all.slice(0, MOST)
  const f: Figures = { today, days: new Map(), sold: new Map() }
  const counted = yeses.filter(y => !y.cost)
  if (counted.length) {
    const from = addDaysYmd(counted[counted.length - 1].on, -DAYS), to = addDaysYmd(today, -1), ids = [...new Set(counted.flatMap(y => (y.product ? [y.product.id] : [])))].slice(0, MOST_ITEMS)
    const [days, lines] = await Promise.all([
      getRevenueByDay(businessId, from, to, tz),
      ids.length ? allRowsFor<{ product_id: string; quantity: number | null; returned_quantity: number | null; pos_sales: { created_at: string } | null }>(ids, some => supabaseAdmin.from('pos_sale_items')
        .select('id, product_id, quantity, returned_quantity, pos_sales!inner(created_at, status, business_id)').in('product_id', some).eq('pos_sales.business_id', businessId).eq('pos_sales.status', 'completed')
        .gte('pos_sales.created_at', toAESTStart(from, tz)).lte('pos_sales.created_at', toAESTEnd(to, tz)).order('id') as never) : Promise.resolve({ data: [], error: null }),
    ])
    if (lines.error) throw new Error(lines.error.message)
    for (const x of days) f.days.set(x.date, { revenue: x.revenue, sales: x.transaction_count })
    for (const id of ids) f.sold.set(id, new Map())
    for (const l of lines.data ?? []) {
      const m = f.sold.get(l.product_id); if (!m || !l.pos_sales) continue
      const day = dayOf(l.pos_sales.created_at); m.set(day, (m.get(day) ?? 0) + Math.max(0, (Number(l.quantity) || 0) - (Number(l.returned_quantity) || 0)))
    }
  }
  // An item past the twentieth was not counted, so its line is left out and said to be, never shown as 0.
  return { lines: linesFor(yeses.filter(y => !y.product || f.sold.has(y.product.id)), f), more: all.length - yeses.length + yeses.filter(y => y.product && !f.sold.has(y.product.id)).length, today }
}
