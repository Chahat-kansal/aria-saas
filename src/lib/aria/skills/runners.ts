/**
 * PARITY-10 P1 — THE SIX BUILT-IN JOB SKILLS' RUNNERS. Code, not prompts: $0 per run (the BAS worksheet
 * file is the one exception — it goes through the BRAIN-8 artifact engine, started by the lane).
 *
 * Each runner:
 *   · reads ONLY its declared sources, always filtered by the server-resolved business id
 *   · computes every figure through the canonical helper that already owns it — never a fourth copy
 *   · renders unknown as unknown (a missing cost, a missing pay rate, purchases GST)
 *   · writes nothing outside an approval flow: the supplier order is saved as DRAFT purchase orders
 *     (the existing replenishment engine, the same drafts the Reorder page approves; nothing is sent),
 *     the roster is shown, not saved, and review replies are drafts the owner posts.
 */
import { allRows, allRowsFor } from '@/lib/pos/read-all'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { quarterForYmd, priorQuarter } from '@/lib/agents/bas-agent'
import { toAESTStart, toAESTEnd, todayAEST, addDaysYmd } from '@/lib/date-au'
import { summariseBasSales, readCompletedSalesForBas } from '@/lib/bas/sales-totals'
import { aud } from '@/lib/aria/ask/context-facts'
import { localWallClock } from '@/lib/staff/award-pay'
import { mondayOf } from '@/lib/staff/schedule-week'
import { shiftInstant, usableShifts } from '@/lib/staff/roster-shape'
import type { SkillFigure, SkillRunContext, SkillRunOutput } from './types'

const ymd = (d: Date) => d.toISOString().slice(0, 10)
const pct = (n: number) => (Math.round(n * 10) / 10).toFixed(1) + '%'
const longDate = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
const dayName = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })

function fig(key: string, label: string, value: number | null, unit: SkillFigure['unit'] = 'AUD'): SkillFigure {
  return { key, label, value: value == null || !Number.isFinite(value) ? null : Math.round(value * 100) / 100, unit }
}

/* ── 1 · BAS prep ──────────────────────────────────────────────────────────────────────────── */

/**
 * Which quarter: the last completed one while its lodgement is still due (that is the one being
 * prepared), otherwise the current quarter so far. On 21 Dec: Q1's due date (28 Oct) has passed →
 * Q2 FY27 so far.
 */
export function basQuarterFor(today: string): { label: string; start: string; end: string; due: string; complete: boolean } {
  const cur = quarterForYmd(today)
  const prev = priorQuarter(cur)
  if (ymd(prev.due_date) >= today) {
    return { label: prev.quarter, start: ymd(prev.period_start), end: ymd(prev.period_end), due: ymd(prev.due_date), complete: true }
  }
  return { label: cur.quarter, start: ymd(cur.period_start), end: today < ymd(cur.period_end) ? today : ymd(cur.period_end), due: ymd(cur.due_date), complete: today >= ymd(cur.period_end) }
}

