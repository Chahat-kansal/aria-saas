import { allRows } from '@/lib/pos/read-all'
import { isStockTracked, type StockFlags } from '@/lib/products/availability'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { kindBrief } from '@/lib/aria/business-kind'
import { readPrivacySettings } from '@/lib/aria/privacy/settings'
import { todayAEST, toAESTStart, startOfWeekAEST, businessNow, resolveTimezone, addDaysYmd, toAESTWallClock, nowAEST, businessToday } from '@/lib/date-au'
import { resolveCostBatch } from '@/lib/inventory/resolve-cost'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { venueDayRange } from '@/lib/agents/council-day'
import { computeStockValue } from '@/lib/inventory/stock-value'
import { velocitySummary } from '@/lib/inventory/velocity'
import { reorderSummary } from '@/lib/inventory/par-levels'
import { taskAndReviewCounts } from '@/lib/inventory/daily-tasks'
import { wasteGroundTruth } from '@/lib/inventory/waste'
import { adjustGroundTruth } from '@/lib/inventory/adjust'
import { deliveryAccuracyGroundTruth } from '@/lib/inventory/buying'
import { expiryGroundTruth } from '@/lib/inventory/fresh'
import { replenishmentGroundTruth } from '@/lib/inventory/replenishment-agent'
import { exceptionGroundTruth } from '@/lib/inventory/exception-agent'
import { normalizePlan } from '@/lib/plans/resolve-plan'
import { weightOf } from '@/lib/aria/memory/fade'
import type { Row as MemoryRow } from '@/lib/aria/memory/recall'
import { OWNER_VISIBLE_ACTIONS_OR } from '@/lib/aria/ops-alerts'
import { getBusinessSnapshot, takingsFromSnapshot, type TakingsKey } from '@/lib/aria/snapshot/business-snapshot'

export interface ConversationSummary {
  id: string
  title: string | null
  last_message_at: string
  message_count: number
  last_intent: string | null
}

export type ContextScope = 'quick' | 'standard' | 'full'

