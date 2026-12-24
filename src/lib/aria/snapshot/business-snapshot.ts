/**
 * BRAIN-1 P1 — THE BUSINESS SNAPSHOT. ONE CANONICAL BUILDER OF THE FACTS ARIA STARTS FROM.
 *
 * `public.aria_business_snapshots` (DDL-PACK-PARITY 06, applied 20 Dec 2026, verified live: 8 columns,
 * PK business_id, facts jsonb object ≤ 64 KB, unknown_fields text[]) holds ONE current row per business:
 * the lifecycle stage and setup steps, takings today / week-to-date / 7d / 28d / month-to-date, catalogue
 * and stock counts, staff and labour, how much of the catalogue has a cost Aria can stand behind,
 * loyalty, trading hours, venue zone and location, and plan.
 *
 * ── N-COPIES CHECK (RULE 16 #4) — NOTHING HERE IS A FOURTH COPY ─────────────────────────────────
 *   · lifecycle counts + stage + setup steps → business-lifecycle.ts `readLifecycleCounts` /
 *     `deriveLifecycle` (the ONE reader; the snapshot stores its counts and re-derives at read time,
 *     because `days_since_created` depends on "now").
 *   · every takings figure → revenue-snapshot.ts `getRevenueSnapshot` / `getRevenueForRange`, in the
 *     venue's zone (status = 'completed' only, RULE 6). No sale amount is summed in this file.
 *   · industry → ask/context-facts.ts `industryFacts` (the app's own retail default).
 *   · venue zone → business-timezone.ts `resolveBusinessTimezone`.
 *   · cost quality → inventory/resolve-cost.ts `resolveCostBatch` — the canonical tiered resolver (MS10:
 *     no direct reads of the cost column). Recorded = outlet / last_delivery / purchase_order tiers;
 *     catalogue = an estimate (where the price × 0.4 residue lives); unknown = no cost. That helper
 *     discards its own read errors (RULE 7, listed), so a resolution with NO entry for any active product
 *     is treated as a failed read → unknown, never "0% known".
 *   · low stock → items_on_hand ≤ the line's OWN items_reorder_level (ax-context.ts's rule), never a
 *     guessed threshold.
 *
 * ── GROUNDING-TEETH ─────────────────────────────────────────────────────────────────────────────
 * A fact that cannot be computed honestly is `null` AND its path is listed in `unknown_fields`. Never
 * 0, never a default rate, never an estimate. A failed query makes ITS facts unknown; it does not
 * fail the snapshot, and it is never read as "none".
 *
 * ── FRESHNESS ───────────────────────────────────────────────────────────────────────────────────
 * Read path (`getBusinessSnapshot`): one row read + one indexed "newest sale" read, in parallel. The
 * row is stale when it is missing, older than MAX_AGE_MS, computed on a different venue day, from an
 * older schema, or when a sale newer than `sales_watermark_at` exists. Stale → rebuilt and upserted
 * before returning (the caller asked for current facts). Write path (`refreshBusinessSnapshotAfterSale`)
 * runs from `waitUntil` AFTER a sale has been written and answered — never on the sale's critical path.
 *
 * Writes use the admin client (RLS: owner SELECT only). Every caller has already resolved `businessId`
 * through its route's ownership rail; nothing here takes a business id from a request body.
 */
import { allRows } from '@/lib/pos/read-all'
import { isStockTracked, type StockFlags } from '@/lib/products/availability'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { addDaysYmd, businessNow, toAESTStart, todayAEST } from '@/lib/date-au'
import { resolveBusinessTimezone } from '../business-timezone'
import { readLifecycleCounts, deriveLifecycle, type BusinessLifecycle, type LifecycleCounts } from '../business-lifecycle'
import { getRevenueForRange, getRevenueSnapshot } from '../revenue-snapshot'
import { industryFacts } from '../ask/context-facts'
import { resolveCostBatch } from '@/lib/inventory/resolve-cost'