export async function runBasPrep(ctx: SkillRunContext): Promise<SkillRunOutput> {
  const today = todayAEST(ctx.tz)
  const q = basQuarterFor(today)
  const sales = await readCompletedSalesForBas(ctx.businessId, toAESTStart(q.start, ctx.tz), toAESTEnd(q.end, ctx.tz))
  const t = summariseBasSales(sales)
  // A sale with no GST split AND no recorded tax cannot say what GST it carried. summariseBasSales (the
  // export screen's rule) adds it to 1A as $0; the skill must not present that $0 as a known total.
  const noTax = sales.filter(s => !(Array.isArray(s.tax_breakdown) && s.tax_breakdown.length) && (s.tax_amount === null || s.tax_amount === undefined)).length
  const label1a = noTax === 0 ? aud(t.bas_1a) : noTax === t.sales_count ? 'unknown — no GST recorded on these sales' : `at least ${aud(t.bas_1a)} (${noTax.toLocaleString('en-AU')} sale(s) have no GST recorded)`
  const period = longDate(q.start) + ' – ' + longDate(q.end) + (q.complete ? '' : ' (so far)')
  const unknown = ['1B GST credits on purchases — needs your bills; Aria does not guess it']
  if (noTax) unknown.push(noTax + ' sale(s) have no GST recorded at all')
  if (t.no_breakdown_sales_count > noTax) unknown.push((t.no_breakdown_sales_count - noTax) + ' sale(s) have no stored GST split — their recorded tax is counted as GST')

  const lines = [
    `**BAS prep — ${q.label}** · ${period} · lodgement due ${longDate(q.due)}`,
    '',
    '| BAS label | Amount |',
    '|---|---|',
    `| G1 Total sales (incl. GST) | ${aud(t.bas_g1)} |`,
    `| G3 GST-free sales | ${aud(t.bas_g3)} |`,
    `| 1A GST on sales | ${label1a} |`,
    '| 1B GST on purchases | unknown — needs your bills |',
    '',
    `From ${t.sales_count.toLocaleString('en-AU')} completed sale${t.sales_count === 1 ? '' : 's'} in your till.` +
      (t.total_wet_collected || t.total_lct_collected ? ` 1A includes WET ${aud(t.total_wet_collected)} and LCT ${aud(t.total_lct_collected)}.` : ''),
  ]
  if (t.no_breakdown_sales_count > noTax) {
    lines.push(`⚠️ ${(t.no_breakdown_sales_count - noTax).toLocaleString('en-AU')} of those sales have no stored GST split, so their recorded tax (${aud(t.no_breakdown_sales_value)}) is counted as standard GST. Check any GST-free lines before you lodge.`)
  }
  if (noTax) lines.push(`⚠️ ${noTax.toLocaleString('en-AU')} sale(s) have no GST recorded at all, so 1A ${noTax === t.sales_count ? 'cannot be worked out from the till' : 'is a floor, not the total'} — check your till's tax settings before you lodge.`)
  lines.push('', 'This is a worksheet for you or your accountant. Aria does not lodge anything with the ATO.')
  return {
    text: lines.join('\n'),
    figures: [
      fig('g1_total_sales', 'G1 total sales', t.bas_g1),
      fig('g3_gst_free_sales_amount', 'G3 GST-free sales', t.bas_g3),
      fig('label_1a_gst_amount', '1A GST on sales', noTax === t.sales_count && noTax > 0 ? null : t.bas_1a),
      fig('no_gst_recorded_sales_count', 'Sales with no GST recorded', noTax, 'count'),
      fig('label_1b_gst_credits_amount', '1B GST on purchases', null),
      fig('sales_count', 'Completed sales', t.sales_count, 'count'),
      fig('no_breakdown_sales_count', 'Sales with no GST split', t.no_breakdown_sales_count, 'count'),
      fig('no_breakdown_tax_amount', 'Recorded tax on sales with no GST split', t.no_breakdown_sales_value),
    ],
    rowsRead: { pos_sales: sales.length },
    proposal: { label: 'Open BAS', href: '/dashboard/bas' },
    unknown,
    artifact: { kind: 'spreadsheet', title: 'BAS worksheet ' + q.label, request: `Make a BAS worksheet spreadsheet for ${q.label} (${period}) with the labels G1, G3, 1A and 1B, using the BAS figures from this conversation exactly. 1B is unknown — leave it blank for the accountant.` },
  }
}

/* ── 2 · weekly supplier order draft ──────────────────────────────────────────────────────── */

