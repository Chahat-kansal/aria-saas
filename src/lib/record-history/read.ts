/**
 * MS-NOTICE (M53) — the one reader behind the history strip. It reads what other parts of Aria already wrote down about one record and puts it
 * in order of time. It writes nothing. Called only when somebody opens the strip, and only for a record that belongs to this business.
 *
 * Each list is read newest first, up to CAP. One that is longer says how far back it goes (`short`), and then the strip no longer claims
 * "nothing recorded before". A list that could not be read is named, never shown as empty.
 */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { venueDay, venueYmd } from '@/lib/ui/venue-time'
import { toE164AU } from '@/lib/phone'
import { allRowsFor } from '@/lib/pos/read-all'
import { mayOpen, forViewer, type Viewer } from './access'
import * as w from './words'
import type { Line, RecordType } from './words'

type Row = Record<string, unknown>
type Query = PromiseLike<{ data: unknown; error: { message: string } | null }>
export const CAP = 120
/** One popular item is in many sales; they are shown a day at a time. */
const SALES_CAP = 900
const MOST = 300
export interface Short { what: string; back_to: string }
export interface History { lines: Line[]; /** The day of the first thing on record, or null when there is none. */ since: string | null; /** Lists that go further back than is shown here. */ short: Short[]; unread: string[] }

const TABLE: Record<RecordType, [table: string, cols: string]> = {
  product: ['pos_products', 'id, name, created_at'], customer: ['pos_customers', 'id, name, phone, email, created_at'], crm_customer: ['customers', 'id, name, phone, email, created_at'],
  supplier: ['pos_suppliers', 'id, name, created_at'], sale: ['pos_sales', 'id, sale_number, status, total_amount, served_by, created_at, is_training, original_sale_id, void_reason, last_edited_at, last_edited_by'],
  purchase_order: ['pos_purchase_orders', 'id, order_number, source, created_by, received_by, received_at, receive_notes, total, created_at'],
  online_order: ['pos_online_orders', 'id, customer_name, total, created_at, paid_at, accepted_at, rejected_at, rejection_reason, ready_at, picked_up_at, sale_id'],
}

