import { allRows } from '@/lib/pos/read-all'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { businessNow, ymdDiffDays } from '@/lib/date-au'

// BRAIN-QUALITY-3 PHASE 1 — THE BUSINESS-LIFECYCLE FACT.
//
// THE BUG (live, 19 Dec 2026, owner account "My Business" — created 13 Dec, 0 products, 0 staff,
// 0 completed sales EVER): Ask Aria answered "How is my business doing this week?" with "Before I
// can advise, I need to know: was the shop physically open and trading today?", and the Daily Brief
// produced four "URGENT: verify whether the shop was open" cards. The brain was handed $0 revenue,
// a list of known-unknowns that began "Whether the shop was physically open today", and NOTHING
// that said this business has never traded. A $0 day is an anomaly for a trading shop and the
// expected state for one that is still being set up — the model could not tell which, so it asked.
//
// RULE 19 — extract the missing fact, don't forbid the symptom. This module computes the fact:
//   stage 'setup'   — no completed sale has ever been recorded in Aria
//   stage 'early'   — some sales, but too little history for trends (< EARLY_MIN_SALES sales or
//                     < EARLY_MIN_TRADING_DAYS distinct trading days)
//   stage 'trading' — enough history for week-on-week reasoning
// plus the concrete, still-missing setup steps for THIS business, each linking to the real page.
//
// ── N-COPIES CHECK (RULE 16 #4) ─────────────────────────────────────────────────────────────────
// The only prior computation of these counts lived INLINE in /api/setup/progress (the M21 setup
// guide). It is migrated onto readLifecycleCounts() in the same phase, so there is one reader.
// That inline copy filtered staff_members by `is_active`, a column that does NOT exist on
// staff_members (verified live 19 Dec: the table has `status`, CHECK active|on_leave|terminated|
// probation). The query errored, the error was discarded, the count was null, and "Invite a staff
// member" could never auto-complete. The reader below uses `status <> 'terminated'`.

/** Fewer completed sales than this = 'early'. A handful of sales cannot carry a trend. */
export const EARLY_MIN_SALES = 30
/** Fewer distinct trading days than this = 'early'. Week-on-week needs two full weeks. */
export const EARLY_MIN_TRADING_DAYS = 14
/** How many of the earliest sales are read to count distinct trading days (a lower bound beyond it). */
export const TRADING_DAY_SAMPLE = 1000

export type LifecycleStage = 'setup' | 'early' | 'trading'

export interface LifecycleCounts {
  completed_sales_total: number
  first_sale_at: string | null
  /** Distinct local calendar days with a completed sale, among the earliest TRADING_DAY_SAMPLE sales. */
  trading_days: number
  /** True when trading_days was computed from a capped sample, so the real figure may be higher. */
  trading_days_is_lower_bound: boolean
  product_count: number
  staff_count: number
  hours_count: number
  weekly_target_set: boolean
  pos_connected: boolean
  sales_history_imported: boolean
  google_connected: boolean
  business_created_at: string | null
}

export interface SetupStep {
  key: 'add_products' | 'import_history' | 'connect_pos' | 'first_sale' | 'add_staff' | 'set_weekly_target' | 'set_hours'
  /** Owner-facing, short. */
  label: string
  /** One plain sentence: why this step, for this business. */
  why: string
  /** A real route in this app. */
  href: string
  done: boolean
}

export interface BusinessLifecycle extends LifecycleCounts {
  stage: LifecycleStage
  /** Plain-English statement of the stage, for the model and for the owner. */
  stage_fact: string
  /** Days since the business row was created, in the venue's calendar. null if unknown. */
  days_since_created: number | null
  /** Steps still to do, in the order Aria should coach them. Done steps excluded. */
  next_steps: SetupStep[]
  /** All steps with their done flag — for checklists. */
  setup_steps: SetupStep[]
  /** What more history will unlock — only meaningful in 'early'. */
  history_note: string | null
  /**
   * ASK-SETUP-FIX — ISO instant the counts above were read from the database. Set only by
   * `getBusinessLifecycle` (the cached path keeps the ORIGINAL read time, so a receipt built from
   * it never claims a fresher read than happened). Absent from the pure `deriveLifecycle`.
   */
  counts_read_at?: string
}

/** Pure stage rule. Exported so a test can pin every boundary. */
export function classifyLifecycle(c: Pick<LifecycleCounts, 'completed_sales_total' | 'trading_days' | 'trading_days_is_lower_bound'>): LifecycleStage {
  if (c.completed_sales_total <= 0) return 'setup'
  // A lower-bound trading-day count from a full sample is only "early" if even the bound is short
  // AND the sales count is short — a capped sample means there are at least TRADING_DAY_SAMPLE sales.
  if (c.completed_sales_total < EARLY_MIN_SALES) return 'early'
  if (c.trading_days < EARLY_MIN_TRADING_DAYS && !c.trading_days_is_lower_bound) return 'early'
  return 'trading'
}

