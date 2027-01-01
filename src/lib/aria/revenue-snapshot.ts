import { addDaysYmd, toAESTStart, toAESTEnd, toAESTWallClock } from '@/lib/date-au'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { resolveBusinessTimezone } from './business-timezone'
import { makeProvenance, type ComputeResult, type Provenance } from './compute/provenance'

export interface RevenueSnapshot {
  business_id: string
  date: string
  revenue: number
  transaction_count: number
  window_start: string
  window_end: string
  computed_at: string
  // INTEL-TRUTH-1 — always 'verified': a direct sum of real completed-sale rows, no assumption or
  // fallback involved. Additive field — existing callers destructuring .revenue/.transaction_count
  // etc. are unaffected.
  provenance: Provenance
}

// FIX-ROSTER-TZ P2 (found by BRAIN-1+3) — PostgREST returns at most 1,000 rows per request (Supabase's
// default max-rows), with no error. Both helpers below summed ONE request, so any window holding more
// than 1,000 completed sales was silently undercounted for every caller. They now page through the
// whole window. No SQL aggregate for this exists in production (pg_proc read 20 Dec 2026: no public
// function matching revenue/sales_sum; `flash-revenue-agent.ts` calls an rpc 'sum_revenue' that does
// not exist and falls back) — and DDL is not ours, so: pages.
//
// KEYSET, not offset: ordered by id and resumed with id > last-seen, so a sale written mid-read cannot
// shift an offset page and be counted twice or skipped. Every page's error is read and thrown (RULE 7):
// a failed page is never treated as "no more rows". MAX_PAGES bounds a runaway loop and THROWS when hit
// — it never returns a partial sum as if it were whole.
export const REVENUE_PAGE_SIZE = 1000
const MAX_PAGES = 500

const MONEY_COLUMNS = 'id, total_amount, created_at, tax_amount, tax_total, outlet_id, payment_method, split_card, original_sale_id, parent_sale_id' as const
interface SaleSeen { id: string; total_amount: number | string | null; created_at?: string }
/** The one paged read of completed sales. `each` sees every sale in the window once. */
async function readCompletedSales(
  businessId: string, window_start: string, window_end: string, label: string,
  columns: 'id, total_amount' | 'id, total_amount, created_at' | typeof MONEY_COLUMNS, each: (sale: SaleSeen) => void, outletId: string | null = null,
  status: 'completed' | 'refunded' = 'completed',
): Promise<void> {
  let lastId: string | null = null
  for (let page = 0; page < MAX_PAGES; page++) {
    let q = supabaseAdmin
      .from('pos_sales')
      .select(columns)
      .eq('business_id', businessId)
      .eq('status', status)
      .gte('created_at', window_start)
      .lte('created_at', window_end)
    if (outletId) q = q.or(`outlet_id.eq.${outletId},outlet_id.is.null`)
    if (lastId !== null) q = q.gt('id', lastId)
    const { data, error } = await q.order('id', { ascending: true }).limit(REVENUE_PAGE_SIZE)
    if (error) throw new Error(`${label}: ${error.message}`)
    const rows = (data ?? []) as unknown as SaleSeen[]
    for (const r of rows) each(r)
    if (rows.length < REVENUE_PAGE_SIZE) return
    lastId = String(rows[rows.length - 1].id)
  }
  throw new Error(`${label}: more than ${MAX_PAGES * REVENUE_PAGE_SIZE} completed sales in the window — not summed partially`)
}

async function sumCompletedSales(
  businessId: string, window_start: string, window_end: string, label: string,
): Promise<{ revenue: number; transaction_count: number }> {
  let revenue = 0
  let count = 0
  await readCompletedSales(businessId, window_start, window_end, label, 'id, total_amount', r => { revenue += Number(r.total_amount ?? 0); count++ })
  return { revenue, transaction_count: count }
}

/**
 * PARITY-14+15 P1 — the same canonical sum (status='completed', paged, throws on a failed page) over
 * an arbitrary [startIso, endIso] instant window. For "takings by this time of day" comparisons, where
 * a calendar-day boundary is the wrong window. Additive: no existing caller changes.
 */
export async function getRevenueForWindow(businessId: string, startIso: string, endIso: string): Promise<{ revenue: number; transaction_count: number }> {
  return sumCompletedSales(businessId, startIso, endIso, `getRevenueForWindow(${businessId}, ${startIso}..${endIso})`)
}