export const SNAPSHOT_SCHEMA_VERSION = 1
/** Same freshness contract as the in-memory lifecycle cache it now sits behind (5 minutes). */
export const MAX_AGE_MS = 5 * 60 * 1000
/** A refresh requested within this long of the last compute is skipped; the read-time check catches up. */
export const AFTER_SALE_DEBOUNCE_MS = 30 * 1000
/** PostgREST returns at most this many rows per request. A window that fills it is not a full sum. */
export const ROW_CAP = 1000
const LOW_STOCK_SAMPLE = 20

type Db = typeof supabaseAdmin

export interface TakingsFact {
  readonly revenue: number
  readonly transaction_count: number
  readonly start_date: string
  readonly end_date: string
  readonly window_start: string
  readonly window_end: string
  readonly computed_at: string
}

export type TakingsKey = 'today' | 'week_to_date' | 'last_7d' | 'last_28d' | 'month_to_date'

export interface SnapshotFacts {
  readonly schema: number
  readonly business: {
    readonly name: string | null
    readonly industry: string | null
    readonly industry_effective: string
    readonly timezone: string
    readonly venue_date: string
    readonly location: { suburb: string | null; city: string | null; state: string | null; postcode: string | null; country: string | null } | null
  }
  /** The ONE lifecycle reader's counts, stored raw; stage/steps are re-derived at read time. */
  readonly lifecycle_counts: LifecycleCounts | null
  readonly lifecycle: { stage: string; stage_fact: string; next_steps: string[] } | null
  readonly takings: Readonly<Record<TakingsKey, TakingsFact | null>>
  readonly catalogue: {
    readonly active_products: number | null
    readonly stock_lines_with_reorder_level: number | null
    readonly low_stock_lines: number | null
    readonly low_stock_sample: ReadonlyArray<{ product_id: string; on_hand: number; reorder_level: number }>
  }
  readonly staff: { readonly count: number | null }
  readonly labour_7d: {
    readonly start_date: string
    readonly end_date: string
    readonly closed_shifts: number | null
    readonly open_shifts: number | null
    /** Sum of recorded hours_worked over closed shifts. null when any closed shift has none recorded. */
    readonly hours: number | null
    /** Sum of total_pay_cents ÷ 100. null when any closed shift has no recorded pay (no default rate). */
    readonly cost: number | null
  }
  readonly costs: {
    readonly active_products: number | null
    /** Cost from a recorded transaction: outlet item cost, last delivery, or a purchase order. */
    readonly recorded: number | null
    /** Only the catalogue cost_price — an estimate (includes the price × 0.4 residue). */
    readonly catalogue_estimate: number | null
    readonly no_cost: number | null
    /** Share of active products whose cost is RECORDED, 0–100. */
    readonly known_share_pct: number | null
  }
  readonly loyalty: { readonly enabled: boolean | null; readonly program_name: string | null; readonly enrolled_members: number | null }
  readonly trading_hours: {
    readonly days_set: number | null
    readonly days: ReadonlyArray<{ day_of_week: number; open: string | null; close: string | null; closed: boolean }>
  }
  readonly plan: { readonly tier: string | null; readonly source: 'subscription' | 'businesses.plan' | null }
}

export interface BusinessSnapshot {
  readonly business_id: string
  readonly schema_version: number
  readonly facts: SnapshotFacts
  readonly last_completed_sale_at: string | null
  readonly sales_watermark_at: string | null
  readonly computed_at: string
  readonly compute_ms: number | null
  readonly unknown_fields: readonly string[]
}

/* ── pure pieces (tested directly) ──────────────────────────────────────────────────────────── */

/** Why a stored snapshot cannot be served, or null when it can. Pure. */
export function snapshotStaleReason(
  row: Pick<BusinessSnapshot, 'computed_at' | 'sales_watermark_at' | 'schema_version'> | null,
  newestSaleAt: string | null,
  tz: string,
  now: Date = new Date(),
): string | null {
  if (!row) return 'missing'
  if ((row.schema_version ?? 0) < SNAPSHOT_SCHEMA_VERSION) return 'schema'
  const computed = new Date(row.computed_at).getTime()
  if (!Number.isFinite(computed)) return 'unparseable computed_at'
  if (now.getTime() - computed > MAX_AGE_MS) return 'age'
  if (businessNow(tz, new Date(computed)).date !== businessNow(tz, now).date) return 'venue day changed'
  if (newestSaleAt) {
    const newest = new Date(newestSaleAt).getTime()
    const mark = row.sales_watermark_at ? new Date(row.sales_watermark_at).getTime() : -Infinity
    if (Number.isFinite(newest) && newest > mark) return 'newer sale'
  }
  return null
}

