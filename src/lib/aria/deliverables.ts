import { agentMaySpend } from '@/lib/aria/agents/job-scope'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { allRows } from '@/lib/pos/read-all'
import Anthropic from '@anthropic-ai/sdk'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { parseLLMJson } from '@/lib/ai-json'
import { CANONICAL_COLS } from '@/lib/aria/schema-registry'
import { computeCostCentsOrNull } from '@/lib/aria/cost'
import { looksBackCalculatedCost } from '@/lib/inventory/resolve-cost'
import { getRevenueForRange } from '@/lib/aria/revenue-snapshot'
import { businessToday, addDaysYmd, toAESTStart, toAESTEnd, businessNow, toAESTWallClock, hourOfDayAEST } from '@/lib/date-au'

const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, maxRetries: 0 })

export type DeliverableKind = 'dashboard' | 'comparison' | 'ranked_list' | 'scorecard' | 'trend' | 'single_answer'
export type RankSubject = 'customers' | 'products' | 'staff' | 'days' | 'hours' | 'categories' | 'payment_methods'
export type RankMetric = 'revenue' | 'spend' | 'units' | 'count' | 'margin_pct' | 'avg_ticket' | 'none'
export type RankDirection = 'top' | 'bottom'

export interface DeliverableResult {
  outputId: string
  html: string
  kind: DeliverableKind
  title: string
  data_snapshot: Record<string, unknown>
}

export interface DeliverableIntent {
  deliverable: string
  subject: string
  metric: RankMetric
  direction: RankDirection
  timeframe_days: number
  title: string
}

// ─── Honest failure (OUTPUT-URGENT-1 ITEM 3) ───────────────────────────────────
// A deliverable that could not be produced is saved with status 'failed' (allowed by the live
// aria_task_outputs_status_check: ready | generating | failed) and an error_message, with NO
// render_html, and generateDeliverable() throws DeliverableFailedError. Every caller already treats
// a throw as "no document": Ask Aria falls back to a text answer, background jobs are marked failed,
// the scheduled-report cron sends nothing. Before this, "Draft next week's roster and order" was
// saved weekly as a 'ready' scorecard titled "Request Outside System Scope" and emailed as a PDF.
export class DeliverableFailedError extends Error {
  readonly outputId: string | null
  readonly reason: string
  constructor(reason: string, outputId: string | null) {
    super('Deliverable could not be produced: ' + reason)
    this.name = 'DeliverableFailedError'
    this.reason = reason
    this.outputId = outputId
  }
}

// The classifier has historically said "this is out of scope" only through the title it wrote
// (live titles: "Request Outside System Scope", "Unable to Process Request", "Task Outside
// Analytics System"). Kept as a backstop for the explicit out_of_scope kind.
const OUT_OF_SCOPE_TITLE_RE = /\b(outside (of )?(the )?(system|analytics)( system)?( scope)?|out of scope|unable to (process|complete|fulfil|fulfill)|cannot (be )?(processed|fulfilled|completed)|not (a )?(supported|report view))\b/i

export function deliverableOutOfScopeReason(intent: { deliverable?: string; title?: string } | null): string | null {
  if (!intent) return null
  if (intent.deliverable === 'out_of_scope') {
    return (intent.title && intent.title.trim()) || 'This request is not something a report view can show.'
  }
  if (intent.title && OUT_OF_SCOPE_TITLE_RE.test(intent.title)) return intent.title.trim()
  return null
}

async function saveFailedDeliverable(
  businessId: string, conversationId: string | null, taskPrompt: string, title: string,
  persistedKind: 'dashboard' | 'comparison' | 'ranked_list' | 'scorecard', reason: string,
): Promise<string | null> {
  const { data, error } = await supabaseAdmin.from('aria_task_outputs').insert({
    business_id: businessId,
    conversation_id: conversationId,
    title: title.slice(0, 200) || 'Could not produce this',
    task_prompt: taskPrompt,
    output_kind: persistedKind,
    render_html: null,
    data_snapshot: {},
    status: 'failed',
    error_message: reason.slice(0, 1000),
  }).select('id').single()
  if (error || !data) {
    console.error('[deliverables] failed-row insert failed:', error?.message ?? 'no id returned')
    return null
  }
  return (data as { id: string }).id
}

// The tokens of a failed attempt were still spent — the ledger records them (success:false), with
// the same pricing the success path uses.
async function logDeliverableCall(
  businessId: string, usage: DeliverableUsage, start: number, success: boolean, request: string, response: string,
): Promise<void> {
  const { error } = await supabaseAdmin.from('aria_ai_calls').insert({
    business_id: businessId,
    agent_key: 'deliverable',
    provider: 'anthropic',
    model_id: 'claude-haiku-4-5-20251001',
    model_provider: 'anthropic',
    role: 'analysis',
    input_tokens: usage.input_tokens,
    output_tokens: usage.output_tokens,
    cost_usd_cents: computeCostCentsOrNull('claude-haiku-4-5-20251001', usage.input_tokens, usage.output_tokens),
    latency_ms: Date.now() - start,
    success,
    request_summary: request.slice(0, 200),
    response_summary: response.slice(0, 200),
  })
  if (error) console.error('[deliverables] aria_ai_calls insert failed:', error.message)
}

// ─── LLM intent extraction ────────────────────────────────────────────────────
const INTENT_SYSTEM = `You are an intent classifier for a business analytics system. Given a user's question, return STRICT JSON only — no prose, no markdown, no explanation.

Schema: {"deliverable":"dashboard|ranked_list|scorecard|comparison|trend|single_answer|out_of_scope","subject":"customers|products|staff|days|hours|categories|payment_methods|revenue|margin|none","metric":"revenue|spend|units|count|margin_pct|avg_ticket|none","direction":"top|bottom","timeframe_days":30,"title":"<4-6 word human title>"}

Rules:
- deliverable: ranked_list=ranked table, dashboard=overview charts, scorecard=KPIs, comparison=period vs period, single_answer=one stat card
- subject: entity being ranked; "none" for dashboards/comparisons/scorecards
- metric: revenue=dollar sales, spend=customer spend, units=quantity, count=transaction count, margin_pct=profit margin%, avg_ticket=avg sale value
- direction: top=highest first, bottom=lowest first (worst/slowest/least/stop selling = bottom)
- timeframe_days: 7=week, 30=month, 90=quarter, 365=year; default 30
- out_of_scope: these views only SHOW sales, customer, staff and stock figures. If the request asks to write, draft, order, roster, schedule, send or change something, or needs data these views do not have, return "deliverable":"out_of_scope" and put the plain reason in "title".

Examples:
"who are my best customers" -> {"deliverable":"ranked_list","subject":"customers","metric":"spend","direction":"top","timeframe_days":30,"title":"Top Customers by Spend"}
"show me top products" -> {"deliverable":"ranked_list","subject":"products","metric":"revenue","direction":"top","timeframe_days":30,"title":"Best Selling Products"}
"who sold the most" -> {"deliverable":"ranked_list","subject":"staff","metric":"revenue","direction":"top","timeframe_days":30,"title":"Top Staff by Sales"}
"what are my busiest days" -> {"deliverable":"ranked_list","subject":"days","metric":"revenue","direction":"top","timeframe_days":30,"title":"Busiest Days of Week"}
"what hours are busiest" -> {"deliverable":"ranked_list","subject":"hours","metric":"count","direction":"top","timeframe_days":30,"title":"Busiest Hours of Day"}
"rank categories by revenue" -> {"deliverable":"ranked_list","subject":"categories","metric":"revenue","direction":"top","timeframe_days":30,"title":"Top Categories by Revenue"}
"which products should I stop selling" -> {"deliverable":"ranked_list","subject":"products","metric":"units","direction":"bottom","timeframe_days":30,"title":"Worst Selling Products"}
"show me a dashboard" -> {"deliverable":"dashboard","subject":"none","metric":"none","direction":"top","timeframe_days":7,"title":"Business Overview Dashboard"}
"how am I doing" -> {"deliverable":"scorecard","subject":"none","metric":"none","direction":"top","timeframe_days":7,"title":"Business Performance Scorecard"}
"what is my average ticket" -> {"deliverable":"single_answer","subject":"revenue","metric":"avg_ticket","direction":"top","timeframe_days":7,"title":"Average Transaction Value"}
"draft next week's roster and order" -> {"deliverable":"out_of_scope","subject":"none","metric":"none","direction":"top","timeframe_days":7,"title":"Drafting a roster or stock order is not a report view"}`

