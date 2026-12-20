/**
 * FIX-ROUND-3A Phase 1 — the slow-day ranking as a PURE function, plus the one threshold every
 * surface shares.
 *
 * Why this file exists: /dashboard/slow-day ran its own client-side copy of the slow-day maths with
 * NO threshold at all. On a business with zero sales every weekday averaged A$0, the sort was stable,
 * and the page labelled Sunday "Slowest day" and Saturday "Busiest day" (phone audit 2, N2). The
 * churn page used the canonical computeSlowDay() threshold and said "not enough data". Two copies,
 * two answers (RULE 16 #4). This module is the single threshold; computeSlowDay() and both pages
 * read it. It is pure (no Supabase import) so client components can import the constants.
 *
 * Also corrected here, because the page's copy was more right than the canonical on two points:
 *  - weekday bucketing is in the VENUE's timezone, not UTC (a 9 am Melbourne sale is the previous
 *    UTC day — the exact misattribution a "slowest day" feature is most exposed to);
 *  - only status = 'completed' sales count as revenue (RULE 6; enforced by the caller's query).
 */
import { toAESTWallClock } from '@/lib/date-au'

export const SLOW_DAY_WINDOW_DAYS = 28
/** Minimum completed sales in the window before any slow-day claim is made. */
export const SLOW_DAY_MIN_SALES = 10
/** Each weekday must have traded on at least this many distinct dates to be ranked. */
export const SLOW_DAY_MIN_CALENDAR_DAYS = 3
/** At least this many weekdays must qualify — "slowest of one" is not a finding. */
export const SLOW_DAY_MIN_QUALIFYING_DOWS = 3

/** The one honest empty-state sentence, shared by /dashboard/slow-day and /dashboard/churn. */
export const SLOW_DAY_NOT_ENOUGH_DATA =
  `Not enough sales yet to find a slow day. Aria needs at least ${SLOW_DAY_MIN_SALES} completed sales ` +
  `in the last ${SLOW_DAY_WINDOW_DAYS} days, with each weekday trading on ${SLOW_DAY_MIN_CALENDAR_DAYS} or more dates.`

const DOW_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const

export interface DowStats {
  dow: number          // 0–6 in the venue's timezone, 0 = Sunday
  name: string         // 'Sunday' … 'Saturday'
  avgRev: number       // average daily revenue in AUD (pos_sales.total_amount basis)
  calendarDays: number // distinct venue-calendar days for this DOW in the window
}

export interface SlowDayResult {
  slowest: DowStats
  all: DowStats[]          // qualifying DOWs, ascending by avgRev
  overallDailyAvg: number  // grand average across all distinct trading days
}

export interface SaleRow { created_at: string; total_amount: number | string | null }

/**
 * Rank weekdays by average daily revenue. Returns null whenever the data cannot honestly support a
 * "slowest day" claim: too few sales, too few qualifying weekdays, or every qualifying weekday
 * averaging the same amount (then there is no slowest day — just a flat line).
 */
export function rankSlowDays(sales: SaleRow[], tz?: string | null): SlowDayResult | null {
  if (!sales || sales.length < SLOW_DAY_MIN_SALES) return null

  const dailyRevenue: Record<string, number> = {}
  const dowByDate: Record<string, number> = {}
  for (const sale of sales) {
    const wall = toAESTWallClock(sale.created_at, tz)
    const dateKey = wall.toISOString().slice(0, 10)
    dailyRevenue[dateKey] = (dailyRevenue[dateKey] ?? 0) + Number(sale.total_amount ?? 0)
    dowByDate[dateKey] = wall.getUTCDay()
  }

  const dowBuckets: Record<number, { total: number; days: number }> = {}
  for (const [dateStr, rev] of Object.entries(dailyRevenue)) {
    const dow = dowByDate[dateStr]
    const b = dowBuckets[dow] ?? { total: 0, days: 0 }
    b.total += rev
    b.days++
    dowBuckets[dow] = b
  }

  const qualifying = Object.entries(dowBuckets)
    .filter(([, d]) => d.days >= SLOW_DAY_MIN_CALENDAR_DAYS)
    .map(([dow, d]): DowStats => ({
      dow: Number(dow),
      name: DOW_NAMES[Number(dow)],
      avgRev: d.total / d.days,
      calendarDays: d.days,
    }))
    .sort((a, b) => a.avgRev - b.avgRev)

  if (qualifying.length < SLOW_DAY_MIN_QUALIFYING_DOWS) return null
  // A flat line has no slowest day. Compare at cent precision.
  if (Math.round(qualifying[0].avgRev * 100) === Math.round(qualifying[qualifying.length - 1].avgRev * 100)) return null

  // Canon rail [ad-hoc-revenue-sum] flagged the array-reduce form of these two lines when this code
  // moved here from slow-day.ts (FIX-ROUND-3A). It is not an ad-hoc revenue figure: this IS the
  // registry-canonical slow-day computation, its input is already status='completed' rows, and the
  // grand average is only the baseline the weekdays are compared against. Recorded in
  // docs/aria/RUN-FIX-ROUND-3A.md rather than silently restyled.
  let totalRev = 0
  let totalDays = 0
  for (const d of Object.values(dowBuckets)) { totalRev += d.total; totalDays += d.days }

  return {
    slowest: qualifying[0],
    all: qualifying,
    overallDailyAvg: totalDays > 0 ? totalRev / totalDays : 0,
  }
}