/** Pure: the venue-calendar windows every takings figure uses. */
export function takingsWindows(tz: string, now: Date = new Date()): Record<TakingsKey, { start: string; end: string }> {
  const today = businessNow(tz, now).date
  // The week starts on the venue's local Monday (WEEK-1 — the same week buildAskAriaContext uses via
  // startOfWeekAEST). Derived from `today` rather than startOfWeekAEST() so `now` is honoured: the
  // equivalence is pinned by a test against startOfWeekAEST at the real clock.
  const weekStart = mondayOf(today)
  return {
    today: { start: today, end: today },
    week_to_date: { start: weekStart, end: today },
    last_7d: { start: addDaysYmd(today, -6), end: today },
    last_28d: { start: addDaysYmd(today, -27), end: today },
    month_to_date: { start: today.slice(0, 8) + '01', end: today },
  }
}

function mondayOf(ymd: string): string {
  const d = new Date(ymd + 'T00:00:00Z')
  const dow = d.getUTCDay()
  return addDaysYmd(ymd, dow === 0 ? -6 : 1 - dow)
}

/** Pure: the share of active products whose cost is recorded. null when there are no active products. */
export function costKnownShare(active: number, recorded: number): number | null {
  if (active <= 0) return null
  return Math.round((recorded / active) * 1000) / 10
}

const RECORDED_TIERS = new Set(['outlet', 'last_delivery', 'purchase_order'])

/** The lifecycle the rest of the app expects, from a snapshot's stored counts. null when they are unknown. */
export function lifecycleFromSnapshot(s: Pick<BusinessSnapshot, 'facts' | 'computed_at'>, tz?: string | null, now: Date = new Date()): BusinessLifecycle | null {
  const c = s.facts?.lifecycle_counts
  if (!c) return null
  // counts_read_at is when the counts were READ (the snapshot's compute), never "now" — ASK-SETUP-FIX.
  return { ...deriveLifecycle(c, tz ?? s.facts.business?.timezone, now), counts_read_at: s.computed_at }
}

/**
 * A takings figure a caller may use INSTEAD of its own query — only when the snapshot was computed in
 * the same zone and on the same venue day the caller is asking about. Anything else → null, and the
 * caller runs its own query (the fallback is the caller's, by design).
 */
export function takingsFromSnapshot(
  s: Pick<BusinessSnapshot, 'facts'> | null | undefined,
  key: TakingsKey,
  tz: string,
  venueDate: string,
): TakingsFact | null {
  if (!s?.facts) return null
  if (s.facts.business?.timezone !== tz || s.facts.business?.venue_date !== venueDate) return null
  const t = s.facts.takings?.[key]
  return t && Number.isFinite(t.revenue) && Number.isFinite(t.transaction_count) ? t : null
}

/* ── the builder ────────────────────────────────────────────────────────────────────────────── */

/** Runs one fact read; a throw becomes `null` + its paths in `unknown`, with the reason logged. */
async function fact<T>(paths: string[], unknown: Set<string>, f: () => Promise<T>): Promise<T | null> {
  try {
    return await f()
  } catch (e) {
    for (const p of paths) unknown.add(p)
    console.error('[snapshot] fact unavailable:', paths.join(','), '—', (e as Error).message)
    return null
  }
}

function must<T>(r: { data: T; error: { message: string } | null }, what: string): T {
  if (r.error) throw new Error(`${what}: ${r.error.message}`)
  return r.data
}

function mustCount(r: { count: number | null; error: { message: string } | null }, what: string): number {
  if (r.error) throw new Error(`${what}: ${r.error.message}`)
  if (r.count == null) throw new Error(`${what}: no count returned`)
  return r.count
}

export interface BuildOptions {
  readonly db?: Db
  readonly now?: Date
  /** Already-resolved venue zone (skips the resolver). */
  readonly tz?: string
  /** The server's max-rows (PostgREST); a read that returns this many rows may be truncated. */
  readonly rowCap?: number
}