// LIVE-REPAIR-3 D6 — optional accumulator for the real token usage of the calls this file makes,
// so generateDeliverable() can log it to aria_ai_calls instead of a placeholder.
export interface DeliverableUsage { input_tokens: number; output_tokens: number }

function addUsage(acc: DeliverableUsage | undefined, usage: { input_tokens?: number | null; output_tokens?: number | null } | undefined) {
  if (!acc || !usage) return
  acc.input_tokens += Number(usage.input_tokens) || 0
  acc.output_tokens += Number(usage.output_tokens) || 0
}

export async function extractDeliverableIntent(message: string, usage?: DeliverableUsage): Promise<DeliverableIntent | null> {
  try {
    await agentMaySpend()
    const res = await client.messages.create({
      model: 'claude-haiku-4-5-20251001',
      max_tokens: 150,
      system: INTENT_SYSTEM,
      messages: [{ role: 'user', content: message }],
    })
    addUsage(usage, res.usage)
    const raw = res.content[0].type === 'text' ? res.content[0].text : null
    if (!raw) return null
    const parsed = parseLLMJson<DeliverableIntent>(raw)
    if (!parsed.ok || !parsed.data?.deliverable) return null
    const intent = parsed.data
    intent.timeframe_days = Math.max(1, Math.min(365, Number(intent.timeframe_days) || 30))
    return intent
  } catch {
    return null
  }
}

// ─── Regex fallback subject detector ─────────────────────────────────────────
export function detectRankSubject(message: string): RankSubject {
  const m = message.toLowerCase()
  if (/\b(customer|client|buyer|spender|loyal|who spent|who bought|top buyer)\b/.test(m)) return 'customers'
  if (/\b(staff|employee|server|barista|team member|who sold|who served|cashier)\b/.test(m)) return 'staff'
  if (/\b(hour|time of day|busiest hour|slowest hour|what hour|by hour)\b/.test(m)) return 'hours'
  if (/\b(day|weekday|busiest day|slowest day|day of week|which day)\b/.test(m)) return 'days'
  if (/\b(categor(?:y|ies)|department|section|type of product)\b/.test(m)) return 'categories'
  if (/\b(payment|card|cash|method|how (people|customers) pay)\b/.test(m)) return 'payment_methods'
  return 'products'
}

// ─── Normalised ranked data shape ─────────────────────────────────────────────
export interface RankedRow { label: string; value: number; sub?: string }
export interface RankedData {
  rows: RankedRow[]
  valueLabel: string
  subject: RankSubject
  metric: RankMetric
  emptyReason?: string
}

