/**
 * Canonical slow-day computation — single source imported by ALL surfaces.
 * Registry definition: schema-registry.ts slow_day domain.
 *
 * Method: SUM(pos_sales.total_amount) per distinct VENUE calendar date (FIX-ROUND-3A; was UTC) →
 *         average of those daily totals per day-of-week → rank ascending.
 * Window: last 28 days (4 of each weekday, clean + recent).
 * Source: pos_sales.total_amount, eq('status','completed') (FIX-ROUND-3A; was neq voided), limit(3000).
 * DOW:    venue timezone (FIX-ROUND-3A; was UTC).
 * Threshold: see slow-day-rank.ts — ≥10 sales, ≥3 qualifying weekdays with ≥3 dates each, and
 *            not a flat line.
 *
 * Historical note: "Tuesday = $392.02/day" (ff5055a0) was verified under the old UTC/neq-voided
 * method; the figure is expected to move slightly under venue-day + completed-only.
 */

import { allRows } from '@/lib/pos/read-all'
import { supabaseAdmin } from '@/lib/supabase-admin'
import {
  rankSlowDays,
  SLOW_DAY_WINDOW_DAYS,
  SLOW_DAY_MIN_CALENDAR_DAYS,
  type DowStats,
  type SlowDayResult,
} from '@/lib/aria/slow-day-rank'

// FIX-ROUND-3A Phase 1 — the ranking and the threshold now live in slow-day-rank.ts (pure, so the
// client pages can share the threshold). Re-exported so existing importers keep working unchanged.
export { SLOW_DAY_WINDOW_DAYS, SLOW_DAY_MIN_CALENDAR_DAYS }
export type { DowStats, SlowDayResult }

/**
 * Compute the slowest day for a business using the registry canonical method.
 * Returns null when there is insufficient data (see rankSlowDays for the exact threshold).
 *
 * `tz` — the venue's IANA timezone (businesses.timezone). Omitted → the date-au default
 * (Australia/Melbourne), which is still the venue's calendar for every AU east-coast business and
 * is strictly better than the UTC bucketing this used before FIX-ROUND-3A.
 *
 * On a query error this logs loudly and returns null (as before — five callers, some inside
 * Promise.all, depend on it never throwing). Making it throw is listed for a later sprint; the
 * error is no longer discarded silently (RULE 7).
 */
export async function computeSlowDay(business_id: string, tz?: string | null): Promise<SlowDayResult | null> {
  const since = new Date(Date.now() - SLOW_DAY_WINDOW_DAYS * 24 * 60 * 60 * 1000).toISOString()

  // RULE 6 — real revenue is status = 'completed' (was neq 'voided', which counted parked drafts
  // and negative refund rows).
  const { data: sales, error } = await allRows(supabaseAdmin
    .from('pos_sales')
    .select('created_at,total_amount')
    .eq('business_id', business_id)
    .eq('status', 'completed')
    .gte('created_at', since).order('id'))
  if (error) {
    console.error('[computeSlowDay] pos_sales read failed', business_id, error.message)
    return null
  }

  return rankSlowDays((sales ?? []) as Array<{ created_at: string; total_amount: number | null }>, tz)
}