/** Builds the snapshot from the canonical helpers. Never throws for a single failed fact. */
export async function buildBusinessSnapshot(businessId: string, opts: BuildOptions = {}): Promise<BusinessSnapshot> {
  const t0 = Date.now()
  const db = opts.db ?? supabaseAdmin
  const now = opts.now ?? new Date()
  const unknown = new Set<string>()
  const cap = opts.rowCap ?? ROW_CAP
  const tz = opts.tz ?? await resolveBusinessTimezone(businessId)
  const win = takingsWindows(tz, now)
  const labourStartIso = toAESTStart(win.last_7d.start, tz)

  const takingsOf = (key: TakingsKey) => fact([`takings.${key}`], unknown, async (): Promise<TakingsFact> => {
    const w = win[key]
    const s = w.start === w.end && key === 'today'
      ? await getRevenueSnapshot(businessId, w.start, tz).then(r => ({ ...r, start_date: r.date, end_date: r.date }))
      : await getRevenueForRange(businessId, w.start, w.end, tz)
    // REPAIR-6 P8 — no row-cap guard here any more. It said "unknown" for any window with ≥ the row cap
    // of sales, which was right while the revenue helpers summed ONE request. Since FIX-ROSTER-TZ P2 they
    // page by keyset through the whole window and THROW on a failed page or a runaway loop — they never
    // return a partial sum — so a returned figure is the exact sum and is shown. A throw still lands in
    // fact() and makes this window unknown: "unknown" now means a read failed, nothing else.
    // (The stock and timesheet reads below are single requests, so their cap guards stay.)
    return {
      revenue: Math.round(s.revenue * 100) / 100,
      transaction_count: s.transaction_count,
      start_date: s.start_date, end_date: s.end_date,
      window_start: s.window_start, window_end: s.window_end,
      computed_at: s.computed_at,
    }
  })

  const [
    biz, counts, today, wtd, d7, d28, mtd, lastCompleted, newestSale,
    stock, labour, costs, enrolled, hours, sub,
  ] = await Promise.all([
    fact(['business.name', 'business.location', 'loyalty.enabled', 'plan.tier'], unknown, async () => must(
      await db.from('businesses')
        .select('name, industry, suburb, city, business_state, postcode, country, plan, loyalty_enabled, loyalty_program_name')
        .eq('id', businessId).limit(1).maybeSingle(),
      'businesses',
    ) as Record<string, unknown> | null),
    fact(['lifecycle', 'catalogue.active_products', 'staff.count'], unknown, () => readLifecycleCounts(businessId, tz, db)),
    takingsOf('today'), takingsOf('week_to_date'), takingsOf('last_7d'), takingsOf('last_28d'), takingsOf('month_to_date'),
    fact(['last_completed_sale_at'], unknown, async () => {
      const rows = must(await db.from('pos_sales').select('created_at').eq('business_id', businessId).eq('status', 'completed')
        .order('created_at', { ascending: false }).limit(1), 'last completed sale') as Array<{ created_at: string }> | null
      return rows?.[0]?.created_at ?? null
    }),
    readNewestSaleAt(businessId, db).catch(e => { console.error('[snapshot] watermark read failed:', (e as Error).message); return undefined }),
    fact(['catalogue.stock_lines_with_reorder_level', 'catalogue.low_stock_lines'], unknown, async () => {
      const all = (must(await db.from('pos_outlet_inventory').select('product_id, items_on_hand, items_reorder_level, pos_products(track_stock, track_inventory)')
        .eq('business_id', businessId).not('items_reorder_level', 'is', null).limit(cap), 'pos_outlet_inventory') ?? []) as Array<{ product_id: string; items_on_hand: number | null; items_reorder_level: number | null; pos_products?: StockFlags | null }>
      const rows = all.filter(r => isStockTracked(r.pos_products ?? {})) // TILL-FIX-1 P1
      if (all.length >= cap) throw new Error(`stock lines hit the row cap (${cap})`)
      const low = rows.filter(r => r.items_on_hand != null && r.items_reorder_level != null && Number(r.items_on_hand) <= Number(r.items_reorder_level))
      return {
        lines: rows.length,
        low: low.length,
        sample: low.slice(0, LOW_STOCK_SAMPLE).map(r => ({ product_id: r.product_id, on_hand: Number(r.items_on_hand), reorder_level: Number(r.items_reorder_level) })),
      }
    }),
    fact(['labour_7d'], unknown, async () => {
      const rows = (must(await db.from('pos_timesheets').select('clock_in, clock_out, hours_worked, total_pay_cents')
        .eq('business_id', businessId).gte('clock_in', labourStartIso).limit(cap), 'pos_timesheets') ?? []) as Array<{ clock_in: string; clock_out: string | null; hours_worked: number | string | null; total_pay_cents: number | null }>
      if (rows.length >= cap) throw new Error(`timesheets hit the row cap (${cap})`)
      // Only shifts whose clock-in falls on one of the seven venue days count.
      const inWindow = rows.filter(r => { const d = businessNow(tz, new Date(r.clock_in)).date; return d >= win.last_7d.start && d <= win.last_7d.end })
      const closed = inWindow.filter(r => r.clock_out)
      const hoursKnown = closed.every(r => r.hours_worked != null && Number.isFinite(Number(r.hours_worked)))
      const payKnown = closed.every(r => r.total_pay_cents != null && Number.isFinite(Number(r.total_pay_cents)))
      return {
        closed: closed.length,
        open: inWindow.length - closed.length,
        hours: hoursKnown ? Math.round(closed.reduce((s, r) => s + Number(r.hours_worked), 0) * 100) / 100 : null,
        cost: payKnown ? Math.round(closed.reduce((s, r) => s + Number(r.total_pay_cents), 0)) / 100 : null,
      }
    }),
    fact(['costs'], unknown, async () => {
      const ids = ((must(await allRows(db.from('pos_products').select('id').eq('business_id', businessId).eq('is_active', true).order('id')), 'active products') ?? []) as Array<{ id: string }>).map(r => r.id)
      const resolved = await resolveCostBatch(db as never, businessId, null)
      if (ids.length > 0 && !ids.some(id => resolved.has(id))) throw new Error('cost resolution returned no entry for any active product (read failed)')
      let recorded = 0, catalogue = 0
      for (const id of ids) {
        const src = resolved.get(id)?.source
        if (src && RECORDED_TIERS.has(src)) recorded++
        else if (src === 'catalogue') catalogue++
      }
      return { active: ids.length, recorded, catalogue }
    }),
    fact(['loyalty.enrolled_members'], unknown, async () => mustCount(
      await db.from('pos_customers').select('id', { count: 'exact', head: true })
        .eq('business_id', businessId).not('loyalty_identity_id', 'is', null).is('deleted_at', null),
      'loyalty members',
    )),
    fact(['trading_hours'], unknown, async () => (must(await db.from('business_hours').select('day_of_week, open_time, close_time, is_closed')
      .eq('business_id', businessId).order('day_of_week', { ascending: true }).limit(14), 'business_hours') ?? []) as Array<{ day_of_week: number; open_time: string | null; close_time: string | null; is_closed: boolean | null }>),
    fact(['plan.tier'], unknown, async () => (must(await db.from('business_subscriptions').select('tier').eq('business_id', businessId).eq('status', 'active')
      .limit(1).maybeSingle(), 'business_subscriptions') as { tier?: string | null } | null)),
  ])

  // The newest-sale watermark failing is not a fact the owner sees; it only means the next read
  // will rebuild (a null watermark is always older than any sale).
  const salesWatermark = newestSale === undefined ? null : newestSale

  const lifecycle = counts ? deriveLifecycle(counts, tz, now) : null
  const b = biz as Record<string, unknown> | null
  const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null)
  const industry = industryFacts({ industry: str(b?.industry) })
  if (biz === null && !unknown.has('business.name')) unknown.add('business.name')

  const tier = str((sub as { tier?: unknown } | null)?.tier) ?? str(b?.plan)
  const planSource = str((sub as { tier?: unknown } | null)?.tier) ? 'subscription' : str(b?.plan) ? 'businesses.plan' : null
  if (!tier) unknown.add('plan.tier')

  const labourWin = win.last_7d
  if (labour && labour.hours === null) unknown.add('labour_7d.hours')
  if (labour && labour.cost === null) unknown.add('labour_7d.cost')

  const costShare = costs ? costKnownShare(costs.active, costs.recorded) : null
  if (costs && costShare === null) unknown.add('costs.known_share_pct')

  const facts: SnapshotFacts = {
    schema: SNAPSHOT_SCHEMA_VERSION,
    business: {
      name: str(b?.name),
      industry: industry.industry,
      industry_effective: industry.industry_effective,
      timezone: tz,
      venue_date: businessNow(tz, now).date,
      location: b ? { suburb: str(b.suburb), city: str(b.city), state: str(b.business_state), postcode: str(b.postcode), country: str(b.country) } : null,
    },
    lifecycle_counts: counts,
    lifecycle: lifecycle ? { stage: lifecycle.stage, stage_fact: lifecycle.stage_fact, next_steps: lifecycle.next_steps.map(s => s.key) } : null,
    takings: { today, week_to_date: wtd, last_7d: d7, last_28d: d28, month_to_date: mtd },
    catalogue: {
      active_products: counts?.product_count ?? null,
      stock_lines_with_reorder_level: stock?.lines ?? null,
      low_stock_lines: stock?.low ?? null,
      low_stock_sample: stock?.sample ?? [],
    },
    staff: { count: counts?.staff_count ?? null },
    labour_7d: {
      start_date: labourWin.start, end_date: labourWin.end,
      closed_shifts: labour?.closed ?? null, open_shifts: labour?.open ?? null,
      hours: labour?.hours ?? null, cost: labour?.cost ?? null,
    },
    costs: {
      active_products: costs?.active ?? null, recorded: costs?.recorded ?? null, catalogue_estimate: costs?.catalogue ?? null,
      no_cost: costs ? costs.active - costs.recorded - costs.catalogue : null, known_share_pct: costShare,
    },
    loyalty: {
      enabled: b ? b.loyalty_enabled === true : null,
      program_name: str(b?.loyalty_program_name),
      enrolled_members: enrolled,
    },
    trading_hours: {
      days_set: hours ? hours.length : null,
      days: (hours ?? []).map(h => ({ day_of_week: h.day_of_week, open: h.open_time, close: h.close_time, closed: h.is_closed === true })),
    },
    plan: { tier, source: planSource },
  }

  return {
    business_id: businessId,
    schema_version: SNAPSHOT_SCHEMA_VERSION,
    facts,
    last_completed_sale_at: lastCompleted ?? null,
    sales_watermark_at: salesWatermark,
    computed_at: now.toISOString(),
    compute_ms: Math.max(0, Date.now() - t0),
    unknown_fields: [...unknown].sort(),
  }
}