/** null = no such record in this business. */
export async function readHistory(p: { businessId: string; type: RecordType; id: string; viewer: Viewer; userId: string; now?: number }): Promise<History | 'not_allowed' | null> {
  const { businessId: bid, id, type } = p, db = supabaseAdmin
  if (!mayOpen(p.viewer, type)) return 'not_allowed'
  let real: RecordType = type
  const one = async (t: RecordType) => { const { data, error } = await db.from(TABLE[t][0]).select(TABLE[t][1]).eq('id', id).eq('business_id', bid).maybeSingle(); if (error) throw new Error(error.message); return data as unknown as Row | null }
  let rec = await one(type)
  // The marketing list shows till customers beside its own (ask/page-block.ts), so an id can be in either table.
  if (!rec && type === 'crm_customer') { rec = await one('customer'); real = 'customer' }
  if (!rec) return null

  const [biz, people, staff] = await Promise.all([
    db.from('businesses').select('user_id, timezone').eq('id', bid).maybeSingle(),
    db.from('pos_users').select('id, name, user_id, auth_user_id').eq('business_id', bid).limit(500),
    db.from('staff_members').select('id, first_name, last_name').eq('business_id', bid).limit(1000),
  ])
  const tz = (biz.data as Row | null)?.timezone as string | null, names = new Map<string, string>()
  for (const s of (staff.data ?? []) as Row[]) names.set(String(s.id), [s.first_name, s.last_name].filter(Boolean).join(' '))
  for (const u of (people.data ?? []) as Row[]) for (const k of [u.id, u.user_id, u.auth_user_id]) if (k && u.name) names.set(String(k), String(u.name))
  const boss = (biz.data as Row | null)?.user_id as string | undefined
  if (boss) names.set(boss, boss === p.userId && p.viewer.owner ? 'You' : 'The owner')
  const who = w.whoFrom(names), ymd = (d: string) => venueDay(d.length === 10 ? d + 'T12:00:00+10:00' : d, tz, { day: 'numeric', month: 'short', year: 'numeric' })

  const unread: string[] = [], short: Short[] = []
  const list = async (what: string, q: Query, at = 'created_at', cap = CAP): Promise<Row[]> => {
    const { data, error } = await q
    if (error) { console.error(`[record-history] ${type}: ${what} not read:`, error.message); unread.push(what); return [] }
    const rows = (data ?? []) as Row[]
    if (rows.length > cap && !short.some(x => x.what === what)) short.push({ what, back_to: String(rows[cap - 1][at]) })
    return rows.slice(0, cap)
  }
  const newest = (t: string, cols: string, at = 'created_at', cap = CAP) => db.from(t).select(cols).eq('business_id', bid).order(at, { ascending: false }).limit(cap + 1)
  const changes = async () => (await list('saved changes', newest('aria_action_log', 'id, action_type, entity_ids, before_state, after_state, triggered_by, user_id, executed_at, rolled_back_at', 'executed_at').contains('entity_ids', [id]), 'executed_at'))
    .filter(r => Array.isArray(r.entity_ids) && r.entity_ids.includes(id)).flatMap(r => w.changeLines(r, id, who, p.now))
  const DECIDED = 'id, business_id, agent_type, decision_data, reasoning, status, created_at, reviewed_by, outcome', ASKED = 'id, title, kind, action_type, domain, action_data, reasoning, status, created_at, resolved_by, outcome_note, outcome_revenue_cents, action_id'
  const suggestions = async (key: string, byColumn?: string) => {
    const lots = await Promise.all([
      list('suggestions', newest('agent_decisions', DECIDED).contains('decision_data', { [key]: id })),
      ...(key === 'product_id' ? [list('suggestions', newest('agent_decisions', DECIDED).contains('decision_data', { lines: [{ product_id: id }] }))] : []),
      list('suggestions', newest('aria_autopilot_actions', ASKED).contains('action_data', { [key]: id })),
      ...(byColumn ? [list('suggestions', newest('aria_autopilot_actions', ASKED).eq(byColumn, id))] : []),
    ])
    const rows = [...new Map(lots.flat().map(r => [String(r.id), r])).values()], ids = rows.map(r => r.action_id).filter(Boolean).map(String)
    const found = ids.length ? await list('how suggestions turned out', db.from('aria_outcomes').select('action_id, outcome_verdict, notes, outcome_7d_cents, outcome_30d_cents').eq('business_id', bid).in('action_id', ids.slice(0, 100)).limit(CAP + 1)) : []
    return rows.map(r => w.suggestionLine(r, who, found.find(f => f.action_id === r.action_id)))
  }
  const salesBy = async (col: string, v: string) => (await list('sales', newest('pos_sales', 'id, sale_number, status, total_amount, served_by, created_at, is_training, original_sale_id').eq(col, v))).flatMap(r => w.saleLine(r) ?? [])
  const till = async (q: Query) => (await list('what happened at the till', q)).map(r => w.tillLine(r, who))
  const TILL = 'id, action, amount, created_at, performed_by, pos_user_id, manager_approved_by, metadata'
  const made = (what: string): Line[] => (rec!.created_at ? [{ id: 'made', at: String(rec!.created_at), kind: 'change', what }] : [])

  const read: Record<RecordType, () => Promise<Line[]>> = {
    product: async () => {
      const [a, adj, moves, waste, sold, plan, cost, po, ideas, log] = await Promise.all([
        changes(),
        list('stock changes', newest('pos_stock_adjustments', 'id, adjustment_qty, reason, adjusted_by, staff_id, created_at').eq('product_id', id).not('reason', 'like', 'recipe_depletion%')),
        list('stock changes', newest('stock_movements', 'id, movement_type, quantity_added, scanned_at, created_at', 'scanned_at').eq('item_id', id).not('movement_type', 'in', `(${w.SALE_MOVES.join(',')})`), 'scanned_at'),
        list('waste', newest('pos_waste_log', 'id, quantity, reason, recorded_by, staff_id, recorded_at', 'recorded_at').eq('product_id', id), 'recorded_at'),
        list('sales', newest('pos_sale_items', 'id, sale_id, quantity, line_total, created_at', 'created_at', SALES_CAP).eq('product_id', id), 'created_at', SALES_CAP),
        list('planned prices', newest('pos_scheduled_price_changes', 'id, original_price, new_price, effective_date, applied, applied_at, created_at').eq('product_id', id)),
        list('planned costs', newest('pos_scheduled_cost_changes', 'id, new_cost, effective_date, applied, created_at').eq('product_id', id)),
        list('orders', newest('pos_purchase_order_lines', 'id, order_id, quantity, quantity_cases, quantity_items, confirmed_price, unit_cost, suggested_price, created_at').eq('product_id', id)),
        suggestions('product_id'),
        till(newest('pos_audit_log', TILL).eq('item_id', id)),
      ])
      const [sales, orders] = await Promise.all([
        allRowsFor([...new Set(sold.map(i => String(i.sale_id)))], some => db.from('pos_sales').select('id, status, is_training, created_at').eq('business_id', bid).in('id', some).order('id')),
        allRowsFor([...new Set(po.map(l => String(l.order_id)))], some => db.from('pos_purchase_orders').select(TABLE.purchase_order[1]).eq('business_id', bid).in('id', some).order('id')),
      ])
      if (sales.error) unread.push('sales'); if (orders.error) unread.push('orders')
      const bySale = new Map(((sales.data ?? []) as unknown as Row[]).map(s => [String(s.id), s])), byOrder = new Map(((orders.data ?? []) as unknown as Row[]).map(o => [String(o.id), o]))
      const wasted = waste.map(r => w.wasteLine(r, who)), stock = w.oncePerMove(w.oncePerMove(wasted, adj.map(r => w.adjustLine(r, who))), moves.map(r => w.moveLine(r)))
      return [...made('Added'), ...a, ...stock, ...w.soldByDay(sold, bySale, d => venueYmd(d, tz)), ...plan.map(r => w.plannedPrice(r, ymd)), ...cost.map(r => w.plannedCost(r, ymd)),
        ...po.flatMap(l => { const o = byOrder.get(String(l.order_id)); return o ? w.purchaseLines(o, who, l) : [] }), ...ideas, ...log]
    },
    customer: async () => {
      const phone = toE164AU(rec!.phone as string | null), email = String(rec!.email ?? '').trim()
      const [a, sales, points, paid, sends, texts, mail, asked, ideas] = await Promise.all([
        changes(), salesBy('customer_id', id),
        list('points', newest('pos_loyalty_transactions', 'id, points_delta, stamps_delta, reward_redeemed, created_at').eq('customer_id', id)),
        list('prepaid balance', newest('loyalty_preload_ledger', 'id, entry_type, amount, balance_after, created_at').eq('customer_id', id)),
        list('campaigns', newest('campaign_recipients', 'id, campaign_id, channel, status, sent_at, created_at, opened_at, clicked_at, visited_after').eq('customer_id', id)),
        phone ? list('texts', newest('sms_send_log', 'id, category, status, error, suppressed, created_at').eq('to_number', phone)) : [],
        email ? list('emails', newest('email_send_log', 'id, category, status, error, suppressed, created_at').eq('to_email', email)) : [],
        list('review requests', newest('review_request_log', 'id, channel, status, sent_at', 'sent_at').eq('customer_id', id), 'sent_at'),
        suggestions('customer_id', 'customer_id'),
      ])
      const named = await allRowsFor([...new Set(sends.map(r => String(r.campaign_id)))], some => db.from('campaigns').select('id, name').eq('business_id', bid).in('id', some).order('id'))
      const campaigns = sends.map(r => w.campaignLine(r, ((named.data ?? []) as unknown as Row[]).find(c => c.id === r.campaign_id)?.name as string | undefined))
      const log = w.notCampaign([...texts.map(r => w.messageLine(r, 'Text')), ...mail.map(r => w.messageLine(r, 'Email'))], campaigns)
      return [...made('Added as a customer'), ...a, ...sales, ...points.flatMap(r => w.pointsLine(r) ?? []), ...paid.map(w.prepaidLine), ...campaigns, ...log,
        ...asked.map((r): Line => ({ id: String(r.id), at: String(r.sent_at), kind: 'message', what: 'Asked for a review' })), ...ideas]
    },
    // The marketing list's own customers have no sales or messages tied to their id: only what is recorded against it is shown.
    crm_customer: async () => [...made('Added as a customer'), ...(await changes()), ...(await suggestions('customer_id', 'customer_id'))],
    supplier: async () => {
      const name = String(rec!.name ?? '').trim()
      const [a, orders, bills, dearer, ideas] = await Promise.all([
        changes(), list('orders', newest('pos_purchase_orders', TABLE.purchase_order[1]).eq('supplier_id', id)),
        name ? list('bills', newest('supplier_invoices', 'id, invoice_number, total, amount, status, created_at').eq('supplier_name', name)) : [],
        list('price differences', newest('supplier_price_variances', 'id, product_name, charged_price, expected_price, detected_at, created_at').eq('supplier_id', id)),
        suggestions('supplier_id'),
      ])
      return [...made('Added as a supplier'), ...a, ...orders.flatMap(o => w.purchaseLines(o, who)), ...bills.map(w.billLine), ...dearer.map(w.dearerLine), ...ideas]
    },
    sale: async () => {
      const [a, back, log, order, ideas] = await Promise.all([changes(), salesBy('original_sale_id', id), till(newest('pos_audit_log', TILL).eq('sale_id', id)), list('online order', newest('pos_online_orders', TABLE.online_order[1]).eq('sale_id', id)), suggestions('sale_id')])
      const sold = w.saleLine({ ...rec!, status: 'completed' }, 'Sold')
      return [...(sold ? [sold] : []), ...(rec!.last_edited_at ? [{ id: 'edited', at: String(rec!.last_edited_at), kind: 'change' as const, what: 'Sale changed', who: who(rec!.last_edited_by) }] : []), ...a, ...back, ...log, ...order.flatMap(w.onlineLines), ...ideas]
    },
    purchase_order: async () => {
      const [a, ideas, done] = await Promise.all([changes(), suggestions('order_id'), list('suggestions', newest('agent_decisions', DECIDED).contains('outcome', { po_id: id }))])
      return [...w.purchaseLines(rec!, who), ...a, ...ideas, ...done.map(r => w.suggestionLine(r, who))]
    },
    online_order: async () => {
      const [a, log, notes] = await Promise.all([changes(), till(newest('pos_audit_log', TILL).contains('metadata', { order_id: id })), list('notes', newest('activity_log', 'id, action_type, description, created_at').contains('metadata', { order_id: id }))])
      return [...w.onlineLines(rec!), ...a, ...log, ...notes.filter(r => r.description).map((r): Line => ({ id: String(r.id), at: String(r.created_at), kind: 'change', what: String(r.description).slice(0, 200), needs: ['contact'] }))]
    },
  }
  return settle(forViewer(await read[real](), p.viewer), short, [...new Set(unread)])
}

/** Newest first. Pure. */
export function settle(lines: Line[], short: Short[], unread: string[]): History {
  const t = (iso: string) => Date.parse(iso) || 0, all = lines.filter(l => t(l.at) > 0).sort((a, b) => t(b.at) - t(a.at)), kept = all.slice(0, MOST)
  const cut = kept.length < all.length ? [{ what: 'everything', back_to: kept[kept.length - 1].at }] : short
  return { lines: kept, since: kept.length ? kept[kept.length - 1].at : null, short: cut, unread }
}