export async function runSupplierOrder(ctx: SkillRunContext): Promise<SkillRunOutput> {
  const { generateReplenishmentDrafts } = await import('@/lib/inventory/replenishment-agent')
  const r = await generateReplenishmentDrafts(supabaseAdmin, ctx.businessId)
  if (r.groups.length === 0) {
    return {
      text: '**Weekly supplier order** — nothing needs ordering right now: no tracked product is below its cover from the last 28 days of sales.' +
        (r.skipped_no_velocity > 0 ? ` (${r.skipped_no_velocity} product(s) had no sales to work from.)` : ''),
      figures: [fig('items_below_cover', 'Items below cover', 0, 'count')],
      rowsRead: { purchase_order_drafts: 0 },
      proposal: { label: 'Open Reorder', href: '/dashboard/reorder' },
      unknown: [],
    }
  }
  const lines = ['**Weekly supplier order — draft for your approval**', '']
  let unpriced = 0
  for (const g of r.groups) {
    lines.push(`**${g.supplier_name}**${g.assumed_lead_time ? ' (delivery days not set — assumed ' + g.lead_days + ' days)' : ''}`)
    lines.push('| Product | On hand | Order | Line |', '|---|---|---|---|')
    for (const l of g.lines) {
      lines.push(`| ${l.product_name} | ${l.on_hand} | ${l.suggested_qty} | ${l.unit_cost_cents > 0 ? aud(l.line_total_cents / 100) : 'no cost on file'} |`)
    }
    unpriced += g.unpriced_line_count
    lines.push(`Subtotal: ${aud(g.total_cost_cents / 100)}${g.unpriced_line_count ? ` + ${g.unpriced_line_count} unpriced line(s)` : ''}`, '')
  }
  lines.push(`**Total: ${aud(r.total_proposed_cents / 100)}**${unpriced ? ` (plus ${unpriced} line(s) with no cost on file — not counted)` : ''} across ${r.items_below_cover} item(s).`)
  lines.push('', ctx.practice ? 'On a real run these would be saved as draft purchase orders for you to approve. Nothing has been saved or sent.'
    : 'Saved as draft purchase orders. **Nothing has been sent to any supplier** — approve or change them on the Reorder page.')
  return {
    text: lines.join('\n'),
    figures: [
      fig('order_total_amount', 'Proposed order total', r.total_proposed_cents / 100),
      fig('items_below_cover', 'Items below cover', r.items_below_cover, 'count'),
      fig('unpriced_line_count', 'Lines with no cost', unpriced, 'count'),
    ],
    rowsRead: { purchase_order_drafts: r.drafts_created + r.drafts_updated },
    proposal: { label: 'Review the draft orders', href: '/dashboard/reorder' },
    unknown: unpriced ? [unpriced + ' line(s) have no cost on file'] : [],
  }
}

/* ── 3 · next week's roster (proposal) ────────────────────────────────────────────────────── */

interface StoredShift {
  staff_member_id?: string; staff_name?: string; staff_color?: string; outlet_id?: string | null
  area_id?: string | null; area_name?: string | null; role?: string | null
  start_time?: string; end_time?: string; break_minutes?: number; notes?: string | null
}

/** Monday on/after tomorrow in the venue — the week being rostered. */
export function nextWeekStart(today: string): string {
  const dow = new Date(today + 'T12:00:00Z').getUTCDay() // 0 Sun … 6 Sat
  const toMon = ((8 - dow) % 7) || 7
  return addDaysYmd(today, toMon)
}

/** The same wall-clock time, `days` later, in the venue's zone (DST-safe: rebuilt from the local date). */
export function shiftWallForward(iso: string, days: number, tz: string): string {
  const wall = localWallClock(iso, tz) // YYYY-MM-DDTHH:MM
  // ROSTER-ONE — was venue midnight + 9 h, which is 10:00 (or 8:00) on the day the clocks change.
  return shiftInstant(addDaysYmd(wall.slice(0, 10), days) + wall.slice(10), tz).toISOString()
}

/** No earlier roster to roll forward: draft one with the same scheduler as the Roster page. Saves nothing. */
async function draftNextWeek(ctx: SkillRunContext, weekStart: string, priorRows: number): Promise<SkillRunOutput> {
  const { draftRosterWeek, RosterDraftError } = await import('@/lib/staff/scheduler-load')
  const proposal = { label: 'Open Roster', href: '/dashboard/staff/roster' }
  try {
    const d = await draftRosterWeek(ctx.businessId, weekStart)
    const lines = [`**Roster proposal — week of ${longDate(weekStart)}** (a fresh draft: there is no earlier roster with shifts to roll forward)`, '', d.reasoning, '']
    if (d.shifts.length) {
      lines.push('| Day | Who | Time | Hours | Cost |', '|---|---|---|---|---|')
      for (const s of d.shifts) lines.push(`| ${dayName(s.start_time.slice(0, 10))} | ${s.staff_name} | ${s.start_time.slice(11, 16)}–${s.end_time.slice(11, 16)} | ${s.hours} | ${s.cost_cents > 0 ? aud(s.cost_cents / 100) : 'no pay rate'} |`)
      lines.push('', `**${d.total_hours} hours · ${aud(d.total_cost_cents / 100)}** · priced against the award for your state, penalty rates included.`)
    }
    for (const w of d.warnings) lines.push('⚠️ ' + w)
    if (d.shifts.length) { const { proposalChecks } = await import('@/lib/staff/roster-check-load'); lines.push('', (await proposalChecks(ctx.businessId, weekStart, d.shifts, d.outlet_id)).line) } // MB12
    lines.push('', '**Nothing has been saved or published.** Open Roster to make this week real.')
    return {
      text: lines.join('\n'),
      figures: [
        fig('roster_total_hours', 'Rostered hours', d.total_hours, 'hours'),
        fig('roster_total_cost', 'Roster wage cost', d.shifts.length && d.unknown_cost_shifts < d.shifts.length ? d.total_cost_cents / 100 : null),
        fig('roster_shift_count', 'Shifts', d.shifts.length, 'count'),
      ],
      rowsRead: { pos_rosters: priorRows }, proposal,
      unknown: d.unknown_cost_shifts ? [d.unknown_cost_shifts + ' shift(s) have no pay rate'] : [],
    }
  } catch (e) {
    if (!(e instanceof RosterDraftError)) throw e
    return { text: `**Roster for the week of ${longDate(weekStart)}** — there is no earlier roster with shifts to roll forward, and I can't draft one yet: ${e.message}`, figures: [], rowsRead: { pos_rosters: priorRows }, proposal, unknown: ['no roster could be drafted'] }
  }
}