/** Newest sale of ANY status (a refund row or a held cart moves the watermark too). Indexed read. */
async function readNewestSaleAt(businessId: string, db: Db): Promise<string | null> {
  const r = await db.from('pos_sales').select('created_at').eq('business_id', businessId).order('created_at', { ascending: false }).limit(1)
  const rows = must(r, 'newest sale') as Array<{ created_at: string }> | null
  return rows?.[0]?.created_at ?? null
}

/* ── storage ───────────────────────────────────────────────────────────────────────────────── */

const FACTS_MAX_BYTES = 65536

/** Upserts the row. Returns false (and logs) on failure — a write failure never fails a read. */
export async function storeBusinessSnapshot(s: BusinessSnapshot, db: Db = supabaseAdmin): Promise<boolean> {
  const bytes = Buffer.byteLength(JSON.stringify(s.facts), 'utf8')
  if (bytes > FACTS_MAX_BYTES) {
    console.error('[snapshot] facts exceed the 64 KB column cap; not stored', s.business_id, bytes)
    return false
  }
  const { error } = await db.from('aria_business_snapshots').upsert({
    business_id: s.business_id,
    schema_version: s.schema_version,
    facts: s.facts,
    last_completed_sale_at: s.last_completed_sale_at,
    sales_watermark_at: s.sales_watermark_at,
    computed_at: s.computed_at,
    compute_ms: s.compute_ms,
    unknown_fields: [...s.unknown_fields],
  }, { onConflict: 'business_id' })
  if (error) { console.error('[snapshot] upsert failed:', s.business_id, error.message); return false }
  return true
}

