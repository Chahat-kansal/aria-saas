/**
 * OTHER-AI-45 P1 — two job skills that take a rival's mechanic and run it on the venue's own ledger.
 *
 *   /saved     (Thanx pay-on-outcome, Toast's "41% less overtime") → MONEY FOUND. What changed after the
 *              things the owner approved, read from rows the ledger already keeps:
 *                · aria_outcomes — the 7-day-takings snapshot at approval vs 30 days later (outcome-learning.ts)
 *                · aria_autopilot_actions 'roster_edit_after_price' — the roster's priced cost before and after
 *                  the owner edited it once the cost card was shown (roster-price-ledger.ts)
 *              Every figure is labelled for what it is. A before/after on takings is OBSERVED, not a controlled
 *              test, so it is never credited to Aria as "saved": that headline is UNKNOWN until a holdout exists
 *              (GROUNDING-TEETH). Takings deltas are never summed (their 7-day windows overlap); roster deltas are
 *              (each is a different week's planned wages).
 *
 *   /regulars  (SevenRooms' pre-shift brief, booked tables only) → a WALK-IN regulars brief from the POS: who
 *              usually comes in on this weekday, their usual order, days since they were last in. Works for a
 *              café with no bookings. Minimum personal data: the customer's name only (aria-privacy) — never a
 *              phone, email or note.
 *
 * Code, not prompts: $0 per run. Reads only, writes nothing.
 */
import { allRows, allRowsFor } from '@/lib/pos/read-all'
import { isSoldOut, isStockTracked } from '@/lib/products/availability'
import { stockAnswer } from '@/lib/public/answers'
import { stockProof } from '@/lib/public/answers-store'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { todayAEST, addDaysYmd } from '@/lib/date-au'
import { aud } from '@/lib/aria/ask/context-facts'
import type { SkillFigure, SkillRunContext, SkillRunOutput } from './types'

function fig(key: string, label: string, value: number | null, unit: SkillFigure['unit'] = 'AUD'): SkillFigure {
  return { key, label, value: value == null || !Number.isFinite(value) ? null : Math.round(value * 100) / 100, unit }
}

/** The venue's calendar date (YYYY-MM-DD) of an instant. */
export function venueYmd(iso: string, tz: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso))
}
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const
export const weekdayOf = (ymd: string) => new Date(ymd + 'T12:00:00Z').getUTCDay()
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / 86_400_000)

/* ── /saved — Money Found ─────────────────────────────────────────────────────────────────────── */

export interface OutcomeRow {
  category: string | null
  recommendation_detail: string | null
  baseline_metric_cents: number | null
  outcome_30d_cents: number | null
  outcome_verdict: string | null
  outcome_checked_at: string | null
}
export interface RosterEditRow { created_at: string; before_cents: number | null; after_cents: number | null; week_start: string | null }

/** customers / staff outcomes measure a HEAD COUNT, not dollars (outcome-learning.ts snapshotBaseline). */
const COUNT_METRIC = new Set(['customers', 'staff'])

export interface MoneyFound {
  since: string
  checked: Array<{ title: string; verdict: string; before: number; after: number; change: number }>
  verdicts: Record<string, number>
  awaiting: number
  roster: { edits: number; known: number; change: number | null; unknown: number }
  /** Always null: no holdout exists, so nothing can be credited to Aria as "saved". */
  saved_attributable: null
}

/**
 * Pure. `since` = the first day of the window (venue date). An outcome counts when its 30-day check landed
 * in the window; a roster edit when it was recorded in the window.
 */
export function summariseMoneyFound(outcomes: OutcomeRow[], awaiting: number, edits: RosterEditRow[], since: string, tz: string): MoneyFound {
  const checked: MoneyFound['checked'] = []
  const verdicts: Record<string, number> = {}
  for (const o of outcomes) {
    if (!o.outcome_checked_at || venueYmd(o.outcome_checked_at, tz) < since) continue
    if (COUNT_METRIC.has(String(o.category ?? ''))) continue
    if (o.baseline_metric_cents == null || o.outcome_30d_cents == null) continue
    const v = o.outcome_verdict ?? 'unknown'
    verdicts[v] = (verdicts[v] ?? 0) + 1
    const before = o.baseline_metric_cents / 100, after = o.outcome_30d_cents / 100
    checked.push({ title: (o.recommendation_detail ?? 'An action you approved').split(':')[0].slice(0, 80), verdict: v, before, after, change: after - before })
  }
  let known = 0, unknown = 0, changeCents = 0
  const inWindow = edits.filter(e => venueYmd(e.created_at, tz) >= since)
  for (const e of inWindow) {
    if (e.before_cents == null || e.after_cents == null) { unknown++; continue }
    known++
    changeCents += e.after_cents - e.before_cents
  }
  return {
    since, checked, verdicts, awaiting,
    roster: { edits: inWindow.length, known, change: known ? changeCents / 100 : null, unknown },
    saved_attributable: null,
  }
}