// BRIEF-INTEGRITY-1 — the ONE canonical "revenue for a calendar day" computation. Every advisor and
// the briefing anti-repetition dedup block must use this; no independent pos_sales day-boundary
// queries elsewhere in the briefing/advisor pipeline.
//
// status='completed' — verified live (2026-07-15): pos_sales.status also takes 'voided', 'draft',
// and 'refunded'. 'draft' rows are unsent/in-progress orders, not real revenue — a `!= 'voided'`
// filter (used elsewhere in this codebase, see schema-registry.ts) would silently count them.
// 'completed' is the only filter that returns real, finished sales.
//
// AEST (Australia/Melbourne) day boundaries via date-au.ts's toAESTStart/toAESTEnd — this is what
// "pulls TZ-2-LIB-FIX forward" for every caller of this function: one DST-aware boundary
// computation, not each call site doing its own (sometimes UTC, sometimes local-server-time) math.
//
// FIX-ROUND-6 P2 — the day is the VENUE's day. The boundary zone is `tz` when the caller already has
// it, otherwise businesses.timezone via resolveBusinessTimezone() (cached). Australia/Melbourne is
// only the documented fallback for a business with no/invalid zone. Before this every caller got
// Melbourne midnight — 2-3 h wrong for a Perth venue, 30 min for Adelaide, 1 h for Brisbane in summer.
export async function getRevenueSnapshot(businessId: string, dateStr: string, tz?: string | null): Promise<RevenueSnapshot> {
  const zone = tz || await resolveBusinessTimezone(businessId)
  const window_start = toAESTStart(dateStr, zone)
  const window_end = toAESTEnd(dateStr, zone)

  const { revenue, transaction_count } = await sumCompletedSales(businessId, window_start, window_end, `getRevenueSnapshot(${businessId}, ${dateStr})`)

  return {
    business_id: businessId,
    date: dateStr,
    revenue,
    transaction_count,
    window_start,
    window_end,
    computed_at: new Date().toISOString(),
    provenance: makeProvenance('getRevenueSnapshot', '1.1.0', { businessId, dateStr, timezone: zone }, "status='completed', venue-timezone calendar-day boundary, direct sum", 'verified'),
  }
}

// INTEL-COMPUTE-1 — extends the exact same canonical rule (status='completed', AEST boundaries)
// to an arbitrary [startDate, endDate] window, for the ~90+ "this week"/"this month"/"last N days"
// call sites the audit found reimplementing this with a divergent status filter or UTC boundary
// (BRIEF-INTEGRITY-1's `!= 'voided'` pattern, recurring). This does NOT replace getRevenueSnapshot
// (single-day callers are unaffected) — it's the same rule, generalized to a range, so a caller
// needing "this week" no longer has to hand-roll its own day-boundary math to sum several days.
export interface RangeRevenueSnapshot {
  business_id: string
  start_date: string
  end_date: string
  revenue: number
  transaction_count: number
  window_start: string
  window_end: string
  computed_at: string
  // INTEL-TRUTH-1 — see RevenueSnapshot.provenance; same rule, always 'verified'.
  provenance: Provenance
}

export async function getRevenueForRange(
  businessId: string,
  startDate: string,
  endDate: string,
  tz?: string | null,
): Promise<RangeRevenueSnapshot> {
  // FIX-ROUND-6 P2 — venue-timezone boundaries (see getRevenueSnapshot); Melbourne only as fallback.
  const zone = tz || await resolveBusinessTimezone(businessId)
  const window_start = toAESTStart(startDate, zone)
  const window_end = toAESTEnd(endDate, zone)

  const { revenue, transaction_count } = await sumCompletedSales(businessId, window_start, window_end, `getRevenueForRange(${businessId}, ${startDate}..${endDate})`)

  return {
    business_id: businessId,
    start_date: startDate,
    end_date: endDate,
    revenue,
    transaction_count,
    window_start,
    window_end,
    computed_at: new Date().toISOString(),
    provenance: makeProvenance('getRevenueForRange', '1.1.0', { businessId, startDate, endDate, timezone: zone }, "status='completed', venue-timezone boundaries, direct sum", 'verified'),
  }
}

export interface RevenueDay {
  /** The venue's calendar day. */
  date: string
  revenue: number
  transaction_count: number
  /** The same money by the venue's clock hour (0 to 23). Hours with no sale are left out. */
  by_hour: Record<number, number>
}

/**
 * TEAM-7 — the same canonical rule (status='completed', venue-timezone days, every page read, a failed page throws), split by day and by hour
 * in ONE read of the dates, for a screen that shows several days side by side. The days add up to getRevenueForRange over the same dates.
 * Oldest first. A day with no completed sale is left out: whether that means $0 or "no till yet" is the caller's to say.
 * `outletId` = that site's sales, and any with no site on them. A long range is read a week at a time, side by side.
 */