export async function runNextWeekRoster(ctx: SkillRunContext): Promise<SkillRunOutput> {
  const today = todayAEST(ctx.tz)
  const weekStart = nextWeekStart(today)
  const weekEnd = addDaysYmd(weekStart, 6)
  const { data: prior, error } = await supabaseAdmin.from('pos_rosters')
    .select('id, week_start, shifts')
    .eq('business_id', ctx.businessId)
    .lt('week_start', weekStart)
    .order('week_start', { ascending: false })
    .limit(40) // ROSTER-ONE — was 4: the old hourly rows (two a day) hid a real roster behind them
  if (error) throw new Error('pos_rosters read failed: ' + error.message)
  // ROSTER-ONE — a row counts as "last roster" only when it holds real shifts. The schedule agent's old hourly
  // rows used to be picked here and rolled forward into an empty, $0 week.
  const base = ((prior ?? []) as Array<{ id: string; week_start: string; shifts: unknown }>)
    .map(r => ({ ...r, shifts: usableShifts(r.shifts, ctx.tz).shifts }))
    .find(r => r.shifts.length > 0)
  if (!base) return draftNextWeek(ctx, weekStart, (prior ?? []).length)
  const offsetDays = Math.round((Date.parse(weekStart + 'T00:00:00Z') - Date.parse(mondayOf(String(base.week_start).slice(0, 10)) + 'T00:00:00Z')) / 86_400_000)

  const [{ data: staffRows, error: sErr }, { data: leave, error: lErr }] = await Promise.all([
    supabaseAdmin.from('staff_members').select('id, first_name, last_name, status').eq('business_id', ctx.businessId),
    supabaseAdmin.from('staff_leave').select('staff_id, start_date, end_date').eq('business_id', ctx.businessId).eq('status', 'approved').lte('start_date', weekEnd).gte('end_date', weekStart),
  ])
  if (sErr) throw new Error('staff_members read failed: ' + sErr.message)
  if (lErr) throw new Error('staff_leave read failed: ' + lErr.message)
  const active = new Map(((staffRows ?? []) as Array<{ id: string; first_name: string | null; last_name: string | null; status: string | null }>)
    .filter(s => (s.status ?? 'active') === 'active').map(s => [String(s.id), [s.first_name, s.last_name].filter(Boolean).join(' ')]))
  const onLeave = (staffId: string, day: string) => ((leave ?? []) as Array<{ staff_id: string; start_date: string; end_date: string }>)
    .some(l => String(l.staff_id) === staffId && l.start_date <= day && l.end_date >= day)

  const dropped: string[] = []
  const moved = (base.shifts as StoredShift[]).flatMap((s, i) => {
    if (!s.staff_member_id || !s.start_time || !s.end_time) return []
    const start = shiftWallForward(s.start_time, offsetDays, ctx.tz)
    const end = shiftWallForward(s.end_time, offsetDays, ctx.tz)
    const day = start ? new Intl.DateTimeFormat('en-CA', { timeZone: ctx.tz }).format(new Date(start)) : ''
    const name = active.get(String(s.staff_member_id))
    if (!name) { dropped.push((s.staff_name ?? 'A staff member') + ' (no longer active)'); return [] }
    if (onLeave(String(s.staff_member_id), day)) { dropped.push(name + ' on ' + dayName(day) + ' (approved leave)'); return [] }
    return [{
      id: 'skill-' + i, staff_member_id: String(s.staff_member_id), staff_name: name, staff_color: s.staff_color ?? '#7FB897',
      outlet_id: s.outlet_id ?? null, area_id: s.area_id ?? null, area_name: s.area_name ?? null, role: s.role ?? null,
      start_time: start, end_time: end, break_minutes: Number(s.break_minutes ?? 0), hours: 0,
      notes: s.notes ?? null, ai_generated: true, confirmed_by_staff: false, status: 'scheduled' as const,
    }]
  })
  // The award-safe pricing every roster screen uses (FIX-MONEY-1 P8 / FIX-ROSTER-TZ): never a new rate table.
  const { hydrateShiftCosts, summariseRoster } = await import('@/lib/staff/roster')
  const priced = await hydrateShiftCosts(moved, ctx.businessId, undefined, moved)
  const summary = summariseRoster(priced, { timezone: ctx.tz })
  const unpricedShifts = priced.filter(s => !(s.cost_cents > 0)).length
  const flagged = priced.filter(s => (s.pay_flags ?? []).length > 0 || s.holiday_unknown).length

  const lines = [`**Roster proposal — week of ${longDate(weekStart)}** (rolled forward from the week of ${longDate(String(base.week_start).slice(0, 10))})`, '', '| Day | Who | Time | Hours | Cost |', '|---|---|---|---|---|']
  const hhmm = (iso: string) => new Intl.DateTimeFormat('en-AU', { timeZone: ctx.tz, hour: 'numeric', minute: '2-digit' }).format(new Date(iso))
  for (const s of [...priced].sort((a, b) => a.start_time.localeCompare(b.start_time))) {
    const day = new Intl.DateTimeFormat('en-CA', { timeZone: ctx.tz }).format(new Date(s.start_time))
    lines.push(`| ${dayName(day)} | ${s.staff_name} | ${hhmm(s.start_time)}–${hhmm(s.end_time)} | ${s.hours} | ${s.cost_cents > 0 ? aud(s.cost_cents / 100) : 'no pay rate'} |`)
  }
  lines.push('', `**${Math.round(summary.total_hours * 100) / 100} hours · ${aud(summary.total_cost_cents / 100)}**` + (unpricedShifts ? ` (${unpricedShifts} shift(s) have no pay rate on file — not costed)` : '') + ' · priced against the award for your state, penalty rates included.')
  if (dropped.length) lines.push('Left out: ' + dropped.join('; ') + '.')
  if (summary.conflicts.length) lines.push(`⚠️ ${summary.conflicts.length} overlapping shift(s) for the same person — fix before publishing.`)
  if (flagged) lines.push(`⚠️ ${flagged} shift(s) carry a pay flag the award engine could not confirm — check them on the Roster page.`)
  if (priced.length) { const { proposalChecks } = await import('@/lib/staff/roster-check-load'); lines.push('', (await proposalChecks(ctx.businessId, weekStart, priced, null)).line) } // MB12
  lines.push('', '**Nothing has been saved or published.** Open Roster to make this week real.')
  return {
    text: lines.join('\n'),
    figures: [
      fig('roster_total_hours', 'Rostered hours', summary.total_hours, 'hours'),
      fig('roster_total_cost', 'Roster wage cost', unpricedShifts === priced.length && priced.length > 0 ? null : summary.total_cost_cents / 100),
      fig('roster_shift_count', 'Shifts', priced.length, 'count'),
    ],
    rowsRead: { pos_rosters: 1, staff_members: (staffRows ?? []).length, staff_leave: (leave ?? []).length },
    proposal: { label: 'Open Roster', href: '/dashboard/staff/roster' },
    unknown: unpricedShifts ? [unpricedShifts + ' shift(s) have no pay rate'] : [],
  }
}