export interface AskAriaContext {
  /**
   * TZ-RAIL-1 (RULE 9) — WHAT DAY IT IS, FOR THIS BUSINESS, AS A FACT RATHER THAN AN ASSUMPTION.
   *
   * Aria must never answer a "today" question from the model's own notion of the date. Without
   * these, the only date in the prompt was whatever the model believed, and anything computing a
   * day in UTC is a day BEHIND for most of the Melbourne trading morning — at 8am Melbourne it is
   * still yesterday in UTC.
   *
   * `local_time` is included because "is it too late to run lunch specials?" is a real question and
   * the hour is not recoverable from the date alone.
   */
  today: string        // YYYY-MM-DD in the business's timezone
  day_name: string     // e.g. "Tuesday"
  local_time: string   // e.g. "8:42 am"
  timezone: string     // the IANA zone these were computed in
  /** BRAIN-2B P2 — businesses.business_state (holidays are per state). null = not set. */
  business_state: string | null
  /** BRAIN-2B P2 — saved business_hours rows. null = the read failed (unknown); [] = none saved. */
  trading_hours: Array<{ day_of_week: number; open_time: string | null; close_time: string | null; is_closed: boolean | null }> | null
  business_id: string
  business_name: string
  industry: string
  /** KIND-1 — what kind of business this is, how it trades and what is in use at the till (lib/aria/business-kind). */
  kind_brief?: string
  city: string | null
  address: string | null
  phone: string | null
  abn: string | null
  google_rating: number | null
  google_reviews: number | null
  owner_name: string | null
  currency: string
  // Revenue snapshots
  revenue_today_cents: number
  revenue_week_cents: number
  revenue_month_cents: number
  avg_ticket_cents: number
  // Operational state
  low_stock_items: Array<{ id: string; name: string; qty: number; reorder_point: number | null; /** false = nobody has ever counted it, so qty is a guess */ counted?: boolean }>
  // INV-COST-1 — real stock valuation (GROUNDING: unknown-cost products excluded from at_cost + counted)
  inventory_value: { at_cost_cents: number; at_retail_cents: number; products_valued: number; products_unknown_cost: number; margin_incomplete: boolean } | null
  // INV-VELOCITY-1 — real velocity from completed sales (top movers, dead stock, ABC counts, cost-honesty flag)
  inventory_velocity: { scored_at: string | null; top_movers: Array<{ name: string; units_per_day: number; abc_tier: string }>; dead_stock: Array<{ name: string }>; ran_out: Array<{ name: string }>; abc_counts: { A: number; B: number; C: number; dead: number }; uncosted_count: number } | null
  // INV-PAR-1 — products below their reorder point right now (real, from velocity-derived par)
  inventory_reorder: { below_count: number; review_count: number; top: Array<{ name: string; on_hand: number; reorder_point: number; days_of_cover: number | null; suggested_qty: number }>; never_counted?: number; count_first?: string[]; note?: string | null } | null
  // INV-AGENT-REPLENISH — open ai_generated draft POs for this week + line/spend summary (PROPOSE ONLY)
  inventory_replenishment: { items_below_cover: number; proposed_spend_dollars: number | null; unassigned_supplier_count: number; open_draft_count: number } | null
  // INV-AGENT-EXCEPTION — open review-queue exception flags by type + highest-$ open exception
  exception_summary: { counts: { count_variance: number; short_delivery: number; waste_spike: number; velocity_drop: number }; total_open: number; highest_dollar_exception: { type: string; description: string; dollars: number } | null } | null
  // INV-STAFF-APP-2 / INV-WASTE-1 / INV-ADJUST-1 / INV-RECEIVE-DEEP — open tasks + reviews + today's waste $ / spikes + manual adjustments + delivery accuracy
  inventory_ops: { open_tasks: number; open_reviews: number; waste_today_dollars: number; waste_spikes_open: number; waste_7d_dollars: number; top_waste_item: string | null; dominant_reason: string | null; adjustments_today: number; adjustments_net_value: number; short_lines_30d: number; short_dollars_30d: number; worst_supplier: string | null; worst_supplier_short_rate: number | null; expiry_at_risk_dollars: number | null; expiry_no_cost_count: number; expired_not_wasted: number; highest_at_risk_product: string | null } | null
  staff_count: number
  open_support_tickets: number
  pending_aria_actions: number
  // Self-state grounding — canonical recommendation data.
  // THREE action tables exist; this field uses the canonical one:
  //   aria_actions          — primary queue (235+ pending for Sip); UI: Autopilot/Brain panel
  //   aria_autopilot_actions — secondary lighter table (~1 pending); UI: aria-os/status, inbox, wins
  //   aria_action_log        — immutable audit trail (action-executor writes, action-rollback reads)
  aria_actions_detail: {
    pending_count: number
    executed_count: number
    top_pending: Array<{
      title: string
      category: string | null
      priority: string | null
      recommendation: string | null
      expected_impact: string | null
      created_at: string
    }>
  } | null
  // Conversation memory
  conversation_history: Array<{ role: string; content: string }>
  recent_conversations: ConversationSummary[]
  // Fresh signals from monitoring engine
  fresh_signals: Array<{ signal_type: string; payload: Record<string, unknown>; created_at: string }>
  // Distilled memories from prior conversations
  memories: Array<{ id: string; kind: string; content: string; topic: string | null; importance: number }>
  /** M35 — what main.ts chooses from for the question. Optional: a fake context in a test has none. */
  memory_pool?: MemoryRow[]
  // MS14 PHASE 6 — the owner's STATED operating rules. Fetched separately from `memories` on
  // purpose: they must never lose a top-15 importance slot to an inferred pattern.
  house_rules: Array<{ content: string; topic: string | null }>
  // Per-category advice confidence weights from outcome learning
  advice_weights: Record<string, number>
  competitor_intelligence: Array<{ name: string; last_checked: string | null; data: unknown }>
  prediction: { today_predicted: number; tomorrow_predicted: number; today_dow: string; tomorrow_dow: string; pattern: Record<string, number> }
  // Pre-loaded top data (avoids tool calls for common questions)
  top_products_month: Array<{ name: string; revenue: number; qty: number }>
  top_customers_alltime: Array<{ name: string; total_spent: number; visits: number }>
  recent_transactions: Array<{ amount: number; payment_method: string; created_at: string; items_count: number }>
  staff_on_shift_today: Array<{ name: string; role: string; hours: number }>
  pending_purchase_orders: Array<{ supplier: string; total: number; expected_date: string | null }>
  loyalty_stats: { total_members: number; active_last_30d: number; points_outstanding: number }
  /**
   * BRAIN-2B P4 — change_pct is LIKE-FOR-LIKE: this month's days 1..today against the SAME days of last
   * month (was: 20 days of December against all 30 of November, so every month "fell" ~35% until the
   * last day). `comparable` false = last month's same days had no completed sales → there is no %.
   */
  monthly_comparison: { this_month: number; last_month: number; change_pct: number; last_month_same_days: number; days_compared: number; comparable: boolean }
  busiest_hour: { hour: string; avg_revenue: number }
  avg_daily_revenue: number
  /** BRAIN-2B P4 — active products with a REAL cost (back-calculated catalogue costs count as unknown). null = read failed. */
  cost_coverage: { costed: number; total: number; missing: string[] } | null
  subscription_tier: string | null
  council_plan: { narrative: string | null; projected_revenue_impact: number } | null
  bas_current_quarter: { period_start: string; period_end: string; due_date: string; status: string; net_gst: number | null; w2_payg: number | null } | null
}