export async function getRevenueByDay(businessId: string, startDate: string, endDate: string, tz?: string | null, outletId: string | null = null): Promise<RevenueDay[]> {
  const zone = tz || await resolveBusinessTimezone(businessId), days = new Map<string, RevenueDay>(), weeks: Array<[string, string]> = []
  for (let a = startDate; a <= endDate; a = addDaysYmd(a, 7)) { const b = addDaysYmd(a, 6); weeks.push([a, b < endDate ? b : endDate]) }
  await Promise.all(weeks.map(([a, b]) => readCompletedSales(businessId, toAESTStart(a, zone), toAESTEnd(b, zone), `getRevenueByDay(${businessId}, ${a}..${b})`, 'id, total_amount, created_at', r => {
    const wall = toAESTWallClock(String(r.created_at), zone), date = wall.toISOString().slice(0, 10), hour = wall.getUTCHours(), amount = Number(r.total_amount ?? 0)
    let d = days.get(date)
    if (!d) days.set(date, d = { date, revenue: 0, transaction_count: 0, by_hour: {} })
    d.revenue += amount; d.transaction_count++; d.by_hour[hour] = (d.by_hour[hour] ?? 0) + amount
  }, outletId)))
  const cents = (n: number) => Math.round(n * 100) / 100
  return [...days.values()].sort((a, b) => a.date.localeCompare(b.date))
    .map(d => ({ ...d, revenue: cents(d.revenue), by_hour: Object.fromEntries(Object.entries(d.by_hour).map(([h, v]) => [h, cents(v)])) }))
}

/** One sale, or one refund, with what the money sums need. Refunds are their own rows with a minus total, on the day they were given. */
export interface MoneySaleRow {
  id: string; total_amount: number | string | null; created_at: string; tax_amount: number | string | null; tax_total: number | string | null; outlet_id: string | null
  payment_method: string | null; split_card: number | string | null; original_sale_id: string | null; parent_sale_id: string | null; refund: boolean
}
/** MS-MONEY — the same sales getRevenueByDay adds up (same rule, same pages, same throw), row by row, and the refunds beside them. Never a voided or parked bill. */
export async function readMoneySales(businessId: string, startIso: string, endIso: string): Promise<MoneySaleRow[]> {
  const out: MoneySaleRow[] = [], label = `readMoneySales(${businessId}, ${startIso}..${endIso})`
  const take = (refund: boolean) => (r: SaleSeen) => { if (!refund || Number(r.total_amount) < 0) out.push({ ...(r as unknown as MoneySaleRow), refund }) }
  await Promise.all([
    readCompletedSales(businessId, startIso, endIso, label, MONEY_COLUMNS, take(false)),
    readCompletedSales(businessId, startIso, endIso, label, MONEY_COLUMNS, take(true), null, 'refunded'),
  ])
  return out
}

export interface RevenueComparison {
  current: RangeRevenueSnapshot
  prior: RangeRevenueSnapshot
  change_pct: number
}

// INTEL-COMPUTE-1 — the fix for the "inconsistent period pairing" bug class the audit found
// repeatedly (e.g. pos-end-of-day/route.ts comparing a session-scoped "today" against a
// calendar-day-scoped 7-day average; several signal-engine.ts sites guarding a zero prior-period
// to a misleading 0% instead of reporting no baseline exists). Both periods are computed by the
// exact same getRevenueForRange() call — they can never disagree on filter or boundary logic
// the way two independently-written queries could — and a zero/missing prior period returns
// InsufficientData rather than a fabricated 0%.
export async function getRevenueComparison(
  businessId: string,
  current: { start: string; end: string },
  prior: { start: string; end: string },
): Promise<ComputeResult<RevenueComparison>> {
  // FIX-ROUND-6 P2 — one zone for both periods, resolved once.
  const zone = await resolveBusinessTimezone(businessId)
  const [currentSnap, priorSnap] = await Promise.all([
    getRevenueForRange(businessId, current.start, current.end, zone),
    getRevenueForRange(businessId, prior.start, prior.end, zone),
  ])

  const inputs = { businessId, current, prior }
  if (priorSnap.revenue <= 0) {
    return {
      ok: false,
      reason: 'No prior-period revenue to compare against (period had $0 in completed sales) — cannot compute a meaningful growth percentage.',
      provenance: makeProvenance('getRevenueComparison', '1.0.0', inputs, "status='completed', AEST boundaries, both periods via getRevenueForRange", 'derived'),
    }
  }

  const change_pct = ((currentSnap.revenue - priorSnap.revenue) / priorSnap.revenue) * 100

  return {
    ok: true,
    data: { current: currentSnap, prior: priorSnap, change_pct },
    provenance: makeProvenance('getRevenueComparison', '1.0.0', inputs, "status='completed', AEST boundaries, both periods via getRevenueForRange", 'derived'),
  }
}