/* ── 4 · menu costing / margin review ─────────────────────────────────────────────────────── */

const THIN_MARGIN_PCT = 20 // the inventory margin report's "thin" line (src/lib/inventory/reports.ts)

export async function runMenuCosting(ctx: SkillRunContext): Promise<SkillRunOutput> {
  const { resolveCostBatch } = await import('@/lib/inventory/resolve-cost')
  const { isCostUsableForMargin } = await import('@/lib/aria/compute/item-card-impact')
  const since = toAESTStart(addDaysYmd(todayAEST(ctx.tz), -28), ctx.tz)
  const [costs, prodQ, itemsQ] = await Promise.all([
    resolveCostBatch(supabaseAdmin, ctx.businessId, null),
    allRows(supabaseAdmin.from('pos_products').select('id, name, price, category').eq('business_id', ctx.businessId).eq('is_active', true).order('id')),
    allRows(supabaseAdmin.from('pos_sale_items').select('product_id, quantity, line_total, pos_sales!inner(business_id, created_at, status)')
      .eq('pos_sales.business_id', ctx.businessId).eq('pos_sales.status', 'completed').gte('pos_sales.created_at', since).order('id')),
  ])
  if (prodQ.error) throw new Error('pos_products read failed: ' + prodQ.error.message)
  if (itemsQ.error) throw new Error('pos_sale_items read failed: ' + itemsQ.error.message)
  const sold = new Map<string, { qty: number; revenue: number }>()
  for (const it of (itemsQ.data ?? []) as Array<{ product_id: string | null; quantity: number | null; line_total: number | null }>) {
    if (!it.product_id) continue
    const e = sold.get(String(it.product_id)) ?? { qty: 0, revenue: 0 }
    e.qty += Number(it.quantity) || 0; e.revenue += Number(it.line_total) || 0
    sold.set(String(it.product_id), e)
  }
  const rows = ((prodQ.data ?? []) as Array<{ id: string; name: string | null; price: number | null; category: string | null }>).map(p => {
    const price = Number(p.price) || 0
    const resolved = costs.get(String(p.id)) ?? null
    const usable = price > 0 && isCostUsableForMargin(price, resolved)
    const cost = usable ? Number(resolved!.cost) : null
    const margin = usable && cost != null ? ((price - cost) / price) * 100 : null
    const s = sold.get(String(p.id)) ?? { qty: 0, revenue: 0 }
    return { name: String(p.name ?? 'Unnamed'), price, cost, margin, qty: s.qty, profit: cost != null ? s.qty * (price - cost) : null }
  })
  const costed = rows.filter(r => r.margin != null)
  const missing = rows.filter(r => r.margin == null)
  costed.sort((a, b) => (a.margin! - b.margin!))
  const thin = costed.filter(r => r.margin! < THIN_MARGIN_PCT)
  const lines = [`**Menu costing & margin review** — ${costed.length} of ${rows.length} item(s) have a real cost on file`, '']
  if (costed.length) {
    lines.push('| Item | Price | Cost | Margin | Sold (28 days) |', '|---|---|---|---|---|')
    for (const r of costed.slice(0, 15)) lines.push(`| ${r.name}${r.margin! < THIN_MARGIN_PCT ? ' ⚠️' : ''} | ${aud(r.price)} | ${aud(r.cost!)} | ${pct(r.margin!)} | ${r.qty} |`)
    const top = [...costed].filter(r => r.profit != null && r.qty > 0).sort((a, b) => b.profit! - a.profit!).slice(0, 3)
    if (top.length) lines.push('', 'Earning you the most (gross profit, last 28 days): ' + top.map(r => `${r.name} ${aud(r.profit!)}`).join(' · '))
    if (thin.length) lines.push('', `⚠️ ${thin.length} item(s) are under ${THIN_MARGIN_PCT}% margin on the menu price — the first ones to re-cost or re-price.`)
  }
  if (missing.length) lines.push('', `No real cost on file for ${missing.length} item(s), so their margin is unknown: ${missing.slice(0, 10).map(r => r.name).join(', ')}${missing.length > 10 ? '…' : ''}. Add costs on the Recipes or Products page.`)
  lines.push('', 'Margins are on the menu price (incl. GST), the same way the inventory margin report reads them. Any price change is yours to make — I have not changed anything.')
  return {
    text: lines.join('\n'),
    figures: [
      fig('costed_item_count', 'Items with a real cost', costed.length, 'count'),
      fig('item_count', 'Active items', rows.length, 'count'),
      fig('thin_margin_item_count', 'Items under ' + THIN_MARGIN_PCT + '%', thin.length, 'count'),
      ...costed.slice(0, 15).map((r, i) => fig('margin_pct_' + (i + 1), r.name + ' margin', r.margin, 'percent')),
    ],
    rowsRead: { pos_products: rows.length, pos_sale_items: (itemsQ.data ?? []).length },
    proposal: { label: 'Open Recipes', href: '/dashboard/recipes' },
    unknown: missing.length ? [missing.length + ' item(s) with no real cost'] : [],
  }
}