export function renderMoneyFound(m: MoneyFound): string {
  const signed = (n: number) => (n >= 0 ? '+' : '−') + aud(Math.abs(n))
  const lines = [`**Money found — since ${m.since}**`, '']
  lines.push('**Saved by Aria: unknown.** I can show what changed after things you approved, but I have no comparison group (days or customers I deliberately left alone), so I can\'t honestly credit any of it to Aria.')
  lines.push('')
  lines.push('**Roster edits after the cost card** (planned wages, from the award engine):')
  if (m.roster.edits === 0) lines.push('- None recorded in this period.')
  else {
    lines.push(m.roster.change == null ? '- ' + m.roster.edits + ' edit(s), cost not known (a pay rate is missing).'
      : `- ${m.roster.known} edit(s): planned wages ${signed(m.roster.change)}` + (m.roster.change < 0 ? ' — that is wages you chose not to roster.' : '.'))
    if (m.roster.unknown && m.roster.change != null) lines.push(`- ${m.roster.unknown} more edit(s) can't be priced (a pay rate is missing).`)
  }
  lines.push('')
  lines.push('**Actions you approved, checked 30 days later** (7-day takings at approval → 30 days on; observed, not a controlled test):')
  if (!m.checked.length) lines.push('- None reached their 30-day check in this period.')
  for (const c of m.checked.slice(0, 8)) lines.push(`- ${c.title}: ${aud(c.before)} → ${aud(c.after)} (${signed(c.change)}) — ${c.verdict}`)
  if (m.checked.length) lines.push('These overlap and the week also moves with weather, holidays and season, so they are not added together.')
  if (m.awaiting) lines.push(`${m.awaiting} more approved action(s) are still waiting for their 30-day check.`)
  return lines.join('\n')
}

/** "this month" (default) · "this week" · "all time / ever / so far". */
export function moneyFoundSince(message: string, today: string): string {
  if (/\b(all[- ]time|ever|so far|since (i|we) started)\b/i.test(message)) return '2000-01-01'
  if (/\bthis week\b/i.test(message)) { const d = weekdayOf(today); return addDaysYmd(today, -((d + 6) % 7)) }
  if (/\blast 30 days\b/i.test(message)) return addDaysYmd(today, -29)
  return today.slice(0, 8) + '01'
}

export async function runMoneyFound(ctx: SkillRunContext): Promise<SkillRunOutput> {
  const today = todayAEST(ctx.tz)
  const since = moneyFoundSince(ctx.message, today)
  const [o, w, r] = await Promise.all([
    supabaseAdmin.from('aria_outcomes')
      .select('category, recommendation_detail, baseline_metric_cents, outcome_30d_cents, outcome_verdict, outcome_checked_at')
      .eq('business_id', ctx.businessId).eq('acted_on', true).not('outcome_verdict', 'is', null).limit(500),
    supabaseAdmin.from('aria_outcomes').select('id', { count: 'exact', head: true })
      .eq('business_id', ctx.businessId).eq('acted_on', true).is('outcome_verdict', null),
    supabaseAdmin.from('aria_autopilot_actions').select('created_at, action_data')
      .eq('business_id', ctx.businessId).eq('action_type', 'roster_edit_after_price').limit(500),
  ])
  if (o.error) throw new Error('aria_outcomes read failed: ' + o.error.message)
  if (w.error) throw new Error('aria_outcomes count failed: ' + w.error.message)
  if (r.error) throw new Error('aria_autopilot_actions read failed: ' + r.error.message)
  const edits: RosterEditRow[] = ((r.data ?? []) as Array<{ created_at: string; action_data: { v20?: { before?: { cost_cents?: number | null }; after?: { cost_cents?: number | null } }; week_start?: string } | null }>)
    .map(x => ({ created_at: x.created_at, before_cents: x.action_data?.v20?.before?.cost_cents ?? null, after_cents: x.action_data?.v20?.after?.cost_cents ?? null, week_start: x.action_data?.week_start ?? null }))
  const m = summariseMoneyFound((o.data ?? []) as OutcomeRow[], w.count ?? 0, edits, since, ctx.tz)
  return {
    text: renderMoneyFound(m),
    figures: [
      fig('saved_attributable', 'Saved by Aria (needs a holdout)', null),
      fig('roster_planned_wage_change', 'Planned wages changed after the cost card', m.roster.change),
      fig('outcomes_checked', 'Approved actions checked at 30 days', m.checked.length, 'count'),
      fig('outcomes_awaiting', 'Approved actions awaiting their check', m.awaiting, 'count'),
    ],
    rowsRead: { aria_outcomes: (o.data ?? []).length, aria_autopilot_actions: edits.length },
    proposal: { label: 'Open Decisions', href: '/dashboard/autopilot' },
    unknown: ['money saved by Aria — no holdout (comparison group) exists yet'],
  }
}