export async function fetchRankedData(
  businessId: string,
  subject: RankSubject,
  metric: RankMetric = 'revenue',
  direction: RankDirection = 'top',
  timeframe_days: number = 30,
): Promise<RankedData> {
  const sinceXd = new Date(Date.now() - timeframe_days * 86400000).toISOString()
  const asc = direction === 'bottom'

  // ── customers ──────────────────────────────────────────────────────────────
  if (subject === 'customers') {
    const spendCol = CANONICAL_COLS.CUSTOMER_SPEND
    const { data } = await supabaseAdmin
      .from('pos_customers')
      .select(`name, ${spendCol}, visit_count`)
      .eq('business_id', businessId)
      .gt(spendCol, 0)
      .order(spendCol, { ascending: asc })
      .limit(10)
    if (!data || data.length === 0) {
      return { rows: [], valueLabel: 'Total spent', subject, metric, emptyReason: 'No customer spend data recorded yet.' }
    }
    return {
      rows: data.map(c => ({
        label: String(c.name ?? 'Unknown'),
        value: Number((c as Record<string, unknown>)[spendCol] ?? 0),
        sub: c.visit_count ? c.visit_count + ' visit' + (c.visit_count !== 1 ? 's' : '') : undefined,
      })),
      valueLabel: 'Total spent',
      subject,
      metric,
    }
  }

  // ── products ───────────────────────────────────────────────────────────────
  if (subject === 'products') {
    if (metric === 'margin_pct') {
      const { data } = await allRows(supabaseAdmin
        .from('pos_sale_items')
        .select('product_name, quantity, unit_price, cost_price')
        .eq('business_id', businessId)
        .gte('created_at', sinceXd).order('id'))
      if (!data || data.length === 0) {
        return { rows: [], valueLabel: 'Margin %', subject, metric, emptyReason: 'No sales data for the last ' + timeframe_days + ' days.' }
      }
      const prodData: Record<string, { revenue: number; cost: number }> = {}
      for (const item of data) {
        const name = String(item.product_name ?? 'Unknown')
        const qty = Number(item.quantity ?? 1)
        const rev = qty * Number(item.unit_price ?? 0)
        // SUBSTRATE move 1 — a price × 0.4 snapshot is not a recorded cost; it contributes no cost, and
        // the existing `v.cost > 0` filter below then excludes a product with no real cost at all.
        const rawCost = (item as Record<string, unknown>)['cost_price']
        const cost = looksBackCalculatedCost(item.unit_price, rawCost) ? 0 : qty * Number(rawCost ?? 0)
        if (!prodData[name]) prodData[name] = { revenue: 0, cost: 0 }
        prodData[name].revenue += rev
        prodData[name].cost += cost
      }
      const withCost = Object.entries(prodData).filter(([, v]) => v.revenue > 0 && v.cost > 0)
      if (withCost.length === 0) {
        return { rows: [], valueLabel: 'Margin %', subject, metric, emptyReason: 'No cost price data found. Add cost prices to your products to enable margin analysis.' }
      }
      const rows = withCost
        .map(([name, v]) => ({ label: name, value: (v.revenue - v.cost) / v.revenue * 100, sub: '$' + (v.revenue - v.cost).toFixed(2) + ' profit' }))
        .sort((a, b) => asc ? a.value - b.value : b.value - a.value)
        .slice(0, 10)
      return { rows, valueLabel: 'Margin %', subject, metric }
    }

    const { data } = await allRows(supabaseAdmin
      .from('pos_sale_items')
      .select('product_name, quantity, unit_price')
      .eq('business_id', businessId)
      .gte('created_at', sinceXd).order('id'))
    if (!data || data.length === 0) {
      return { rows: [], valueLabel: metric === 'units' ? 'Units sold' : 'Revenue', subject, metric, emptyReason: 'No sales recorded in the last ' + timeframe_days + ' days.' }
    }
    const totals: Record<string, { rev: number; qty: number }> = {}
    for (const item of data) {
      const name = String(item.product_name ?? 'Unknown')
      if (!totals[name]) totals[name] = { rev: 0, qty: 0 }
      totals[name].rev += Number(item.quantity ?? 1) * Number(item.unit_price ?? 0)
      totals[name].qty += Number(item.quantity ?? 1)
    }
    const isUnits = metric === 'units'
    const rows = Object.entries(totals)
      .sort((a, b) => asc
        ? (isUnits ? a[1].qty - b[1].qty : a[1].rev - b[1].rev)
        : (isUnits ? b[1].qty - a[1].qty : b[1].rev - a[1].rev))
      .slice(0, 10)
      .map(([name, t]) => isUnits
        ? { label: name, value: t.qty, sub: '$' + t.rev.toFixed(2) + ' revenue' }
        : { label: name, value: t.rev, sub: t.qty + ' sold' })
    return { rows, valueLabel: isUnits ? 'Units sold' : 'Revenue', subject, metric }
  }

  // ── staff ──────────────────────────────────────────────────────────────────
  if (subject === 'staff') {
    const { data, error: salesErr } = await allRows(supabaseAdmin
      .from('pos_sales')
      .select('served_by, total_amount')
      .eq('business_id', businessId)
      .eq('status', 'completed')
      .not('served_by', 'is', null)
      .gte('created_at', sinceXd).order('id'))
    if (salesErr) throw new Error('Deliverable data: pos_sales read failed: ' + salesErr.message)
    if (!data || data.length === 0) {
      return { rows: [], valueLabel: 'Sales revenue', subject, metric, emptyReason: 'No staff attribution recorded on sales yet.' }
    }
    const totals: Record<string, { rev: number; count: number }> = {}
    for (const s of data) {
      const name = String(s.served_by ?? 'Unknown')
      if (!totals[name]) totals[name] = { rev: 0, count: 0 }
      totals[name].rev += Number(s.total_amount ?? 0)
      totals[name].count += 1
    }
    const isCount = metric === 'count'
    const rows = Object.entries(totals)
      .sort((a, b) => asc
        ? (isCount ? a[1].count - b[1].count : a[1].rev - b[1].rev)
        : (isCount ? b[1].count - a[1].count : b[1].rev - a[1].rev))
      .slice(0, 10)
      .map(([name, t]) => ({ label: name, value: isCount ? t.count : t.rev, sub: t.count + ' sale' + (t.count !== 1 ? 's' : '') }))
    return { rows, valueLabel: isCount ? 'Transactions' : 'Sales revenue', subject, metric }
  }

  // ── days ───────────────────────────────────────────────────────────────────
  if (subject === 'days') {
    const tz = await resolveBusinessTimezone(businessId)
    const { data, error: salesErr } = await allRows(supabaseAdmin
      .from('pos_sales')
      .select('total_amount, created_at')
      .eq('business_id', businessId)
      .eq('status', 'completed')
      .gte('created_at', sinceXd).order('id'))
    if (salesErr) throw new Error('Deliverable data: pos_sales read failed: ' + salesErr.message)
    if (!data || data.length === 0) {
      return { rows: [], valueLabel: 'Avg revenue/day', subject, metric, emptyReason: 'No sales data for the last ' + timeframe_days + ' days.' }
    }
    const DOW = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
    // Normalize by distinct date count so 6 Fridays vs 5 Sundays doesn't skew the ranking
    const buckets: Record<number, { rev: number; count: number; dates: Set<string> }> = {}
    for (const s of data) {
      const dow = toAESTWallClock(s.created_at, tz).getUTCDay()
      const dateStr = businessToday(tz, new Date(s.created_at))
      if (!buckets[dow]) buckets[dow] = { rev: 0, count: 0, dates: new Set() }
      buckets[dow].rev += Number(s.total_amount ?? 0)
      buckets[dow].count += 1
      buckets[dow].dates.add(dateStr)
    }
    const isCount = metric === 'count'
    const rows = Object.entries(buckets)
      .map(([d, v]) => {
        const numDays = v.dates.size
        return {
          label: DOW[Number(d)],
          value: isCount ? v.count / numDays : v.rev / numDays,
          sub: numDays + (numDays === 1 ? ' day' : ' days') + ' in period · ' + v.count + ' tx',
        }
      })
      .sort((a, b) => asc ? a.value - b.value : b.value - a.value)
    return { rows, valueLabel: isCount ? 'Avg tx/day' : 'Avg revenue/day', subject, metric }
  }

  // ── hours ──────────────────────────────────────────────────────────────────
  if (subject === 'hours') {
    const tz = await resolveBusinessTimezone(businessId)
    const { data, error: salesErr } = await allRows(supabaseAdmin
      .from('pos_sales')
      .select('total_amount, created_at')
      .eq('business_id', businessId)
      .eq('status', 'completed')
      .gte('created_at', sinceXd).order('id'))
    if (salesErr) throw new Error('Deliverable data: pos_sales read failed: ' + salesErr.message)
    if (!data || data.length === 0) {
      return { rows: [], valueLabel: 'Avg revenue/day', subject, metric, emptyReason: 'No sales data for the last ' + timeframe_days + ' days.' }
    }
    // Normalize each hour by the number of distinct dates that had sales at that hour
    const buckets: Record<number, { rev: number; count: number; dates: Set<string> }> = {}
    for (const s of data) {
      const hour = hourOfDayAEST(s.created_at, tz)
      const dateStr = businessToday(tz, new Date(s.created_at))
      if (!buckets[hour]) buckets[hour] = { rev: 0, count: 0, dates: new Set() }
      buckets[hour].rev += Number(s.total_amount ?? 0)
      buckets[hour].count += 1
      buckets[hour].dates.add(dateStr)
    }
    const isCount = metric === 'count' || metric === 'none'
    const rows = Object.entries(buckets)
      .map(([h, v]) => {
        const numDays = v.dates.size
        const hr = Number(h)
        const label = (hr % 12 || 12) + (hr < 12 ? 'am' : 'pm')
        return {
          label,
          value: isCount ? v.count / numDays : v.rev / numDays,
          sub: v.count + ' tx total',
        }
      })
      .sort((a, b) => asc ? a.value - b.value : b.value - a.value)
    return { rows, valueLabel: isCount ? 'Avg tx/day' : 'Avg revenue/day', subject, metric }
  }

  // ── categories ─────────────────────────────────────────────────────────────
  if (subject === 'categories') {
    const { data } = await allRows(supabaseAdmin
      .from('pos_sale_items')
      .select('product_name, line_total, pos_products(pos_categories(name))')
      .eq('business_id', businessId)
      .gte('created_at', sinceXd).order('id'))
    if (!data || data.length === 0) {
      return { rows: [], valueLabel: 'Revenue', subject, metric, emptyReason: 'No category data found.' }
    }
    const totals: Record<string, number> = {}
    for (const item of data) {
      const prod = item.pos_products as { pos_categories?: { name?: string } | null } | null
      const catName = prod?.pos_categories?.name ?? 'Uncategorised'
      totals[catName] = (totals[catName] ?? 0) + Number(item.line_total ?? 0)
    }
    const rows = Object.entries(totals)
      .sort((a, b) => asc ? a[1] - b[1] : b[1] - a[1])
      .slice(0, 10)
      .map(([name, v]) => ({ label: name, value: v }))
    return { rows, valueLabel: 'Revenue', subject, metric }
  }

  // ── payment_methods ────────────────────────────────────────────────────────
  {
    const { data, error: salesErr } = await allRows(supabaseAdmin
      .from('pos_sales')
      .select('payment_method, total_amount')
      .eq('business_id', businessId)
      .eq('status', 'completed')
      .not('payment_method', 'is', null)
      .gte('created_at', sinceXd).order('id'))
    if (salesErr) throw new Error('Deliverable data: pos_sales read failed: ' + salesErr.message)
    if (!data || data.length === 0) {
      return { rows: [], valueLabel: 'Revenue', subject: 'payment_methods', metric, emptyReason: 'No payment method data recorded.' }
    }
    const totals: Record<string, number> = {}
    for (const s of data) {
      const method = String(s.payment_method ?? 'Unknown')
      totals[method] = (totals[method] ?? 0) + Number(s.total_amount ?? 0)
    }
    const rows = Object.entries(totals)
      .sort((a, b) => asc ? a[1] - b[1] : b[1] - a[1])
      .map(([name, v]) => ({ label: name.charAt(0).toUpperCase() + name.slice(1), value: v }))
    return { rows, valueLabel: 'Revenue', subject: 'payment_methods', metric }
  }
}