/* ── 5 · end-of-day close summary ─────────────────────────────────────────────────────────── */

export async function runEndOfDay(ctx: SkillRunContext): Promise<SkillRunOutput> {
  const { getRevenueSnapshot } = await import('@/lib/aria/revenue-snapshot')
  const today = todayAEST(ctx.tz)
  const snap = await getRevenueSnapshot(ctx.businessId, today, ctx.tz)
  const { data: sales, error } = await allRows(supabaseAdmin.from('pos_sales')
    .select('id, total_amount, status, payment_method')
    .eq('business_id', ctx.businessId).in('status', ['completed', 'refunded', 'voided'])
    .gte('created_at', snap.window_start).lte('created_at', snap.window_end).order('id'))
  if (error) throw new Error('pos_sales read failed: ' + error.message)
  const rows = (sales ?? []) as Array<{ id: string; total_amount: number | null; status: string; payment_method: string | null }>
  const byMethod = new Map<string, number>()
  let refunds = 0, refundCount = 0, voids = 0
  for (const s of rows) {
    if (s.status === 'completed') byMethod.set(s.payment_method ?? 'other', (byMethod.get(s.payment_method ?? 'other') ?? 0) + (Number(s.total_amount) || 0))
    else if (s.status === 'refunded') { refunds += Math.abs(Number(s.total_amount) || 0); refundCount++ }
    else if (s.status === 'voided') voids++
  }
  const completedIds = rows.filter(s => s.status === 'completed').map(s => s.id).slice(0, 500)
  const top = new Map<string, number>()
  if (completedIds.length) {
    const { data: items, error: iErr } = await allRowsFor(completedIds, some => supabaseAdmin.from('pos_sale_items').select('product_name, quantity, line_total').in('sale_id', some).order('id'))
    if (iErr) throw new Error('pos_sale_items read failed: ' + iErr.message)
    for (const it of (items ?? []) as Array<{ product_name: string | null; line_total: number | null }>) {
      const k = it.product_name ?? 'Unnamed'
      top.set(k, (top.get(k) ?? 0) + (Number(it.line_total) || 0))
    }
  }
  const { data: cash, error: cErr } = await supabaseAdmin.from('pos_cash_sessions')
    .select('variance_cents, status, closed_at').eq('business_id', ctx.businessId)
    .gte('opened_at', snap.window_start).lte('opened_at', snap.window_end).limit(20)
  if (cErr) throw new Error('pos_cash_sessions read failed: ' + cErr.message)
  const closed = ((cash ?? []) as Array<{ variance_cents: number | null; status: string | null; closed_at: string | null }>).filter(c => c.closed_at)
  // Cash-drawer variance (counted minus expected), not revenue: summed over today's closed drawers.
  let varianceCents: number | null = closed.length ? 0 : null
  for (const c of closed) varianceCents = varianceCents == null || c.variance_cents == null ? null : varianceCents + Number(c.variance_cents)
  const variance = varianceCents == null ? null : varianceCents / 100

  const lines = [`**End of day — ${dayName(today)}**`, '', `Takings: **${aud(snap.revenue)}** from ${snap.transaction_count} sale(s)` + (snap.transaction_count ? ` · average ${aud(snap.revenue / snap.transaction_count)}` : '')]
  if (byMethod.size) lines.push('By payment: ' + [...byMethod.entries()].sort((a, b) => b[1] - a[1]).map(([m, v]) => `${m} ${aud(v)}`).join(' · '))
  lines.push(`Refunds: ${refundCount ? `${refundCount} for ${aud(refunds)}` : 'none'} · Voids: ${voids || 'none'}`)
  if (top.size) lines.push('Best sellers: ' + [...top.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([n, v]) => `${n} ${aud(v)}`).join(' · '))
  lines.push(closed.length ? (variance == null ? 'Cash drawer: closed, variance not recorded.' : `Cash drawer: ${variance === 0 ? 'balanced' : (variance > 0 ? 'over ' : 'short ') + aud(Math.abs(variance))}.`) : 'Cash drawer: not closed yet today — count it on the Cash-up page.')
  if (rows.length >= 1000) lines.push('⚠️ More than 1,000 sales today — payment split shows the first 1,000; takings above are the full day.')
  return {
    text: lines.join('\n'),
    figures: [
      fig('takings_total', 'Takings today', snap.revenue),
      fig('sale_count', 'Sales today', snap.transaction_count, 'count'),
      fig('refund_total', 'Refunds today', refunds),
      fig('cash_variance_amount', 'Cash drawer variance', variance),
    ],
    rowsRead: { pos_sales: rows.length, pos_cash_sessions: (cash ?? []).length },
    proposal: { label: 'Open Cash-up', href: '/dashboard/cash-up' },
    unknown: closed.length && variance == null ? ['cash variance not recorded'] : [],
  }
}