async function readStoredSnapshot(businessId: string, db: Db): Promise<BusinessSnapshot | null> {
  const { data, error } = await db.from('aria_business_snapshots')
    .select('business_id, schema_version, facts, last_completed_sale_at, sales_watermark_at, computed_at, compute_ms, unknown_fields')
    .eq('business_id', businessId).limit(1).maybeSingle()
  if (error) throw new Error('aria_business_snapshots read: ' + error.message)
  return (data as BusinessSnapshot | null) ?? null
}

/* ── the read path ─────────────────────────────────────────────────────────────────────────── */

export interface SnapshotRead {
  readonly snapshot: BusinessSnapshot
  /** 'stored' = served from the row; otherwise the reason it was rebuilt. */
  readonly served: 'stored' | string
  readonly ms: number
}

const inflight = new Map<string, Promise<BusinessSnapshot>>()

function rebuild(businessId: string, opts: BuildOptions): Promise<BusinessSnapshot> {
  const hit = inflight.get(businessId)
  if (hit) return hit
  const p = (async () => {
    const s = await buildBusinessSnapshot(businessId, opts)
    await storeBusinessSnapshot(s, opts.db ?? supabaseAdmin)
    return s
  })().finally(() => inflight.delete(businessId))
  inflight.set(businessId, p)
  return p
}