/* ── /regulars — walk-in regulars brief ───────────────────────────────────────────────────────── */

export interface RegularSale { id: string; customer_id: string; created_at: string; /** The name on the sale. */ served_by?: string | null }
export interface RegularItem { sale_id: string; product_name: string | null; quantity: number | null; product_id?: string | null }
export interface Regular { customer_id: string; name: string | null; visits: number; last_visit: string; days_since: number; usual: string | null; /** MB3 — their usual, as an item; in stock or not in words; and who served them last, null = no name on that sale. */ usual_id?: string | null; stock?: string | null; served_by?: string | null }

/** Pure. Customers with ≥ minVisits visits on `weekday` in the sales given, most frequent first. */
export function findRegulars(sales: RegularSale[], items: RegularItem[], names: Map<string, string | null>, weekday: number, today: string, tz: string, minVisits = 2): Regular[] {
  const saleCust = new Map<string, string>()
  const byCust = new Map<string, { days: Set<string>; last: string; at: string; by: string | null }>()
  for (const s of sales) {
    const day = venueYmd(s.created_at, tz)
    saleCust.set(s.id, s.customer_id)
    const c = byCust.get(s.customer_id) ?? { days: new Set<string>(), last: day, at: '', by: null }
    if (weekdayOf(day) === weekday) c.days.add(day)
    if (day > c.last) c.last = day
    if (s.created_at > c.at) { c.at = s.created_at; c.by = s.served_by?.trim() || null }
    byCust.set(s.customer_id, c)
  }
  const orders = new Map<string, Map<string, number>>(), itemId = new Map<string, string>()
  for (const it of items) {
    if (it.product_name && it.product_id) itemId.set(it.product_name, it.product_id)
    const cid = saleCust.get(it.sale_id)
    if (!cid || !it.product_name) continue
    const m = orders.get(cid) ?? new Map<string, number>()
    m.set(it.product_name, (m.get(it.product_name) ?? 0) + (Number(it.quantity) || 1))
    orders.set(cid, m)
  }
  const out: Regular[] = []
  for (const [cid, c] of byCust) {
    if (c.days.size < minVisits) continue
    const usual = [...(orders.get(cid) ?? new Map()).entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] ?? null
    out.push({ customer_id: cid, name: names.get(cid) ?? null, visits: c.days.size, last_visit: c.last, days_since: daysBetween(c.last, today), usual, usual_id: usual ? itemId.get(usual) ?? null : null, served_by: c.by })
  }
  return out.sort((a, b) => b.visits - a.visits || a.days_since - b.days_since)
}

export function renderRegulars(list: Regular[], weekday: number, weeks: number, linked: number): string {
  const day = WEEKDAYS[weekday]
  const lines = [`**Walk-in regulars — ${day}s** (last ${weeks} weeks, from your POS)`, '']
  if (!list.length) {
    lines.push(`No customer has come in on two or more ${day}s in the last ${weeks} weeks.` + (linked === 0 ? ' None of these sales were linked to a customer — attach the customer at the till to build this.' : ''))
    return lines.join('\n')
  }
  for (const r of list.slice(0, 12)) {
    lines.push(`- **${r.name ?? 'Customer (no name saved)'}** — ${r.visits} ${day}s · usually ${r.usual ?? 'unknown'}${r.stock ? ` (${r.stock})` : ''} · last in ${r.days_since === 0 ? 'today' : r.days_since + ' day' + (r.days_since === 1 ? '' : 's') + ' ago'}${r.served_by ? `, served by ${r.served_by}` : ''}` + (r.days_since > 14 ? ' — overdue' : ''))
  }
  lines.push('', 'Only sales with a customer attached at the till count — walk-ins paid anonymously aren\'t in this list.')
  return lines.join('\n')
}