/* ── 6 · Google review replies (drafts only) ──────────────────────────────────────────────── */

/** A reply drafted from the review itself — no model, no claims about the business beyond thanks/apology. */
export function draftReviewReply(r: { reviewer_name: string | null; rating: number | null; comment: string | null }, businessName: string): string {
  const first = (r.reviewer_name ?? '').trim().split(/\s+/)[0] || 'there'
  const rating = Number(r.rating) || 0
  if (rating >= 4) return `Hi ${first}, thank you so much for the ${rating}-star review — it means a lot to the whole team at ${businessName}. We look forward to seeing you again soon!`
  if (rating === 3) return `Hi ${first}, thanks for taking the time to leave a review. We're glad parts of your visit were good, and we'd love to hear what would have made it better — please get in touch with us directly.`
  return `Hi ${first}, we're sorry your visit didn't meet expectations. Thank you for telling us — we'd like to make it right, so please contact us directly and we'll follow up personally.`
}

export async function runReviewReplies(ctx: SkillRunContext): Promise<SkillRunOutput> {
  const [{ data: reviews, error }, { data: biz }] = await Promise.all([
    supabaseAdmin.from('google_reviews')
      .select('id, reviewer_name, rating, comment, review_date, ai_drafted_reply')
      .eq('business_id', ctx.businessId).eq('has_reply', false)
      .order('review_date', { ascending: false }).limit(10),
    supabaseAdmin.from('businesses').select('name').eq('id', ctx.businessId).maybeSingle(),
  ])
  if (error) throw new Error('google_reviews read failed: ' + error.message)
  const list = (reviews ?? []) as Array<{ id: string; reviewer_name: string | null; rating: number | null; comment: string | null; review_date: string | null; ai_drafted_reply: string | null }>
  const name = String((biz as { name?: string } | null)?.name ?? 'us')
  if (!list.length) {
    return {
      text: '**Google review replies** — no unanswered Google reviews on file. If Google Business isn\'t connected yet, connect it on the Reviews page and I\'ll draft replies as reviews arrive.',
      figures: [fig('unanswered_review_count', 'Unanswered reviews', 0, 'count')], rowsRead: { google_reviews: 0 },
      proposal: { label: 'Open Reviews', href: '/dashboard/reviews' }, unknown: [],
    }
  }
  const lines = [`**Google review replies — ${list.length} unanswered, drafts below**`, '']
  for (const r of list) {
    const quote = (r.comment ?? '').trim().replace(/\s+/g, ' ')
    lines.push(`**${r.reviewer_name ?? 'A customer'}** · ${'★'.repeat(Math.max(0, Math.min(5, Number(r.rating) || 0)))}${quote ? ` — “${quote.slice(0, 140)}${quote.length > 140 ? '…' : ''}”` : ''}`)
    lines.push(`> ${r.ai_drafted_reply?.trim() || draftReviewReply(r, name)}`, '')
  }
  lines.push('These are **drafts** — nothing is posted. Edit and post them from the Reviews page.')
  const low = list.filter(r => (Number(r.rating) || 0) <= 2).length
  return {
    text: lines.join('\n'),
    figures: [fig('unanswered_review_count', 'Unanswered reviews', list.length, 'count'), fig('low_rating_review_count', 'Reviews at 1–2 stars', low, 'count')],
    rowsRead: { google_reviews: list.length },
    proposal: { label: 'Post replies on the Reviews page', href: '/dashboard/reviews' },
    unknown: [],
  }
}