/**
 * Current facts for a business: the stored row when it is fresh, otherwise rebuilt (and stored).
 * Throws only when the stored row cannot be read AND the rebuild also throws — callers keep their
 * own fallback for that case.
 */
export async function getBusinessSnapshot(businessId: string, opts: BuildOptions = {}): Promise<SnapshotRead> {
  const t0 = Date.now()
  const db = opts.db ?? supabaseAdmin
  const now = opts.now ?? new Date()
  const [tz, stored, newest] = await Promise.all([
    opts.tz ? Promise.resolve(opts.tz) : resolveBusinessTimezone(businessId),
    readStoredSnapshot(businessId, db).catch(e => { console.error('[snapshot]', (e as Error).message); return null }),
    readNewestSaleAt(businessId, db).catch(() => undefined),
  ])
  // An unreadable watermark cannot prove the row fresh.
  const reason = newest === undefined ? 'watermark unreadable' : snapshotStaleReason(stored, newest, tz, now)
  if (stored && reason === null) return { snapshot: stored, served: 'stored', ms: Date.now() - t0 }
  const snapshot = await rebuild(businessId, { ...opts, db, tz, now })
  return { snapshot, served: reason ?? 'missing', ms: Date.now() - t0 }
}

/**
 * Called from `waitUntil` after a completed sale has been written and the response sent. Debounced:
 * a snapshot computed in the last AFTER_SALE_DEBOUNCE_MS is left alone (the read-time watermark check
 * will see the newer sale). Never throws.
 */
export async function refreshBusinessSnapshotAfterSale(businessId: string, opts: BuildOptions = {}): Promise<'refreshed' | 'debounced' | 'failed'> {
  try {
    const db = opts.db ?? supabaseAdmin
    const { data, error } = await db.from('aria_business_snapshots').select('computed_at').eq('business_id', businessId).limit(1).maybeSingle()
    if (error) throw new Error(error.message)
    const at = (data as { computed_at?: string } | null)?.computed_at
    const now = opts.now ?? new Date()
    if (at && now.getTime() - new Date(at).getTime() < AFTER_SALE_DEBOUNCE_MS) return 'debounced'
    await rebuild(businessId, { ...opts, db, now })
    return 'refreshed'
  } catch (e) {
    console.error('[snapshot] after-sale refresh failed (non-fatal):', businessId, (e as Error).message)
    return 'failed'
  }
}

/** Test seam. */
export function _clearSnapshotInflight(): void { inflight.clear() }

/** Re-exported for callers that want "today" in the same zone the snapshot used. */
export { todayAEST }