/**
 * FIX-ROUND-4A P7 (phone audit 3, T5) — "Set your trading hours" linked to /dashboard/settings, which
 * had no hours field, so the step was hidden (false).
 * FIX-ROUND-5 P1 — the editor shipped: Settings → Business Profile → Trading hours
 * (components/settings/TradingHoursEditor → /api/settings/trading-hours, writes business_hours).
 * The step is offered again and its href lands on the editor.
 */
export const TRADING_HOURS_EDITABLE = true
export const TRADING_HOURS_HREF = '/dashboard/settings?guide=set_hours'

/** Pure: the setup steps for these counts, in coaching order. */
export function buildSetupSteps(c: LifecycleCounts): SetupStep[] {
  const hasSales = c.completed_sales_total > 0
  const steps: SetupStep[] = [
    {
      key: 'add_products', label: 'Add your products',
      why: 'Aria can only track sales, stock and margins for products it knows about.',
      href: '/pos/products', done: c.product_count > 0,
    },
    {
      key: 'import_history', label: 'Import your past sales',
      why: 'If you already trade, importing your history lets Aria compare weeks from day one.',
      href: '/dashboard/import-data', done: c.sales_history_imported || hasSales,
    },
    {
      key: 'connect_pos', label: 'Connect Square, Shopify or Lightspeed',
      why: 'If you sell through another POS, connecting it brings those sales into Aria.',
      href: '/pos/import', done: c.pos_connected || hasSales,
    },
    {
      key: 'first_sale', label: 'Ring up your first sale',
      why: 'Your first completed sale is what turns on revenue, trends and the daily brief.',
      href: '/pos/terminal', done: hasSales,
    },
    {
      key: 'add_staff', label: 'Add your team',
      why: 'Staff on the system lets Aria cover rosters, timesheets and who sold what.',
      href: '/dashboard/staff', done: c.staff_count > 0,
    },
    {
      key: 'set_weekly_target', label: 'Set a weekly sales target',
      why: 'With a target, Aria can tell you each day whether you are on pace.',
      href: '/dashboard/settings/business', done: c.weekly_target_set,
    },
    {
      key: 'set_hours', label: 'Set your trading hours',
      why: 'Trading hours let Aria tell a closed day from a quiet one.',
      href: TRADING_HOURS_HREF, done: c.hours_count > 0,
    },
  ]
  return TRADING_HOURS_EDITABLE ? steps : steps.filter(s => s.key !== 'set_hours')
}

/** Pure: counts → the full lifecycle fact. `now`/`tz` decide the venue calendar. */
export function deriveLifecycle(c: LifecycleCounts, tz?: string | null, now: Date = new Date()): BusinessLifecycle {
  const stage = classifyLifecycle(c)
  const setup_steps = buildSetupSteps(c)
  const next_steps = setup_steps.filter(s => !s.done)
  const today = businessNow(tz, now).date
  const created = c.business_created_at ? businessNow(tz, new Date(c.business_created_at)).date : null
  const days_since_created = created ? Math.max(0, ymdDiffDays(created, today)) : null

  let stage_fact: string
  let history_note: string | null = null
  if (stage === 'setup') {
    stage_fact = 'This business is still being set up: no completed sale has ever been recorded in Aria'
      + (days_since_created != null ? ` (account opened ${days_since_created} day${days_since_created === 1 ? '' : 's'} ago)` : '')
      + '. A $0 day is expected, not a problem to investigate. There is no trading history to analyse yet.'
  } else if (stage === 'early') {
    const days = c.trading_days + (c.trading_days_is_lower_bound ? '+' : '')
    stage_fact = `This business has only just started trading in Aria: ${c.completed_sales_total} completed sale${c.completed_sales_total === 1 ? '' : 's'} across ${days} trading day${c.trading_days === 1 ? '' : 's'}. That is too little history for trends or comparisons.`
    const needSales = Math.max(0, EARLY_MIN_SALES - c.completed_sales_total)
    const needDays = Math.max(0, EARLY_MIN_TRADING_DAYS - c.trading_days)
    const parts: string[] = []
    if (needDays > 0) parts.push(`${needDays} more trading day${needDays === 1 ? '' : 's'}`)
    if (needSales > 0) parts.push(`${needSales} more sale${needSales === 1 ? '' : 's'}`)
    history_note = parts.length
      ? `After ${parts.join(' and ')}, Aria can compare this week with last week and spot your busiest days and best sellers.`
      : null
  } else {
    stage_fact = `This business is trading: ${c.completed_sales_total} completed sales across ${c.trading_days}${c.trading_days_is_lower_bound ? '+' : ''} trading days.`
  }

  return { ...c, stage, stage_fact, days_since_created, setup_steps, next_steps, history_note }
}

type Db = typeof supabaseAdmin