export async function buildAskAriaContext(
  businessId: string,
  conversationId?: string,
  scope: ContextScope = 'standard',
): Promise<AskAriaContext> {
  const isQuick = scope === 'quick'
  const now = new Date()

  // ── TZ-RAIL-1 — RESOLVE THE BUSINESS'S ZONE BEFORE COMPUTING ANY BOUNDARY ────────────────────
  // These calls used to be `todayAEST()` with NO argument, so every "today" boundary in Ask Aria's
  // context was computed from the Melbourne default rather than the business's own zone. Harmless
  // while all five businesses are in Melbourne; wrong the moment one is not, and silently so.
  //
  // No new query: `resolveBusinessTimezone` is the existing cached (10-min) resolver built for
  // exactly this hot path. The outlet slot is passed as null because this builder does not load an
  // outlet row — the rail decides precedence, so the caller does not have to, and adding an outlet
  // fetch here would be the "fetch a timezone everywhere" sprint this one is explicitly not.
  const businessTz = await resolveBusinessTimezone(businessId)
  const tz = resolveTimezone(null, businessTz)
  const bn = businessNow(tz, now)

  // TZ-1: local-midnight boundaries via date-au (true instants, DST-aware via the IANA zone)
  const todayStartIso = toAESTStart(todayAEST(tz), tz)
  const monthStartIso = toAESTStart(todayAEST(tz).slice(0, 7) + '-01', tz)
  const [tzYear, tzMonth] = todayAEST(tz).slice(0, 7).split('-').map(Number)
  const lastMonthStartIso = toAESTStart(`${tzMonth === 1 ? tzYear - 1 : tzYear}-${String(tzMonth === 1 ? 12 : tzMonth - 1).padStart(2, '0')}-01`, tz)
  // WEEK-1: "this week" = calendar week, Monday 00:00 local → now (was rolling 7 days)
  const weekStart = new Date(toAESTStart(startOfWeekAEST(tz).toISOString().slice(0, 10), tz))
  const thirtyDaysAgo = new Date(now); thirtyDaysAgo.setDate(now.getDate() - 30)

  const competitorRes = supabaseAdmin
    .from('aria_competitor_watches')
    .select('competitor_name, last_checked_at, last_result')
    .eq('business_id', businessId)
    .eq('is_active', true)
    .order('last_checked_at', { ascending: false })
    .limit(3)

  // BRAIN-1 P1 — today / week-to-date / month-to-date takings come from the BUSINESS SNAPSHOT when it
  // is fresh for this zone and venue day (same windows: venue midnight → now, calendar week from the
  // local Monday, month from the 1st; status='completed' via getRevenueForRange). Each of the three
  // pos_sales reads below runs ONLY when the snapshot cannot supply its figure — the fallback is the
  // original query, unchanged. A snapshot figure is returned as one synthetic row carrying the sum and
  // a row count, so sumCents() and the month's row count below read it exactly as before.
  const snapVenueDate = todayAEST(tz)
  const snapP = getBusinessSnapshot(businessId, { tz }).catch(e => {
    console.error('[aria/context] snapshot unavailable, querying pos_sales directly:', (e as Error).message)
    return null
  })
  const viaSnapshot = <Q extends PromiseLike<unknown>>(key: TakingsKey, query: () => Q) =>
    snapP.then(read => {
      const t = takingsFromSnapshot(read?.snapshot, key, tz, snapVenueDate)
      return t
        ? { data: [{ total_amount: t.revenue }], error: null, _snapshot_rows: t.transaction_count }
        : query()
    }) as Promise<{ data: Array<{ total_amount: number | null }> | null; _snapshot_rows?: number }>

  const [
    bizRes, salesTodayRes, salesWeekRes, salesMonthRes, lowStockRes, staffRes, ticketsRes, actionsRes, convHistRes, recentConvsRes, competitorsRes,
    saleItemsRes, topCustomersRes, recentTxnsRes, pendingPOsRes, loyaltyRes, activeCustomersRes, lastMonthSalesRes, subscriptionRes,
    actionsExecutedRes, hoursRes,
  ] = await Promise.all([
    supabaseAdmin.from('businesses').select('name,industry,industry_subtype,enterprise_policies,owner_name,city,address,phone,abn,google_average_rating,google_total_reviews,business_state,timezone').eq('id', businessId).maybeSingle(),
    viaSnapshot('today', () => allRows(supabaseAdmin.from('pos_sales').select('total_amount').eq('business_id', businessId).gte('created_at', todayStartIso).eq('status', 'completed').order('id'))),
    viaSnapshot('week_to_date', () => allRows(supabaseAdmin.from('pos_sales').select('total_amount').eq('business_id', businessId).gte('created_at', weekStart.toISOString()).eq('status', 'completed').order('id'))),
    viaSnapshot('month_to_date', () => allRows(supabaseAdmin.from('pos_sales').select('total_amount').eq('business_id', businessId).gte('created_at', monthStartIso).eq('status', 'completed').order('id'))),
    // BRAIN-2B P4 — every row, filtered below: "low" is at/below the product's OWN reorder level, or
    // under 5 when it has none (was `.lt('items_on_hand', 5)` only — 7 chai with a reorder level of 12 was "fine").
    allRows(supabaseAdmin.from('pos_outlet_inventory').select('id,product_id,items_on_hand,items_reorder_level,last_counted_at,pos_products(name,track_stock,track_inventory)').eq('business_id', businessId).order('id')),
    supabaseAdmin.from('pos_users').select('id', { count: 'exact', head: true }).eq('business_id', businessId),
    supabaseAdmin.from('support_tickets').select('id', { count: 'exact', head: true }).eq('business_id', businessId).eq('status', 'open'),
    // Fetch top pending items + count for self-state grounding (canonical recommendations table)
    supabaseAdmin.from('aria_actions').select('id, title, category, priority, recommendation, expected_impact, created_at', { count: 'exact' }).eq('business_id', businessId).eq('status', 'pending').or(OWNER_VISIBLE_ACTIONS_OR /* MOBILE-CHECK-2 F2 */).order('created_at', { ascending: false }).limit(10),
    conversationId
      ? supabaseAdmin.from('aria_conversations').select('messages').eq('id', conversationId).eq('business_id', businessId).maybeSingle()
      : Promise.resolve({ data: null }),
    // PARITY-FEAT-1 P2 — private chats never appear as "recent conversations" in another chat.
    supabaseAdmin.from('aria_conversations').select('id,title,last_message_at,message_count,last_intent').eq('business_id', businessId).eq('is_incognito', false).order('last_message_at', { ascending: false }).limit(10),
    competitorRes,
    // Top products this month (via sale items join)
    // BRAIN-2B P4 — EVERY line of the month, paged (was `.limit(500)`: a café's December has ~1,100
    // lines, so "Flat White $940" was a fraction of its real $2,390 and the ranking could flip).
    (async () => {
      const out: Array<Record<string, unknown>> = []
      for (let page = 0; page < 30; page++) {
        const { data, error } = await supabaseAdmin.from('pos_sale_items')
          .select('product_name, line_total, quantity, pos_sales!inner(business_id, status, created_at)')
          .eq('pos_sales.business_id', businessId)
          .eq('pos_sales.status', 'completed')
          .gte('pos_sales.created_at', monthStartIso)
          .order('id', { ascending: true }) // a stable order, or pages can overlap / skip rows
          .range(page * 1000, page * 1000 + 999)
        if (error) return { data: null, error } // some pages are not the month
        out.push(...((data ?? []) as Array<Record<string, unknown>>))
        if ((data ?? []).length < 1000) break
      }
      return { data: out, error: null }
    })(),
    // Top customers by total spent
    supabaseAdmin.from('pos_customers')
      .select('name, total_spent, visit_count')
      .eq('business_id', businessId)
      .order('total_spent', { ascending: false })
      .limit(5),
    // Recent 10 transactions
    supabaseAdmin.from('pos_sales')
      .select('total_amount, payment_method, created_at')
      .eq('business_id', businessId)
      .eq('status', 'completed')
      .order('created_at', { ascending: false })
      .limit(10),
    // Orders sent to a supplier and not yet received. BROKEN-WRITES-1 (B20) — this asked for three columns
    // that do not exist and for status 'pending', which the table never holds, so Aria always saw none.
    supabaseAdmin.from('pos_purchase_orders')
      .select('total, expected_date, pos_suppliers(name)')
      .eq('business_id', businessId)
      .eq('status', 'sent')
      .order('expected_date', { ascending: true, nullsFirst: false })
      .limit(5),
    // Loyalty stats — all customers with loyalty_points
    allRows(supabaseAdmin.from('pos_customers')
      .select('loyalty_points', { count: 'exact' })
      .eq('business_id', businessId).order('id')),
    // Active customers last 30 days
    supabaseAdmin.from('pos_customers')
      .select('id', { count: 'exact', head: true })
      .eq('business_id', businessId)
      .gte('last_visit', thirtyDaysAgo.toISOString()),
    // Last month sales for comparison
    allRows(supabaseAdmin.from('pos_sales')
      .select('total_amount, created_at')
      .eq('business_id', businessId)
      .eq('status', 'completed')
      .gte('created_at', lastMonthStartIso)
      .lt('created_at', monthStartIso).order('id')),
    // Subscription tier
    supabaseAdmin.from('business_subscriptions')
      .select('tier')
      .eq('business_id', businessId)
      .eq('status', 'active')
      .maybeSingle(),
    // Executed aria_actions count (for self-state grounding: "X executed, Y pending")
    supabaseAdmin.from('aria_actions')
      .select('id', { count: 'exact', head: true })
      .eq('business_id', businessId)
      .eq('status', 'executed'),
    // BRAIN-2B P2 — the venue's saved trading hours (same table + row shape the Settings editor writes).
    supabaseAdmin.from('business_hours')
      .select('day_of_week, open_time, close_time, is_closed')
      .eq('business_id', businessId),
  ])

  // BROKEN-WRITES-1 (B20) — an errored read and an empty one look the same below. Say which it was.
  for (const [name, res] of Object.entries({ competitors: competitorsRes, purchase_orders: pendingPOsRes, business: bizRes, loyalty: loyaltyRes, actions: actionsRes })) {
    const err = (res as { error?: { message: string } | null }).error
    if (err) console.error('[aria/context] ' + name + ' read failed (shown as none):', err.message)
  }

  const biz = bizRes.data
  const sumCents = (rows: Array<{ total_amount: number | null }> | null) =>
    (rows ?? []).reduce((s, r) => s + Math.round((Number(r.total_amount) || 0) * 100), 0)

  const todayCents = sumCents(salesTodayRes.data)
  const weekCents = sumCents(salesWeekRes.data)
  const monthCents = sumCents(salesMonthRes.data)
  const salesCount = salesMonthRes._snapshot_rows ?? (salesMonthRes.data ?? []).length
  const avgTicket = salesCount > 0 ? Math.round(monthCents / salesCount) : 0
  console.log('[aria/context] month_revenue_cents', monthCents, 'rows', salesCount, 'business', businessId)

  const lowStock = (lowStockRes.data ?? []).filter((r: Record<string, unknown>) => isStockTracked((r.pos_products as StockFlags | null) ?? {})).map((r: Record<string, unknown>) => ({
    id: String(r.product_id ?? r.id),
    name: String((r.pos_products as Record<string,unknown> | null)?.name ?? 'Unknown'),
    qty: Number(r.items_on_hand) || 0,
    reorder_point: r.items_reorder_level != null ? Number(r.items_reorder_level) : null,
    counted: !!r.last_counted_at,
  }))
    .filter(r => r.qty < 5 || (r.reorder_point != null && r.qty <= r.reorder_point))
    .sort((a, b) => a.qty - b.qty)
    .slice(0, 20)

  const convHistory: Array<{ role: string; content: string }> = (() => {
    const msgs = convHistRes.data?.messages
    if (!Array.isArray(msgs)) return []
    return (msgs as Array<{ role: string; content: string }>).slice(-20)
  })()

  const recentConvs: ConversationSummary[] = (recentConvsRes.data ?? []).map((r: Record<string,unknown>) => ({
    id: String(r.id),
    title: r.title ? String(r.title) : null,
    last_message_at: String(r.last_message_at),
    message_count: Number(r.message_count) || 0,
    last_intent: r.last_intent ? String(r.last_intent) : null,
  }))

  // ── Process new deep context fields ──────────────────────────────────────

  // Top products this month — aggregate by product_name
  const productMap: Record<string, { name: string; revenue: number; qty: number }> = {}
  for (const item of (saleItemsRes.data ?? []) as Array<{ product_name: string | null; line_total: number | null; quantity: number | null }>) {
    const name = item.product_name ?? 'Unknown'
    if (!productMap[name]) productMap[name] = { name, revenue: 0, qty: 0 }
    productMap[name].revenue += Number(item.line_total ?? 0)
    productMap[name].qty += Number(item.quantity ?? 1)
  }
  const topProductsMonth = Object.values(productMap)
    .sort((a, b) => b.revenue - a.revenue)
    .slice(0, 5)
    .map(p => ({ ...p, revenue: Math.round(p.revenue * 100) / 100 }))

  // Top customers all-time (canonical: pos_customers.total_spent DESC — NOT a period window)
  const topCustomersAllTime = (topCustomersRes.data ?? []).map((c: Record<string, unknown>) => ({
    name: String(c.name ?? 'Unknown'),
    total_spent: Number(c.total_spent ?? 0),
    visits: Number(c.visit_count ?? 0),
  }))

  // Recent transactions
  const recentTransactions = (recentTxnsRes.data ?? []).map((t: Record<string, unknown>) => ({
    amount: Number(t.total_amount ?? 0),
    payment_method: String(t.payment_method ?? 'unknown'),
    created_at: String(t.created_at ?? ''),
    items_count: 0,
  }))

  // Pending purchase orders
  const pendingPOs = (pendingPOsRes.data ?? []).map((o: Record<string, unknown>) => ({
    supplier: String((o.pos_suppliers as { name?: string } | null)?.name ?? 'Unknown'),
    total: Number(o.total ?? 0),
    expected_date: o.expected_date ? String(o.expected_date) : null,
  }))

  // Loyalty stats
  const loyaltyRows = (loyaltyRes.data ?? []) as Array<{ loyalty_points: number | null }>
  const totalMembers = loyaltyRes.count ?? loyaltyRows.length
  const pointsOutstanding = loyaltyRows.reduce((s, r) => s + Number(r.loyalty_points ?? 0), 0)
  const activeCustomersCount = activeCustomersRes.count ?? 0
  const loyaltyStats = {
    total_members: totalMembers,
    active_last_30d: activeCustomersCount,
    points_outstanding: pointsOutstanding,
  }

  // Monthly comparison (in cents)
  const lastMonthCents = sumCents(lastMonthSalesRes.data)
  // BRAIN-2B P4 — like-for-like: last month's days 1..(today's day of month), venue boundaries.
  const dayOfMonth = Number(bn.date.slice(8, 10))
  const lastMonthStartYmd = `${tzMonth === 1 ? tzYear - 1 : tzYear}-${String(tzMonth === 1 ? 12 : tzMonth - 1).padStart(2, '0')}-01`
  const monthStartYmd = bn.date.slice(0, 7) + '-01'
  const sameDaysEndYmd = [addDaysYmd(lastMonthStartYmd, dayOfMonth), monthStartYmd].sort()[0]
  const sameDaysEndIso = toAESTStart(sameDaysEndYmd, tz)
  const lastMonthSameCents = sumCents(((lastMonthSalesRes.data ?? []) as Array<{ total_amount: number | null; created_at?: string }>)
    .filter(r => !r.created_at || new Date(r.created_at).getTime() < new Date(sameDaysEndIso).getTime()))
  const rawChangePct = lastMonthSameCents > 0 ? ((monthCents - lastMonthSameCents) / lastMonthSameCents) * 100 : 0
  const monthlyComparison = {
    this_month: monthCents,
    last_month: lastMonthCents,
    change_pct: Math.round(rawChangePct * 10) / 10,
    last_month_same_days: lastMonthSameCents,
    days_compared: dayOfMonth,
    comparable: lastMonthSameCents > 0,
  }

  // Avg daily revenue (dollars) — BRAIN-2B P4: the VENUE's day of month (was the server's, UTC).
  const daysElapsed = Math.max(1, dayOfMonth)
  const avgDailyRevenue = (monthCents / 100) / daysElapsed

  // BRAIN-2B P4 — COST COVERAGE: which active products carry a REAL cost. A margin or profit for the rest
  // is unknown (GROUNDING-TEETH); the model was never told which ones, so it could only guess.
  // Resolved by the CANONICAL resolver (resolve-cost.ts: outlet → last delivery → PO → catalogue, a
  // back-calculated price × 0.4 counted as unknown) — not a fourth reading of cost_price.
  let costCoverage: AskAriaContext['cost_coverage'] = null
  try {
    const [costs, { data: prodRows, error: prodErr }] = await Promise.all([
      resolveCostBatch(supabaseAdmin, businessId, null),
      allRows(supabaseAdmin.from('pos_products').select('id, name').eq('business_id', businessId).eq('is_active', true).order('id')),
    ])
    if (prodErr) throw new Error(prodErr.message)
    const rows = (prodRows ?? []) as Array<{ id: string; name: string | null }>
    const unknown = rows.filter(r => (costs.get(r.id)?.source ?? 'unknown') === 'unknown')
    costCoverage = { costed: rows.length - unknown.length, total: rows.length, missing: unknown.map(r => String(r.name ?? 'Unnamed')).slice(0, 30) }
  } catch (e) { console.error('[business-context] cost coverage read failed (unknown this turn):', (e as Error).message) }

  // Subscription tier
  // MS12 PHASE 3 — normalized before it reaches the prompt: 'autonomous' is pro's alias, and the
  // model should reason about the plan that actually governs entitlements, not a stale label.
  const rawTier = (subscriptionRes.data as { tier?: string } | null)?.tier ?? null
  const subscriptionTier = rawTier != null ? normalizePlan(rawTier) : null

  // ── Build self-state grounding block (aria_actions = canonical recommendation table) ──
  const ariaActionsDetail = {
    pending_count:  Number(actionsRes.count) || 0,
    executed_count: Number(actionsExecutedRes.count) || 0,
    top_pending: ((actionsRes.data ?? []) as Array<Record<string, unknown>>).map(a => ({
      title:            String(a.title ?? ''),
      category:         a.category        ? String(a.category)        : null,
      priority:         a.priority        ? String(a.priority)        : null,
      recommendation:   a.recommendation  ? String(a.recommendation).slice(0, 200) : null,
      expected_impact:  a.expected_impact ? String(a.expected_impact) : null,
      created_at:       String(a.created_at ?? ''),
    })),
  }

  // ── Fetch current BAS quarter draft (non-blocking, best-effort) ──────────
  const { data: basRow } = isQuick ? { data: null } : await supabaseAdmin
    .from('bas_drafts')
    .select('period_start,period_end,due_date,status,net_gst,w2_amounts_withheld')
    .eq('business_id', businessId)
    .order('period_start', { ascending: false })
    .limit(1)
    .maybeSingle()
    .then(r => { if (r.error) console.error('[aria/context] BAS draft read failed:', r.error.message); return r }, () => ({ data: null }))

  const basCurrentQuarter = basRow ? {
    period_start: String(basRow.period_start),
    period_end: String(basRow.period_end),
    due_date: String(basRow.due_date),
    status: String(basRow.status),
    net_gst: basRow.net_gst != null ? Number(basRow.net_gst) : null,
    w2_payg: basRow.w2_amounts_withheld != null ? Number(basRow.w2_amounts_withheld) : null,
  } : null

  // ── Fetch today's council plan_narrative (non-blocking) ──────────────────
  // FIX-ROUND-3A P4 — the venue's today, not the UTC date (see lib/agents/council-day.ts): matching
  // session_date to the UTC date dropped the council plan from Ask's context every day from 11 am AEDT.
  const councilDay = venueDayRange(tz, now)
  const { data: councilRow } = isQuick ? { data: null } : await supabaseAdmin
    .from('agent_council_sessions')
    .select('plan_narrative, projected_revenue_impact')
    .eq('business_id', businessId)
    .gte('created_at', councilDay.startIso)
    .lt('created_at', councilDay.endIso)
    .eq('status', 'complete')
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()
    .then(r => r, () => ({ data: null }))

  // ── Fetch fresh signals separately (non-blocking, best-effort) ─────────
  const { data: signalRows } = await supabaseAdmin
    .from('aria_signal_cache')
    .select('signal_type,payload,created_at')
    .eq('business_id', businessId)
    .gt('expires_at', new Date().toISOString())
    .order('created_at', { ascending: false })
    .limit(20)
    .then(r => r, () => ({ data: null }))

  // Fetch advice weights from outcome learning (non-blocking)
  const { data: weightRows } = await supabaseAdmin
    .from('aria_advice_weights')
    .select('category,weight')
    .eq('business_id', businessId)
    .then(r => r, () => ({ data: null }))

  const adviceWeights: Record<string, number> = {}
  for (const w of (weightRows ?? []) as Array<{ category: string; weight: number }>) {
    adviceWeights[w.category] = Number(w.weight)
  }

  // MS14 PHASE 6 — house rules, fetched in their own right (never squeezed out by memories).
  const { data: houseRuleRows } = await supabaseAdmin
    .from('aria_business_memory')
    .select('content, topic')
    .eq('business_id', businessId)
    .eq('kind', 'house_rule')
    .eq('is_active', true)
    .is('deleted_at', null)
    .order('importance', { ascending: false })
    .limit(25)
    .then(r => r, () => ({ data: null }))

  // Fetch top memories by importance (non-blocking, best-effort)
  // PARITY-FEAT-1 P2/P4 — memory paused → Aria uses none of it; sensitive memories only when the
  // owner opted in (the same rule aria_memory_recall() enforces in SQL). House rules above are the
  // owner's explicit instructions and are always read.
  const privacy = await readPrivacySettings(businessId)
  const memoryQuery = supabaseAdmin
    .from('aria_business_memory')
    .select('id,kind,content,topic,importance,created_at,source_type,owner_edited_at,last_referenced_at,reference_count')
    .eq('business_id', businessId)
    .eq('is_active', true)
    .is('deleted_at', null)
  const { data: memoryRows } = !privacy.memoryEnabled
    ? { data: null as MemoryRow[] | null }
    : await (privacy.sensitiveOptIn ? memoryQuery : memoryQuery.eq('sensitivity', 'normal'))
      .order('importance', { ascending: false })
      .order('confidence', { ascending: false })
      .limit(60)
      .then(r => r, () => ({ data: null }))

  // M35 — the strongest 15 by weight, and the wider pool for the question to choose from. Which ones were used is counted where the question is
  // known (main.ts): stamping the same 15 on every turn said nothing about use.
  const memoryNow = Date.now(), memoryPool = (memoryRows ?? []) as MemoryRow[]
  const strongest = [...memoryPool].sort((a, b) => weightOf(b, memoryNow) - weightOf(a, memoryNow)).slice(0, 15)

  // Sales prediction — last 30 days pattern by day of week + busiest hour (skip on quick)
  const { data: salesPattern } = isQuick ? { data: null } : await allRows(supabaseAdmin
    .from('pos_sales')
    .select('total_amount, created_at')
    .eq('business_id', businessId)
    .eq('status', 'completed') // RULE 6: held carts and voided sales were in the pattern
    .gte('created_at', thirtyDaysAgo.toISOString())
    .order('created_at', { ascending: false }).order('id'))

  // Group revenue by day-of-week and individual date so we can compute avg daily revenue per DOW
  // (not avg transaction value — 6 Fridays vs 5 Sundays must be normalised)
  const dayRevByDate: Record<number, Record<string, number>> = {}
  const hourRevByDate: Record<number, Record<string, number>> = {}
  for (const s of salesPattern ?? []) {
    const d = toAESTWallClock(String(s.created_at), tz) // the shop's clock: getUTC* reads its local parts
    const day = d.getUTCDay()
    const hour = d.getUTCHours()
    const dateStr = businessToday(tz, new Date(String(s.created_at)))
    const amt = Number(s.total_amount) || 0
    if (!dayRevByDate[day]) dayRevByDate[day] = {}
    dayRevByDate[day][dateStr] = (dayRevByDate[day][dateStr] ?? 0) + amt
    if (!hourRevByDate[hour]) hourRevByDate[hour] = {}
    hourRevByDate[hour][dateStr] = (hourRevByDate[hour][dateStr] ?? 0) + amt
  }

  const dayNames = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat']
  const todayDow = nowAEST(tz).getUTCDay()
  const tomorrowDow = (todayDow + 1) % 7
  const avgDailyForDow = (dow: number) => {
    const dateMap = dayRevByDate[dow]
    if (!dateMap) return 0
    const vals = Object.values(dateMap)
    return vals.reduce((a, b) => a + b, 0) / vals.length
  }
  const todayAvg = avgDailyForDow(todayDow)
  const tomorrowAvg = avgDailyForDow(tomorrowDow)
  const prediction = {
    today_predicted: Math.round(todayAvg),
    tomorrow_predicted: Math.round(tomorrowAvg),
    today_dow: dayNames[todayDow],
    tomorrow_dow: dayNames[tomorrowDow],
    pattern: Object.fromEntries(
      Object.entries(dayRevByDate).map(([day, dateMap]) => {
        const vals = Object.values(dateMap)
        return [dayNames[Number(day)], Math.round(vals.reduce((a, b) => a + b, 0) / vals.length)]
      })
    ),
  }

  // Compute busiest hour from sales pattern — avg daily revenue at each hour
  let busiestHour = { hour: 'unknown', avg_revenue: 0 }
  for (const [hr, dateMap] of Object.entries(hourRevByDate)) {
    const vals = Object.values(dateMap)
    const avg = vals.reduce((a, b) => a + b, 0) / vals.length
    if (avg > busiestHour.avg_revenue) {
      const h = Number(hr)
      const ampm = h >= 12 ? 'pm' : 'am'
      const h12 = h % 12 === 0 ? 12 : h % 12
      busiestHour = { hour: h12 + ampm, avg_revenue: Math.round(avg * 100) / 100 }
    }
  }

  // INV-COST-1 — real stock valuation for groundTruth (unknown-cost products excluded + counted).
  let inventoryValue: AskAriaContext['inventory_value'] = null
  try {
    const sv = await computeStockValue(supabaseAdmin, businessId, null)
    inventoryValue = {
      at_cost_cents: Math.round(sv.at_cost * 100),
      at_retail_cents: Math.round(sv.at_retail * 100),
      products_valued: sv.products_valued,
      products_unknown_cost: sv.products_unknown_cost,
      margin_incomplete: sv.margin_incomplete,
    }
  } catch (e) { console.error('[business-context] stock value failed (non-fatal):', (e as Error).message) }

  // INV-VELOCITY-1 — real velocity signals for groundTruth (never guessed; cost-honesty flag carried).
  let inventoryVelocity: AskAriaContext['inventory_velocity'] = null
  try {
    const vs = await velocitySummary(supabaseAdmin, businessId)
    inventoryVelocity = { scored_at: vs.scored_at, top_movers: vs.top_movers, dead_stock: vs.dead_stock, ran_out: vs.ran_out, abc_counts: vs.counts, uncosted_count: vs.uncosted }
  } catch (e) { console.error('[business-context] velocity summary failed (non-fatal):', (e as Error).message) }

  // INV-PAR-1 — "below reorder point right now" for groundTruth (real, never guessed).
  let inventoryReorder: AskAriaContext['inventory_reorder'] = null
  try { inventoryReorder = await reorderSummary(supabaseAdmin, businessId) }
  catch (e) { console.error('[business-context] reorder summary failed (non-fatal):', (e as Error).message) }

  // INV-AGENT-REPLENISH — replenishment draft summary for this week (reads existing open drafts, cheap).
  let inventoryReplenishment: AskAriaContext['inventory_replenishment'] = null
  try { inventoryReplenishment = await replenishmentGroundTruth(supabaseAdmin, businessId) }
  catch (e) { console.error('[business-context] replenishment ground truth failed (non-fatal):', (e as Error).message) }

  // INV-AGENT-EXCEPTION — open review-queue flag counts by type + highest-$ exception for Aria Ask.
  let exceptionSummary: AskAriaContext['exception_summary'] = null
  try { exceptionSummary = await exceptionGroundTruth(supabaseAdmin, businessId) }
  catch (e) { console.error('[business-context] exception ground truth failed (non-fatal):', (e as Error).message) }

  // INV-STAFF-APP-2 / INV-WASTE-1 — open tasks + pending owner reviews + today's waste $ + open spikes.
  let inventoryOps: AskAriaContext['inventory_ops'] = null
  try {
    const [ops, waste, adjust, delivery, expiry] = await Promise.all([taskAndReviewCounts(supabaseAdmin, businessId), wasteGroundTruth(supabaseAdmin, businessId), adjustGroundTruth(supabaseAdmin, businessId), deliveryAccuracyGroundTruth(supabaseAdmin, businessId), expiryGroundTruth(supabaseAdmin, businessId)])
    inventoryOps = { ...ops, ...waste, ...adjust, ...delivery, ...expiry }
  } catch (e) { console.error('[business-context] ops counts failed (non-fatal):', (e as Error).message) }

  return {
    // TZ-RAIL-1 — the four date/time facts, first so they are impossible to miss in a prompt dump.
    today: bn.date,
    day_name: bn.dayName,
    local_time: bn.time,
    timezone: bn.timezone,
    business_state: (biz as { business_state?: string | null } | null)?.business_state ?? null,
    // RULE 7 — a failed read is UNKNOWN (null), never "no hours".
    trading_hours: hoursRes.error
      ? (console.error('[business-context] business_hours read failed:', hoursRes.error.message), null)
      : ((hoursRes.data ?? []) as AskAriaContext['trading_hours']),
    business_id: businessId,
    business_name: biz?.name ?? 'Your business',
    industry: biz?.industry ?? 'retail',
    kind_brief: kindBrief(biz as { industry?: string | null; industry_subtype?: string | null; enterprise_policies?: unknown } | null),
    owner_name: biz?.owner_name ?? null,
    city: (biz as any)?.city ?? null,
    address: (biz as any)?.address ?? null,
    phone: (biz as any)?.phone ?? null,
    abn: (biz as any)?.abn ?? null,
    google_rating: (biz as any)?.google_average_rating ?? null,
    google_reviews: (biz as any)?.google_total_reviews ?? null,
    currency: 'AUD',
    revenue_today_cents: todayCents,
    revenue_week_cents: weekCents,
    revenue_month_cents: monthCents,
    avg_ticket_cents: avgTicket,
    low_stock_items: lowStock,
    inventory_value: inventoryValue,
    inventory_velocity: inventoryVelocity,
    inventory_reorder: inventoryReorder,
    inventory_replenishment: inventoryReplenishment,
    exception_summary: exceptionSummary,
    inventory_ops: inventoryOps,
    staff_count: Number(staffRes.count) || 0,
    open_support_tickets: Number(ticketsRes.count) || 0,
    pending_aria_actions: ariaActionsDetail.pending_count,
    aria_actions_detail: ariaActionsDetail,
    conversation_history: convHistory,
    recent_conversations: recentConvs,
    fresh_signals: (signalRows ?? []) as Array<{ signal_type: string; payload: Record<string, unknown>; created_at: string }>,
    memories: strongest as Array<{ id: string; kind: string; content: string; topic: string | null; importance: number }>,
    memory_pool: memoryPool,
    house_rules: (houseRuleRows ?? []) as Array<{ content: string; topic: string | null }>,
    advice_weights: adviceWeights,
    competitor_intelligence: (competitorsRes.data ?? []).map((c: Record<string, unknown>) => ({
      name: String(c.competitor_name ?? ''),
      last_checked: c.last_checked_at ? String(c.last_checked_at) : null,
      data: c.last_result ?? null,
    })),
    prediction,
    top_products_month: topProductsMonth,
    top_customers_alltime: topCustomersAllTime,
    recent_transactions: recentTransactions,
    staff_on_shift_today: [],
    pending_purchase_orders: pendingPOs,
    loyalty_stats: loyaltyStats,
    monthly_comparison: monthlyComparison,
    busiest_hour: busiestHour,
    avg_daily_revenue: avgDailyRevenue,
    cost_coverage: costCoverage,
    subscription_tier: subscriptionTier,
    council_plan: councilRow ? {
      narrative: councilRow.plan_narrative ?? null,
      projected_revenue_impact: Number(councilRow.projected_revenue_impact ?? 0),
    } : null,
    bas_current_quarter: basCurrentQuarter,
  }
}