/** MB3 — is their usual here today? The shop's one answer for stock. An item the shop does not count is left without a word. */
export async function stockOfUsuals(businessId: string, list: Regular[], tz: string | null): Promise<void> {
  const ids = [...new Set(list.map(r => r.usual_id).filter((x): x is string => !!x))]
  if (!ids.length) return
  const [items, proof] = await Promise.all([supabaseAdmin.from('pos_products').select('id, status, track_stock, track_inventory, stock_quantity').eq('business_id', businessId).in('id', ids).limit(50), stockProof(businessId, ids)])
  if (items.error) { console.error('[regulars] stock of usuals not read:', items.error.message); for (const r of list) if (r.usual_id) r.stock = 'stock not checked'; return }
  const by = new Map(((items.data ?? []) as Array<{ id: string; status: string | null; track_stock: boolean | null; track_inventory: boolean | null; stock_quantity: number | null }>).map(p => [p.id, p]))
  for (const r of list) { const p = r.usual_id ? by.get(r.usual_id) : null; if (p && (isSoldOut(p) || (isStockTracked(p) && p.stock_quantity != null))) r.stock = stockAnswer({ soldOut: isSoldOut(p), stock: p.stock_quantity, proof: proof.get(p.id) ?? null }, new Date(), tz).short.replace('so please ask the shop', 'so check the shelf').replace(', so ask the shop before you come in for it', '') }
}

export async function runRegulars(ctx: SkillRunContext): Promise<SkillRunOutput> {
  const WEEKS = 8
  const today = todayAEST(ctx.tz)
  const target = /\btomorrow\b/i.test(ctx.message) ? addDaysYmd(today, 1) : today
  const weekday = weekdayOf(target)
  const sinceIso = new Date(Date.parse(addDaysYmd(today, -7 * WEEKS) + 'T00:00:00Z') - 14 * 3_600_000).toISOString()
  const { data: sales, error } = await allRows(supabaseAdmin.from('pos_sales').select('id, customer_id, created_at, served_by')
    .eq('business_id', ctx.businessId).eq('status', 'completed').not('customer_id', 'is', null)
    .gte('created_at', sinceIso).order('created_at', { ascending: false }).order('id'))
  if (error) throw new Error('pos_sales read failed: ' + error.message)
  const rows = (sales ?? []) as RegularSale[]
  const items: RegularItem[] = []
  const ids = rows.map(s => s.id)
  for (let i = 0; i < ids.length; i += 400) {
    const { data, error: iErr } = await allRowsFor(ids.slice(i, i + 400), some => supabaseAdmin.from('pos_sale_items').select('sale_id, product_id, product_name, quantity').in('sale_id', some).order('id'))
    if (iErr) throw new Error('pos_sale_items read failed: ' + iErr.message)
    items.push(...((data ?? []) as RegularItem[]))
  }
  const custIds = [...new Set(rows.map(s => s.customer_id))]
  const names = new Map<string, string | null>()
  for (let i = 0; i < custIds.length; i += 400) {
    const { data, error: cErr } = await allRowsFor(custIds.slice(i, i + 400), some => supabaseAdmin.from('pos_customers').select('id, name').eq('business_id', ctx.businessId).in('id', some).order('id'))
    if (cErr) throw new Error('pos_customers read failed: ' + cErr.message)
    for (const c of (data ?? []) as Array<{ id: string; name: string | null }>) names.set(c.id, c.name)
  }
  const list = findRegulars(rows, items, names, weekday, today, ctx.tz)
  await stockOfUsuals(ctx.businessId, list.slice(0, 12), ctx.tz)
  return {
    text: renderRegulars(list, weekday, WEEKS, rows.length),
    figures: [fig('regular_count', 'Regulars for ' + WEEKDAYS[weekday], list.length, 'count'), fig('overdue_count', 'Regulars overdue (> 14 days)', list.filter(r => r.days_since > 14).length, 'count')],
    rowsRead: { pos_sales: rows.length, pos_sale_items: items.length, pos_customers: names.size },
    proposal: { label: 'Open Customers', href: '/dashboard/customers' },
    unknown: rows.length >= 5000 ? ['only the latest 5,000 linked sales were read'] : [],
  }
}