// ─── Kind classifier (kept for gating / fallback) ─────────────────────────────
export function classifyDeliverableKind(message: string): DeliverableKind | null {
  const m = message.toLowerCase()
  if (/\b(show me|build|create|give me|dashboard|overview chart|visuali[sz]e)\b/.test(m)) return 'dashboard'
  if (/\b(compare|vs|versus|side.by.side|against|benchmark)\b/.test(m)) return 'comparison'
  if (/\b(rank|top \d+|best|worst|highest|lowest|list of)\b/.test(m)) return 'ranked_list'
  if (/\b(scorecard|kpi|performance card|how (am|are) (i|we) (doing|performing))\b/.test(m)) return 'scorecard'
  if (/\b(trend|over time|week by week|month by month|growth rate)\b/.test(m)) return 'trend'
  if (/\b(what'?s?|what is|how much|how many)\b.{0,40}\b(revenue|sales|transactions?|ticket|average|today)\b/.test(m)) return 'single_answer'
  return null
}

// ─── Dashboard data fetcher ────────────────────────────────────────────────────
// OUTPUT-URGENT-1 ITEM 2 (GROUNDING-TEETH) — every figure here is computed from real completed
// sales. Revenue totals come from the canonical getRevenueForRange() (status='completed', AEST
// boundaries); the per-day series behind the sparklines is the same rows bucketed by business day;
// comparison baselines are real prior periods, never a multiple of the current one. A failed read
// THROWS (RULE 7) — it is never rendered as $0.00.
export interface DailyPoint { date: string; revenue: number; tx: number }

// BRAIN-8 — exported (unchanged) so the artifact data ledger reads the SAME figures, not a second copy.
export async function fetchDashboardData(businessId: string) {
  const today = businessToday()
  const d7 = addDaysYmd(today, -6)
  const d30 = addDaysYmd(today, -29)

  const [week, month, prevWeek, prevMonth, txn7, saleItems, lowStockResult] = await Promise.all([
    getRevenueForRange(businessId, d7, today),
    getRevenueForRange(businessId, d30, today),
    getRevenueForRange(businessId, addDaysYmd(today, -13), addDaysYmd(today, -7)),
    getRevenueForRange(businessId, addDaysYmd(today, -59), addDaysYmd(today, -30)),
    allRows(supabaseAdmin.from('pos_sales').select('total_amount, created_at').eq('business_id', businessId).eq('status', 'completed').gte('created_at', toAESTStart(d7)).lte('created_at', toAESTEnd(today)).order('id')),
    allRows(supabaseAdmin.from('pos_sale_items').select('product_name, quantity, unit_price').eq('business_id', businessId).gte('created_at', toAESTStart(d7)).order('id')),
    allRows(supabaseAdmin.from('pos_outlet_inventory').select('items_on_hand, pos_products!inner(id)').eq('business_id', businessId).not('pos_products.track_stock', 'is', false).not('pos_products.track_inventory', 'is', false).lt('items_on_hand', 5).gt('items_on_hand', -1).order('id')),
  ])
  if (txn7.error) throw new Error('Deliverable data: pos_sales read failed: ' + txn7.error.message)
  if (saleItems.error) throw new Error('Deliverable data: pos_sale_items read failed: ' + saleItems.error.message)
  if (lowStockResult.error) throw new Error('Deliverable data: stock read failed: ' + lowStockResult.error.message)
  const txn7Data = txn7.data ?? []
  const itemsData = saleItems.data ?? []
  const lowStockData = lowStockResult.data ?? []

  const rev7 = week.revenue
  const rev30 = month.revenue

  // Seven real business days, oldest first, zero-filled only where the day truly had no sales.
  const daily: DailyPoint[] = []
  for (let i = 6; i >= 0; i--) daily.push({ date: addDaysYmd(today, -i), revenue: 0, tx: 0 })
  const byDay: Record<string, number> = {}
  for (const t of txn7Data) {
    const at = (t as { created_at?: string }).created_at
    if (!at) continue
    const day = businessNow(null, new Date(at)).date
    const amt = Number((t as { total_amount?: number }).total_amount || 0)
    byDay[day] = (byDay[day] || 0) + amt
    const pt = daily.find(p => p.date === day)
    if (pt) { pt.revenue += amt; pt.tx += 1 }
  }

  const prodTotals: Record<string, number> = {}
  for (const item of itemsData) {
    const name = String((item as { product_name?: string }).product_name ?? 'Unknown')
    prodTotals[name] = (prodTotals[name] || 0) + Number((item as { quantity?: number }).quantity || 1) * Number((item as { unit_price?: number }).unit_price || 0)
  }
  const topProducts = Object.entries(prodTotals).sort((a, b) => b[1] - a[1]).slice(0, 5)
  const lowStock = lowStockData.length

  return {
    rev7, rev30, byDay, topProducts, lowStock, txCount7: week.transaction_count,
    daily,
    // Real prior periods (same canonical helper, same rule) — null-free: a $0 prior is a real $0,
    // and the renderer says "no baseline" instead of dividing by it.
    revPrev7: prevWeek.revenue,
    revPrev30: prevMonth.revenue,
  }
}

// ─── Single-answer data fetcher ───────────────────────────────────────────────
async function fetchSingleAnswer(businessId: string, intent: DeliverableIntent): Promise<{ answer: string; label: string; sub: string }> {
  const since = new Date(Date.now() - intent.timeframe_days * 86400000).toISOString()
  const { data: sales, error: salesErr } = await allRows(supabaseAdmin
    .from('pos_sales')
    .select('total_amount')
    .eq('business_id', businessId)
    .eq('status', 'completed')
    .gte('created_at', since).order('id'))
  if (salesErr) throw new Error('Deliverable data: pos_sales read failed: ' + salesErr.message)
  const arr = sales ?? []
  const totalRev = arr.reduce((s, r) => s + Number(r.total_amount ?? 0), 0)
  const count = arr.length
  if (intent.metric === 'avg_ticket') {
    const avg = count > 0 ? totalRev / count : 0
    return { answer: '$' + avg.toFixed(2), label: 'Average transaction value', sub: 'Based on ' + count + ' sales in last ' + intent.timeframe_days + ' days' }
  }
  if (intent.metric === 'count') {
    return { answer: String(count), label: 'Total transactions', sub: 'Last ' + intent.timeframe_days + ' days' }
  }
  return { answer: '$' + totalRev.toFixed(2), label: 'Total revenue', sub: 'Last ' + intent.timeframe_days + ' days' }
}

type DashboardData = Awaited<ReturnType<typeof fetchDashboardData>>

// BRAIN-8 P2 — THE LEGACY VIEWS IN THE ARTIFACT DESIGN SYSTEM. The founder: these "look really bad like a
// 3rd grade ai". Every generator below starts its <style> with SHARED_CSS, so the new look is applied
// HERE, once, as an override layer — the generators, their data, their scripts (sort, filter, tooltip,
// CSV download) and every figure they print are untouched (RULE 0). Inline styles are re-coloured by
// attribute selector + !important (a stylesheet !important beats a non-important inline style).
// Palette = src/lib/artifacts/design/tokens.ts `aria` (forest #2D5240, sage #7FB897; Fraunces italic for
// titles and totals, Inter body); every text/background pair below clears WCAG AA (tested).
// @import must be the FIRST rule of a stylesheet, so the font import leads SHARED_CSS and the overrides trail it.
export const LEGACY_FONT_IMPORT = "@import url('https://fonts.googleapis.com/css2?family=Fraunces:ital,opsz,wght@0,9..144,400..700;1,9..144,400..700&family=Inter:wght@400;500;600;700&display=swap');\n"
export const LEGACY_THEME_CSS = `
html{-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{background:#FBFAF6!important;color:#17231C!important;font-family:Inter,Outfit,system-ui,-apple-system,'Segoe UI',Roboto,Arial,sans-serif!important;padding:26px 24px!important;font-feature-settings:"tnum" 1;-webkit-font-smoothing:antialiased}
.card{background:#FFFFFF!important;border:1px solid #E3E9E3!important;border-radius:14px!important;box-shadow:0 1px 2px rgba(16,24,40,.05)}
.grid .card{border-top:3px solid #7FB897!important}
.label{color:#4A5A50!important;font-size:10.5px!important;font-weight:600;letter-spacing:.09em!important}
.val{color:#2D5240!important;font-family:Fraunces,Georgia,'Times New Roman',serif!important;font-weight:600!important;font-size:30px!important}
th{color:#4A5A50!important;font-size:10.5px!important;text-transform:uppercase;letter-spacing:.08em;border-bottom:1.5px solid #2D5240!important}
td{border-top:1px solid #E3E9E3!important;color:#17231C}
tr:nth-child(even) td{background:#F6F8F4}
[style*="color:#f0f0f5"]{color:#17231C!important}
[style*="color:#7FB897"]{color:#2D5240!important}
[style*="color:rgba(255,255,255,0.3"],[style*="color:rgba(255,255,255,0.4"]{color:#4A5A50!important}
[style*="color:rgba(255,255,255,0.2)"]{color:#5B6B61!important}
[style*="color:#BA7517"]{color:#8A4B08!important}
[style*="background:#7FB897"]{background:#2D5240!important}
[style*="background:#111916"],[style*="background:rgba(255,255,255,0.04)"]{background:#F1F4EF!important}
[style*="background:rgba(127,184,151"]{background:rgba(45,82,64,.07)!important}
[style*="border:1px solid rgba(255,255,255"],[style*="border:1px solid rgba(127,184,151"]{border-color:#D9E2DA!important}
[style*="Cormorant"]{font-family:Fraunces,Georgia,'Times New Roman',serif!important;font-weight:600!important;color:#2D5240!important}
body>div[style*="Cormorant"]:first-of-type,body>div[style*="font-size:20px"][style*="Cormorant"]{font-size:30px!important;letter-spacing:-.01em;margin-bottom:18px!important}
.filter-btn,.sort-btn{background:#FFFFFF!important;color:#4A5A50!important;border:1px solid #D9E2DA!important}
.filter-btn.active,.sort-btn.active{background:rgba(45,82,64,.08)!important;color:#2D5240!important;border-color:#2D5240!important}
button{font-family:inherit!important}
.card[style*="rgba(186,117,23"]{border-color:#E8D3BD!important;border-left:4px solid #8A4B08!important}
.tooltip{background:#17231C!important;color:#FFFFFF!important;border-color:#17231C!important}
@media print{body{padding:0!important}.card{box-shadow:none;break-inside:avoid}}`

// ─── Shared CSS ───────────────────────────────────────────────────────────────
const SHARED_CSS = LEGACY_FONT_IMPORT + `*{box-sizing:border-box;margin:0;padding:0}
body{background:#0a0f0d;color:#f0f0f5;font-family:'Outfit',Inter,system-ui,sans-serif;padding:20px}
.card{background:#111916;border:1px solid rgba(127,184,151,0.12);border-radius:12px;padding:18px;margin-bottom:14px}
.label{font-size:10px;color:rgba(255,255,255,0.38);text-transform:uppercase;letter-spacing:.06em;margin-bottom:6px}
.val{font-size:26px;font-weight:700;color:#7FB897;font-family:'Cormorant',Georgia,serif;font-style:italic;line-height:1.1}
.grid{display:grid;grid-template-columns:1fr 1fr 1fr;gap:12px;margin-bottom:14px}
table{width:100%;border-collapse:collapse}
th{font-size:11px;color:rgba(255,255,255,0.38);text-align:left;padding:7px 6px;border-bottom:1px solid rgba(255,255,255,0.07);cursor:pointer;user-select:none}
th:hover{color:#7FB897}
td{padding:7px 6px;font-size:13px;border-top:1px solid rgba(255,255,255,0.05)}
.filter-btn{padding:5px 12px;border-radius:7px;border:1px solid rgba(255,255,255,0.12);background:transparent;color:rgba(255,255,255,0.45);font-size:11px;cursor:pointer;font-family:inherit}
.filter-btn.active{background:rgba(127,184,151,0.14);border-color:#7FB897;color:#7FB897}
.tooltip{position:fixed;background:#0c1411;border:1px solid rgba(127,184,151,0.25);border-radius:7px;padding:5px 10px;font-size:12px;color:#f0f0f5;pointer-events:none;display:none;white-space:nowrap;z-index:100}
.bar-wrap{position:relative}`
  // BRAIN-8 P2 — the design-system layer, after the original rules so it wins.
  + LEGACY_THEME_CSS

// ─── HTML generators ──────────────────────────────────────────────────────────

function generateDashboardHTML(data: DashboardData, title: string): string {
  const byDayJson = JSON.stringify(data.byDay)
  const topProdsJson = JSON.stringify(data.topProducts)
  const date = new Date().toLocaleDateString('en-AU')

  return '<!DOCTYPE html><html><head><meta charset="utf-8">'
    + '<style>' + SHARED_CSS + '</style>'
    + '<script>'
    + 'const RAW_BY_DAY=' + byDayJson + ';'
    + 'const RAW_PRODS=' + topProdsJson + ';'
    + 'const REV7=' + data.rev7.toFixed(2) + ';'
    + 'const REV30=' + data.rev30.toFixed(2) + ';'
    + 'const TX7=' + data.txCount7 + ';'
    + 'const LOW_STOCK=' + data.lowStock + ';'
    + 'let sortCol=1,sortAsc=false;'
    + 'function render(){'
    + '  const days=Object.entries(RAW_BY_DAY).sort();'
    + '  const maxR=Math.max(...days.map(([,v])=>v),1);'
    + '  const barsHtml=days.map(([d,r])=>{'
    + '    const pct=(r/maxR*100).toFixed(1);'
    + '    const lbl=new Date(d).toLocaleDateString("en-AU",{weekday:"short"});'
    + '    return \'<div style="display:flex;flex-direction:column;align-items:center;gap:4px;flex:1">\''
    + '      +\'<div style="height:80px;width:100%;display:flex;align-items:flex-end;justify-content:center">\''
    + '      +\'<div class="bar-wrap" style="width:72%;height:\'+pct+\'%;min-height:4px" onmouseenter="showTip(event,\\\'$\\\'+\'+r+\'.toFixed(2))" onmouseleave="hideTip()">\''
    + '      +\'<div style="width:100%;height:100%;background:#7FB897;border-radius:4px 4px 0 0;opacity:0.9"></div></div></div>\''
    + '      +\'<div style="font-size:10px;color:rgba(255,255,255,0.38)">\'+lbl+\'</div>\''
    + '      +\'</div>\';'
    + '  }).join("");'
    + '  document.getElementById("chart").innerHTML=barsHtml;'
    + '  let prods=[...RAW_PRODS];'
    + '  if(sortCol===0)prods.sort((a,b)=>sortAsc?a[0].localeCompare(b[0]):b[0].localeCompare(a[0]));'
    + '  else prods.sort((a,b)=>sortAsc?a[1]-b[1]:b[1]-a[1]);'
    + '  document.getElementById("tbody").innerHTML=prods.map(([n,r])=>\'<tr><td style="color:#f0f0f5">\'+n+\'</td><td style="text-align:right;color:#7FB897;font-family:Cormorant,Georgia,serif;font-style:italic;font-size:16px">$\'+r.toFixed(2)+\'</td></tr>\').join("");'
    + '}'
    + 'function showTip(e,txt){const t=document.getElementById("tooltip");t.textContent=txt;t.style.display="block";t.style.left=(e.clientX+10)+"px";t.style.top=(e.clientY-20)+"px";}'
    + 'function hideTip(){document.getElementById("tooltip").style.display="none";}'
    + 'function sortBy(c){if(sortCol===c)sortAsc=!sortAsc;else{sortCol=c;sortAsc=c===0;}render();}'
    + 'function dlCSV(){const rows=[["Product","Revenue"],...RAW_PRODS.map(([n,r])=>[n,"$"+r.toFixed(2)])];const csv=rows.map(r=>r.map(v=>\'"\'+v+\'"\').join(",")).join("\\n");const a=document.createElement("a");a.href=URL.createObjectURL(new Blob([csv],{type:"text/csv"}));a.download="top-products.csv";a.click();}'
    + 'window.onload=render;'
    + '</script>'
    + '</head><body>'
    + '<div id="tooltip" class="tooltip"></div>'
    + '<div style="font-family:Cormorant,Georgia,serif;font-style:italic;font-size:20px;color:#f0f0f5;margin-bottom:14px">' + title + '</div>'
    + '<div class="grid">'
    + '<div class="card"><div class="label">7-day revenue</div><div class="val">$' + data.rev7.toFixed(2) + '</div></div>'
    + '<div class="card"><div class="label">30-day revenue</div><div class="val">$' + data.rev30.toFixed(2) + '</div></div>'
    + '<div class="card"><div class="label">Transactions (7d)</div><div class="val">' + data.txCount7 + '</div></div>'
    + '</div>'
    + '<div class="card"><div class="label" style="margin-bottom:12px">Revenue by day</div>'
    + '<div id="chart" style="display:flex;align-items:flex-end;height:100px;gap:4px"></div></div>'
    + '<div class="card">'
    + '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px">'
    + '<div class="label">Top products (7d)</div>'
    + '<button onclick="dlCSV()" style="font-size:10px;padding:4px 10px;border-radius:6px;border:1px solid rgba(127,184,151,0.3);background:rgba(127,184,151,0.08);color:#7FB897;cursor:pointer;font-family:inherit">Download CSV</button>'
    + '</div>'
    + '<table>'
    + '<tr><th onclick="sortBy(0)">Product ↕</th><th onclick="sortBy(1)" style="text-align:right">Revenue ↕</th></tr>'
    + '<tbody id="tbody"></tbody></table></div>'
    + (data.lowStock > 0 ? '<div class="card" style="border-color:rgba(186,117,23,0.35)"><div class="label" style="color:#BA7517">Low stock alert</div><div style="font-size:14px;color:#f0f0f5;margin-top:6px">' + data.lowStock + ' item' + (data.lowStock > 1 ? 's' : '') + ' with fewer than 5 units in stock</div></div>' : '')
    + '<div style="font-size:10px;color:rgba(255,255,255,0.2);margin-top:10px;text-align:right">Generated by Aria OS · ' + date + '</div>'
    + '</body></html>'
}

function subjectLabel(subject: RankSubject): string {
  switch (subject) {
    case 'customers':       return 'customers by spend'
    case 'products':        return 'products by revenue'
    case 'staff':           return 'staff by sales'
    case 'days':            return 'days by revenue'
    case 'hours':           return 'hours by activity'
    case 'categories':      return 'categories by revenue'
    case 'payment_methods': return 'payment methods'
  }
}

function generateRankedListHTML(ranked: RankedData, title: string): string {
  const date = new Date().toLocaleDateString('en-AU')
  const { rows, valueLabel, subject, metric, emptyReason } = ranked

  if (rows.length === 0) {
    return '<!DOCTYPE html><html><head><meta charset="utf-8"><style>' + SHARED_CSS + '</style></head><body>'
      + '<div style="font-family:Cormorant,Georgia,serif;font-style:italic;font-size:20px;color:#f0f0f5;margin-bottom:14px">' + title + '</div>'
      + '<div class="card" style="text-align:center;padding:32px">'
      + '<div style="font-size:14px;color:rgba(255,255,255,0.45);line-height:1.6">' + (emptyReason ?? 'No data available for ' + subjectLabel(subject) + '.') + '</div>'
      + '</div>'
      + '<div style="font-size:10px;color:rgba(255,255,255,0.2);margin-top:10px;text-align:right">Generated by Aria OS · ' + date + '</div>'
      + '</body></html>'
  }

  const rowsJson = JSON.stringify(rows)
  const fmtExpr = metric === 'margin_pct'
    ? 'item.value.toFixed(1)+"%"'
    : (metric === 'units' || metric === 'count')
    ? 'item.value.toFixed(0)'
    : '"$"+item.value.toFixed(2)'

  return '<!DOCTYPE html><html><head><meta charset="utf-8">'
    + '<style>' + SHARED_CSS
    + '.row{display:flex;align-items:center;gap:12px;padding:12px 0;border-bottom:1px solid rgba(255,255,255,0.06);cursor:pointer}'
    + '.row:hover{background:rgba(127,184,151,0.04);border-radius:8px;padding:12px 8px;margin:0 -8px}'
    + '.row.selected{background:rgba(127,184,151,0.08);border-radius:8px;padding:12px 8px;margin:0 -8px}'
    + '.sort-btn{padding:5px 12px;border-radius:7px;border:1px solid rgba(255,255,255,0.1);background:transparent;color:rgba(255,255,255,0.4);font-size:11px;cursor:pointer;font-family:inherit}'
    + '.sort-btn.active{color:#7FB897;border-color:#7FB897;background:rgba(127,184,151,0.08)}'
    + '</style>'
    + '<script>'
    + 'const RAW=' + rowsJson + ';'
    + 'let sortMode="value",selected=-1;'
    + 'function render(){'
    + '  let items=[...RAW];'
    + '  if(sortMode==="value")items.sort((a,b)=>b.value-a.value);'
    + '  else items.sort((a,b)=>a.label.localeCompare(b.label));'
    + '  const topVal=items[0]?.value||1;'
    + '  const medals=["rgba(127,184,151,1)","rgba(127,184,151,0.65)","rgba(127,184,151,0.4)"];'
    + '  document.getElementById("list").innerHTML=items.map((item,i)=>{'
    + '    const fmt=' + fmtExpr + ';'
    + '    return \'<div class="row\'+(selected===i?" selected":"")+\'" onclick="sel(\'+i+\')">\''
    + '      +\'<div style="width:28px;height:28px;border-radius:9px;background:\'+(medals[i]||"rgba(127,184,151,0.12)")+\';display:flex;align-items:center;justify-content:center;font-size:12px;font-weight:700;color:\'+(i<3?"#0a0f0d":"rgba(255,255,255,0.45)")+\';flex-shrink:0">\'+(i+1)+\'</div>\''
    + '      +\'<div style="flex:1;min-width:0">\''
    + '      +\'<div style="font-size:14px;color:#f0f0f5;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">\'+item.label+\'</div>\''
    + '      +(item.sub?\'<div style="font-size:11px;color:rgba(255,255,255,0.35);margin-top:2px">\'+item.sub+\'</div>\':"")'
    + '      +\'<div style="margin-top:5px;height:3px;border-radius:2px;background:rgba(127,184,151,0.12);overflow:hidden"><div style="height:100%;width:\'+(item.value/topVal*100).toFixed(0)+\'%;background:rgba(127,184,151,0.5);border-radius:2px"></div></div>\''
    + '      +\'</div>\''
    + '      +\'<div style="font-size:18px;font-weight:700;color:#7FB897;font-family:Cormorant,Georgia,serif;font-style:italic;flex-shrink:0">\'+fmt+\'</div>\''
    + '      +\'</div>\''
    + '  }).join("");'
    + '  ["value","label"].forEach(m=>{const b=document.getElementById("s_"+m);if(b)b.className="sort-btn"+(sortMode===m?" active":"");});'
    + '}'
    + 'function setSort(m){sortMode=m;render();}'
    + 'function sel(i){selected=selected===i?-1:i;render();}'
    + 'function dlCSV(){const rows=[["Rank","Name","' + valueLabel + '"],...RAW.map((r,i)=>[i+1,r.label,r.value])];const csv=rows.map(r=>r.map(v=>\'"\'+v+\'"\').join(",")).join("\\n");const a=document.createElement("a");a.href=URL.createObjectURL(new Blob([csv],{type:"text/csv"}));a.download="ranked-' + subject + '.csv";a.click();}'
    + 'window.onload=render;'
    + '</script>'
    + '</head><body>'
    + '<div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:14px">'
    + '<div style="font-family:Cormorant,Georgia,serif;font-style:italic;font-size:20px;color:#f0f0f5">' + title + '</div>'
    + '<button onclick="dlCSV()" style="font-size:10px;padding:4px 10px;border-radius:6px;border:1px solid rgba(127,184,151,0.3);background:rgba(127,184,151,0.08);color:#7FB897;cursor:pointer;font-family:inherit">CSV</button>'
    + '</div>'
    + '<div style="display:flex;gap:7px;margin-bottom:14px">'
    + '<button id="s_value" class="sort-btn" onclick="setSort(\'value\')">By ' + valueLabel + '</button>'
    + '<button id="s_label" class="sort-btn" onclick="setSort(\'label\')">By Name</button>'
    + '</div>'
    + '<div class="card" style="padding:14px 18px"><div id="list"></div></div>'
    + '<div style="font-size:10px;color:rgba(255,255,255,0.2);margin-top:10px;text-align:right">Generated by Aria OS · ' + date + '</div>'
    + '</body></html>'
}

function generateSingleAnswerHTML(answer: string, label: string, sub: string, title: string): string {
  const date = new Date().toLocaleDateString('en-AU')
  return '<!DOCTYPE html><html><head><meta charset="utf-8"><style>' + SHARED_CSS + '</style></head><body>'
    + '<div style="font-family:Cormorant,Georgia,serif;font-style:italic;font-size:20px;color:#f0f0f5;margin-bottom:14px">' + title + '</div>'
    + '<div class="card" style="text-align:center;padding:40px 20px">'
    + '<div style="font-size:11px;color:rgba(255,255,255,0.38);text-transform:uppercase;letter-spacing:.08em;margin-bottom:14px">' + label + '</div>'
    + '<div style="font-size:52px;font-weight:700;color:#7FB897;font-family:Cormorant,Georgia,serif;font-style:italic;line-height:1.1">' + answer + '</div>'
    + (sub ? '<div style="font-size:13px;color:rgba(255,255,255,0.4);margin-top:14px">' + sub + '</div>' : '')
    + '</div>'
    + '<div style="font-size:10px;color:rgba(255,255,255,0.2);margin-top:10px;text-align:right">Generated by Aria OS · ' + date + '</div>'
    + '</body></html>'
}

function generateScorecardHTML(data: DashboardData, title: string): string {
  const avgTx = data.txCount7 > 0 ? data.rev7 / data.txCount7 : 0
  // OUTPUT-URGENT-1 ITEM 2 — sparklines are the seven REAL business days (data.daily), never a
  // multiple of the headline figure. Avg ticket is plotted only on days that had a sale. Low stock
  // has no recorded history, so it gets no sparkline at all rather than an invented one.
  const revSpark = data.daily.map(p => Number(p.revenue.toFixed(2)))
  const txSpark = data.daily.map(p => p.tx)
  const ticketSpark = data.daily.filter(p => p.tx > 0).map(p => Number((p.revenue / p.tx).toFixed(2)))
  const metrics = [
    { label: 'Revenue (7d)', value: '$' + data.rev7.toFixed(2), status: data.rev7 > 0 ? 'OK' : '—', color: '#7FB897', sparkData: JSON.stringify(revSpark) },
    { label: 'Transactions', value: String(data.txCount7), status: data.txCount7 > 0 ? 'OK' : '—', color: '#7FB897', sparkData: JSON.stringify(txSpark) },
    { label: 'Avg ticket', value: data.txCount7 > 0 ? '$' + avgTx.toFixed(2) : 'Unknown', status: data.txCount7 === 0 ? '—' : avgTx > 15 ? 'OK' : 'Low', color: data.txCount7 === 0 || avgTx > 15 ? '#7FB897' : '#BA7517', sparkData: JSON.stringify(ticketSpark) },
    { label: 'Low stock items', value: String(data.lowStock), status: data.lowStock === 0 ? 'OK' : 'Alert', color: data.lowStock === 0 ? '#7FB897' : '#BA7517', sparkData: JSON.stringify([]) },
  ]
  const cards = metrics.map((m, idx) =>
    '<div id="card' + idx + '" style="background:#111916;border:1px solid rgba(127,184,151,0.12);border-radius:12px;padding:18px;cursor:pointer" onclick="toggleCard(' + idx + ')">'
    + '<div style="display:flex;justify-content:space-between;align-items:flex-start">'
    + '<div><div style="font-size:10px;color:rgba(255,255,255,0.38);text-transform:uppercase;letter-spacing:.06em;margin-bottom:6px">' + m.label + '</div>'
    + '<div style="font-size:26px;font-weight:700;color:' + m.color + ';font-family:Cormorant,Georgia,serif;font-style:italic;line-height:1.1">' + m.value + '</div></div>'
    + '<div style="font-size:11px;font-weight:600;color:' + m.color + ';margin-top:2px">' + m.status + '</div>'
    + '</div>'
    + '<div id="spark' + idx + '" style="display:none;margin-top:10px">'
    + '<svg width="100%" height="32" viewBox="0 0 100 32"><polyline id="sline' + idx + '" points="" fill="none" stroke="' + m.color + '" stroke-width="1.5" stroke-opacity="0.7"/></svg>'
    + '</div>'
    + '</div>'
  ).join('')
  const sparkData = metrics.map(m => m.sparkData).join(',')

  return '<!DOCTYPE html><html><head><meta charset="utf-8">'
    + '<style>' + SHARED_CSS + '</style>'
    + '<script>'
    + 'const SPARKS=[' + sparkData + '];'
    + 'const expanded=[false,false,false,false];'
    + 'function toggleCard(i){'
    + '  expanded[i]=!expanded[i];'
    + '  const s=document.getElementById("spark"+i);'
    + '  s.style.display=expanded[i]?"block":"none";'
    + '  if(expanded[i]){'
    + '    const d=SPARKS[i];'
    + '    if(!d||d.length<2){s.innerHTML=\'<div style="font-size:11px;color:rgba(255,255,255,0.35)">No daily history recorded for this figure.</div>\';return;}'
    + '    const mx=Math.max(...d),mn=Math.min(...d);'
    + '    const pts=d.map((v,j)=>(j*(100/(d.length-1))).toFixed(1)+","+(32-(v-mn)/(mx-mn+0.01)*28).toFixed(1)).join(" ");'
    + '    document.getElementById("sline"+i).setAttribute("points",pts);'
    + '  }'
    + '}'
    + 'function shareOutput(){window.parent.postMessage({type:"aria_share"},"*");}'
    + '</script>'
    + '</head><body>'
    + '<div style="font-family:Cormorant,Georgia,serif;font-style:italic;font-size:20px;color:#f0f0f5;margin-bottom:14px;display:flex;justify-content:space-between;align-items:center">'
    + title
    + '<button onclick="shareOutput()" style="font-size:10px;padding:4px 10px;border-radius:6px;border:1px solid rgba(255,255,255,0.12);background:rgba(255,255,255,0.04);color:rgba(255,255,255,0.4);cursor:pointer;font-family:Outfit,Inter,sans-serif">Share</button>'
    + '</div>'
    + '<div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">' + cards + '</div>'
    + '<div style="font-size:10px;color:rgba(255,255,255,0.2);margin-top:10px;text-align:right">Click a card to expand sparkline · Aria OS · ' + new Date().toLocaleDateString('en-AU') + '</div>'
    + '</body></html>'
}

function generateComparisonHTML(data: DashboardData, title: string): string {
  // OUTPUT-URGENT-1 ITEM 2 — every baseline is a real, computed figure: the average week of the
  // last 30 days (30-day revenue × 7/30), the real previous 7 days, and the real previous 30 days.
  // No baseline (a $0 prior period) renders "No baseline", never "+0%".
  const weekly = data.rev7
  const avgWeek30 = data.rev30 * 7 / 30
  const date = new Date().toLocaleDateString('en-AU')

  return '<!DOCTYPE html><html><head><meta charset="utf-8">'
    + '<style>' + SHARED_CSS
    + '.col{background:#111916;border:1px solid rgba(127,184,151,0.12);border-radius:12px;padding:18px;flex:1}'
    + '.tog-btn{padding:5px 12px;border-radius:7px;border:1px solid rgba(255,255,255,0.1);background:transparent;color:rgba(255,255,255,0.4);font-size:11px;cursor:pointer;font-family:inherit}'
    + '.tog-btn.active{color:#7FB897;border-color:#7FB897;background:rgba(127,184,151,0.08)}'
    + '</style>'
    + '<script>'
    + 'const COMPS={'
    + '  "week_vs_avg":[' + weekly.toFixed(2) + ',' + avgWeek30.toFixed(2) + ',"Last 7 days","Avg week (last 30 days)"],'
    + '  "week_vs_last":[' + weekly.toFixed(2) + ',' + data.revPrev7.toFixed(2) + ',"Last 7 days","Previous 7 days"],'
    + '  "month_vs_last":[' + data.rev30.toFixed(2) + ',' + data.revPrev30.toFixed(2) + ',"Last 30 days","Previous 30 days"]'
    + '};'
    + 'let mode="week_vs_avg";'
    + 'function render(){'
    + '  const [a,b,la,lb]=COMPS[mode];'
    + '  const hasBase=b>0;'
    + '  const delta=hasBase?((a-b)/b*100).toFixed(1):null;'
    + '  const pos=!hasBase||Number(delta)>=0;'
    + '  document.getElementById("lv").textContent="$"+parseFloat(a).toFixed(2);'
    + '  document.getElementById("rv").textContent="$"+parseFloat(b).toFixed(2);'
    + '  document.getElementById("ll").textContent=la;'
    + '  document.getElementById("rl").textContent=lb;'
    + '  document.getElementById("delta").textContent=hasBase?((pos?"+":"")+delta+"%"):"No baseline";'
    + '  document.getElementById("delta").style.color=pos?"#7FB897":"#BA7517";'
    + '  document.getElementById("deltab").style.borderColor=pos?"rgba(127,184,151,0.3)":"rgba(186,117,23,0.3)";'
    + '  ["week_vs_avg","week_vs_last","month_vs_last"].forEach(m=>{const b=document.getElementById("t_"+m);if(b)b.className="tog-btn"+(mode===m?" active":"");});'
    + '}'
    + 'function setMode(m){mode=m;render();}'
    + 'window.onload=render;'
    + '</script>'
    + '</head><body>'
    + '<div style="font-family:Cormorant,Georgia,serif;font-style:italic;font-size:20px;color:#f0f0f5;margin-bottom:14px">' + title + '</div>'
    + '<div style="display:flex;gap:7px;margin-bottom:14px;flex-wrap:wrap">'
    + '<button id="t_week_vs_avg" class="tog-btn active" onclick="setMode(\'week_vs_avg\')">Week vs Avg</button>'
    + '<button id="t_week_vs_last" class="tog-btn" onclick="setMode(\'week_vs_last\')">Week vs Last</button>'
    + '<button id="t_month_vs_last" class="tog-btn" onclick="setMode(\'month_vs_last\')">Month vs Last</button>'
    + '</div>'
    + '<div style="display:flex;gap:12px;margin-bottom:12px">'
    + '<div class="col"><div class="label" id="ll">Last 7 days</div><div class="val" id="lv">$0</div></div>'
    + '<div class="col"><div class="label" id="rl">Avg week (last 30 days)</div><div class="val" id="rv">$0</div></div>'
    + '</div>'
    + '<div id="deltab" style="background:#111916;border:1px solid rgba(127,184,151,0.3);border-radius:12px;padding:20px;text-align:center">'
    + '<div style="font-size:11px;color:rgba(255,255,255,0.38);margin-bottom:6px;text-transform:uppercase;letter-spacing:.06em">Change</div>'
    + '<div id="delta" style="font-size:36px;font-weight:700;color:#7FB897;font-family:Cormorant,Georgia,serif;font-style:italic">—</div>'
    + '</div>'
    + '<div style="font-size:10px;color:rgba(255,255,255,0.2);margin-top:10px;text-align:right">Generated by Aria OS · ' + date + '</div>'
    + '</body></html>'
}

// ─── Main entry point ─────────────────────────────────────────────────────────
const VALID_KINDS: DeliverableKind[] = ['dashboard', 'comparison', 'ranked_list', 'scorecard', 'trend', 'single_answer']
const VALID_SUBJECTS: RankSubject[] = ['customers', 'products', 'staff', 'days', 'hours', 'categories', 'payment_methods']

export async function generateDeliverable(
  businessId: string,
  conversationId: string | null,
  taskPrompt: string,
  kind: DeliverableKind,
  _industry: string = 'retail',
): Promise<DeliverableResult> {
  const start = Date.now()
  const usage: DeliverableUsage = { input_tokens: 0, output_tokens: 0 }

  // Step 1: LLM intent extraction (primary path)
  const intent = await extractDeliverableIntent(taskPrompt, usage)

  // Step 2: Resolve kind, subject, metric, direction — LLM wins, regex fallback
  const resolvedKind: DeliverableKind = (intent?.deliverable && VALID_KINDS.includes(intent.deliverable as DeliverableKind))
    ? (intent.deliverable as DeliverableKind)
    : kind

  const resolvedSubject: RankSubject = (intent?.subject && VALID_SUBJECTS.includes(intent.subject as RankSubject))
    ? (intent.subject as RankSubject)
    : detectRankSubject(taskPrompt)

  const resolvedMetric: RankMetric = intent?.metric ?? 'revenue'
  const resolvedDirection: RankDirection = intent?.direction ?? 'top'
  const resolvedTimeframe: number = intent?.timeframe_days ?? 30

  // aria_task_outputs.output_kind CHECK only allows [dashboard, comparison, ranked_list, scorecard].
  // We render two richer kinds (single_answer, trend) — persist them under their nearest valid bucket
  // so they no longer fail the CHECK (single-answer KPI card → scorecard; trend chart → dashboard).
  // render_html holds the true visualisation; the returned result.kind keeps the real kind.
  const PERSIST_KIND: Record<DeliverableKind, 'dashboard' | 'comparison' | 'ranked_list' | 'scorecard'> = {
    dashboard: 'dashboard', comparison: 'comparison', ranked_list: 'ranked_list',
    scorecard: 'scorecard', single_answer: 'scorecard', trend: 'dashboard',
  }
  const persistedKind = PERSIST_KIND[resolvedKind] ?? 'dashboard'

  // OUTPUT-URGENT-1 ITEM 3 — the classifier said this is not a report: record the failure honestly
  // and produce no document.
  const outOfScope = deliverableOutOfScopeReason(intent)
  if (outOfScope) {
    const failedId = await saveFailedDeliverable(businessId, conversationId, taskPrompt, outOfScope, persistedKind, 'out_of_scope: ' + outOfScope)
    await logDeliverableCall(businessId, usage, start, false, 'deliverable/out_of_scope', outOfScope)
    throw new DeliverableFailedError(outOfScope, failedId)
  }

  // Step 3: Fetch data in parallel
  const needsRanked = resolvedKind === 'ranked_list'
  const needsSingle = resolvedKind === 'single_answer'
  const needsDash = !needsRanked && !needsSingle

  let dashData: Awaited<ReturnType<typeof fetchDashboardData>> | null
  let rankedData: Awaited<ReturnType<typeof fetchRankedData>> | null
  let singleData: Awaited<ReturnType<typeof fetchSingleAnswer>> | null
  try {
    ;[dashData, rankedData, singleData] = await Promise.all([
      needsDash ? fetchDashboardData(businessId) : Promise.resolve(null),
      needsRanked ? fetchRankedData(businessId, resolvedSubject, resolvedMetric, resolvedDirection, resolvedTimeframe) : Promise.resolve(null),
      needsSingle && intent ? fetchSingleAnswer(businessId, intent) : Promise.resolve(null),
    ])
  } catch (e) {
    // A failed read is a failed deliverable — never a document full of $0.00 (RULE 7).
    const reason = 'data_read_failed: ' + (e as Error).message
    const failedId = await saveFailedDeliverable(businessId, conversationId, taskPrompt, intent?.title ?? 'Could not read the figures', persistedKind, reason)
    await logDeliverableCall(businessId, usage, start, false, 'deliverable/' + resolvedKind + '/data_read_failed', reason)
    throw new DeliverableFailedError(reason, failedId)
  }

  // Step 4: Title — from intent if available, else Haiku call
  let resolvedTitle = intent?.title && intent.title.length > 2 ? intent.title : ''
  if (!resolvedTitle) {
    const titleRes = await client.messages.create({
      model: 'claude-haiku-4-5-20251001',
      // FIX-ROUND-6 P3 — 60 → 100 headroom; a title cut at the cap is not used (fallback title instead).
      max_tokens: 100,
      messages: [{ role: 'user', content: 'Write a short 4-6 word title for this deliverable. Task: "' + taskPrompt + '". Kind: ' + resolvedKind + '. Return only the title, no quotes.' }],
    })
    addUsage(usage, titleRes.usage)
    const titleText = titleRes.stop_reason === 'max_tokens' ? '' : titleRes.content.filter(b => b.type === 'text').map(b => (b as { text: string }).text).join('').trim()
    resolvedTitle = titleText || 'Business Overview'
  }

  // Step 5: Generate HTML
  let html = ''
  if (resolvedKind === 'ranked_list' && rankedData) {
    html = generateRankedListHTML(rankedData, resolvedTitle)
  } else if (resolvedKind === 'single_answer' && singleData) {
    html = generateSingleAnswerHTML(singleData.answer, singleData.label, singleData.sub, resolvedTitle)
  } else if ((resolvedKind === 'dashboard' || resolvedKind === 'trend') && dashData) {
    html = generateDashboardHTML(dashData, resolvedTitle)
  } else if (resolvedKind === 'scorecard' && dashData) {
    html = generateScorecardHTML(dashData, resolvedTitle)
  } else if (resolvedKind === 'comparison' && dashData) {
    html = generateComparisonHTML(dashData, resolvedTitle)
  } else if (dashData) {
    html = generateDashboardHTML(dashData, resolvedTitle)
  }

  // OUTPUT-URGENT-1 ITEM 3 — nothing renderable (e.g. single_answer with no intent): failed, not an
  // empty 'ready' document.
  if (!html) {
    const reason = 'no_renderable_output: no view could be built for this request'
    const failedId = await saveFailedDeliverable(businessId, conversationId, taskPrompt, resolvedTitle, persistedKind, reason)
    await logDeliverableCall(businessId, usage, start, false, 'deliverable/' + resolvedKind + '/empty', resolvedTitle)
    throw new DeliverableFailedError(reason, failedId)
  }

  // Step 6: Persist output
  const snapshot = needsRanked
    ? { subject: resolvedSubject, metric: resolvedMetric, direction: resolvedDirection, rows: rankedData?.rows ?? [], emptyReason: rankedData?.emptyReason }
    : needsSingle
    ? { metric: resolvedMetric, ...singleData }
    : dashData as unknown as Record<string, unknown>

  const { data: inserted, error } = await supabaseAdmin.from('aria_task_outputs').insert({
    business_id: businessId,
    conversation_id: conversationId,
    title: resolvedTitle,
    task_prompt: taskPrompt,
    output_kind: persistedKind,
    render_html: html,
    data_snapshot: snapshot as Record<string, unknown>,
    status: 'ready',
  }).select('id').single()

  if (error || !inserted) {
    throw new Error('Failed to persist deliverable: ' + (error?.message ?? 'no id returned'))
  }

  // LIVE-REPAIR-3 — the ledger row's error is checked (logged; the deliverable is already
  // persisted, so a failed ledger write must not fail it). Cost is priced from the real tokens by
  // the canonical logger helper instead of a fixed 1 cent.
  const { error: ledgerErr } = await supabaseAdmin.from('aria_ai_calls').insert({
    business_id: businessId,
    agent_key: 'deliverable',
    provider: 'anthropic',
    model_id: 'claude-haiku-4-5-20251001',
    model_provider: 'anthropic',
    role: 'analysis',
    input_tokens: usage.input_tokens,
    output_tokens: usage.output_tokens,
    cost_usd_cents: computeCostCentsOrNull('claude-haiku-4-5-20251001', usage.input_tokens, usage.output_tokens),
    latency_ms: Date.now() - start,
    success: true,
    request_summary: 'deliverable/' + resolvedKind + (needsRanked ? '/' + resolvedSubject : ''),
    response_summary: resolvedTitle,
  })
  if (ledgerErr) console.error('[deliverables] aria_ai_calls insert failed:', ledgerErr.message)

  return {
    outputId: (inserted as { id: string }).id,
    html,
    kind: resolvedKind,
    title: resolvedTitle,
    data_snapshot: snapshot as Record<string, unknown>,
  }
}