/**
 * The ONE reader of the setup/lifecycle counts. Every query's error is checked (RULE 7): a failed
 * read throws rather than becoming a zero, because a false zero here would tell a trading business
 * it has never sold anything — the exact inverse of the bug this module fixes.
 */
export async function readLifecycleCounts(businessId: string, tz?: string | null, db: Db = supabaseAdmin): Promise<LifecycleCounts> {
  const [biz, sales, first, products, staff, hours, integ, imports] = await Promise.all([
    db.from('businesses').select('created_at, weekly_revenue_target, google_business_url, square_connected').eq('id', businessId).limit(1).maybeSingle(),
    db.from('pos_sales').select('id', { count: 'exact', head: true }).eq('business_id', businessId).eq('status', 'completed'),
    allRows(db.from('pos_sales').select('created_at').eq('business_id', businessId).eq('status', 'completed').order('created_at', { ascending: true }).order('id')),
    db.from('pos_products').select('id', { count: 'exact', head: true }).eq('business_id', businessId).eq('is_active', true),
    db.from('staff_members').select('id', { count: 'exact', head: true }).eq('business_id', businessId).neq('status', 'terminated'),
    db.from('business_hours').select('id', { count: 'exact', head: true }).eq('business_id', businessId),
    db.from('pos_oauth_integrations').select('id', { count: 'exact', head: true }).eq('business_id', businessId).eq('status', 'connected'),
    db.from('imported_files').select('id', { count: 'exact', head: true }).eq('business_id', businessId).eq('upload_type', 'sales'),
  ])
  const named = { biz, sales, first, products, staff, hours, integ, imports } as Record<string, { error: { message: string } | null }>
  for (const [k, r] of Object.entries(named)) {
    if (r.error) throw new Error(`lifecycle read '${k}' failed: ${r.error.message}`)
  }
  const b = biz.data as { created_at?: string | null; weekly_revenue_target?: number | string | null; google_business_url?: string | null; square_connected?: boolean | null } | null
  const firstRows = (first.data ?? []) as Array<{ created_at: string }>
  const days = new Set(firstRows.map(r => businessNow(tz, new Date(r.created_at)).date))
  const total = sales.count ?? 0
  const target = Number(b?.weekly_revenue_target ?? 0)
  return {
    completed_sales_total: total,
    first_sale_at: firstRows[0]?.created_at ?? null,
    trading_days: days.size,
    trading_days_is_lower_bound: total > firstRows.length,
    product_count: products.count ?? 0,
    staff_count: staff.count ?? 0,
    hours_count: hours.count ?? 0,
    weekly_target_set: Number.isFinite(target) && target > 0,
    pos_connected: (integ.count ?? 0) > 0 || b?.square_connected === true,
    sales_history_imported: (imports.count ?? 0) > 0,
    google_connected: !!b?.google_business_url,
    business_created_at: b?.created_at ?? null,
  }
}

const TTL_MS = 5 * 60 * 1000
const _cache = new Map<string, { at: number; value: BusinessLifecycle }>()

/** Counts + derivation, cached 5 minutes per business (the hot Ask path calls this every turn). */
export async function getBusinessLifecycle(businessId: string, tz?: string | null): Promise<BusinessLifecycle> {
  const hit = _cache.get(businessId)
  if (hit && Date.now() - hit.at < TTL_MS) return hit.value
  // BRAIN-1 P1 — on a miss, read the BUSINESS SNAPSHOT (one row + one indexed watermark read when it
  // is fresh) instead of the eight count queries. Its counts come from readLifecycleCounts() above, so
  // this is the same reader, stored. counts_read_at is the snapshot's compute time — when the counts
  // were actually read, never "now" (ASK-SETUP-FIX). FALLBACK: any snapshot failure, or a snapshot
  // whose lifecycle counts are unknown, reads the counts directly exactly as before.
  // Dynamic import: the snapshot module imports this one.
  try {
    const { getBusinessSnapshot, lifecycleFromSnapshot } = await import('./snapshot/business-snapshot')
    const read = await getBusinessSnapshot(businessId, tz ? { tz } : {})
    const fromSnap = lifecycleFromSnapshot(read.snapshot, tz)
    if (fromSnap) {
      // Cached from the snapshot's OWN compute time, so the counts are never older than TTL_MS in
      // total (snapshot age + cache age) — the 5-minute contract this cache already had.
      const at = new Date(read.snapshot.computed_at).getTime()
      _cache.set(businessId, { at: Number.isFinite(at) ? at : Date.now(), value: fromSnap })
      return fromSnap
    }
  } catch (e) {
    console.error('[lifecycle] snapshot read failed, reading counts directly:', (e as Error).message)
  }
  const counts = await readLifecycleCounts(businessId, tz)
  const value: BusinessLifecycle = { ...deriveLifecycle(counts, tz), counts_read_at: new Date().toISOString() }
  _cache.set(businessId, { at: Date.now(), value })
  return value
}

/** Test seam. */
export function _clearLifecycleCache(): void { _cache.clear() }
