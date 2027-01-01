/**
 * FIX-SWEEP-A PHASE 12 — sales grouped by the VENUE's calendar day.
 *
 * The dashboard's 7-day chart and its live pulse grouped sales with `created_at.slice(0, 10)` and
 * built their date keys with `new Date().toISOString()` — UTC days. In Melbourne (UTC+11 in summer)
 * every sale before 11 am landed on the previous day, and "today" did not start until 11 am.
 *
 * Pure: `/api/pos/reports` (server) builds the series with this; the dashboard reads it. The rows it
 * receives have already been filtered by the revenue rail (`REPORTABLE_STATUSES` — completed, plus
 * refunds as negative rows), so a day's total is net sales, the same figure the summary reports.
 */
import { businessNow, addDaysYmd } from '@/lib/date-au'

export interface DayTotal { date: string; revenue: number; count: number }

/** Every row's venue-local YYYY-MM-DD, summed per day. With `fill`, every day from..to appears (0 when empty). */
export function venueDailySeries(
  rows: Array<{ created_at: string; total_amount?: number | null }>,
  tz: string | null | undefined,
  fill?: { from: string; to: string },
  /** Minutes past midnight the shop's day runs. */
  over = 0,
): DayTotal[] {
  const byDay = new Map<string, DayTotal>()
  if (fill) {
    for (let d = fill.from; d <= fill.to; d = addDaysYmd(d, 1)) byDay.set(d, { date: d, revenue: 0, count: 0 })
  }
  for (const r of rows) {
    if (!r.created_at) continue
    const day = businessNow(tz, over ? new Date(Date.parse(r.created_at) - over * 60_000) : new Date(r.created_at)).date
    const cur = byDay.get(day) ?? { date: day, revenue: 0, count: 0 }
    cur.revenue += Number(r.total_amount ?? 0)
    cur.count += 1
    byDay.set(day, cur)
  }
  return [...byDay.values()].sort((a, b) => a.date.localeCompare(b.date))
}

/**
 * The dashboard pulse, from one venue-day series ending today. The windows are the ones the pulse
 * already used (it asked for from = 7 days ago … to = today, and 14 … 7 days ago, both inclusive), now
 * counted in venue days. Days missing from the series count as 0.
 */
export function pulseFromSeries(daily: DayTotal[], today: string): {
  todayRevenue: number; todayCount: number; week: number; lastWeek: number; todayLastWeek: number
} {
  const at = new Map(daily.map(d => [d.date, d]))
  const sum = (fromBack: number, toBack: number) => {
    let s = 0
    for (let k = fromBack; k >= toBack; k--) s += at.get(addDaysYmd(today, -k))?.revenue ?? 0
    return s
  }
  return {
    todayRevenue: at.get(today)?.revenue ?? 0,
    todayCount: at.get(today)?.count ?? 0,
    week: sum(7, 0),
    lastWeek: sum(14, 7),
    todayLastWeek: at.get(addDaysYmd(today, -7))?.revenue ?? 0,
  }
}
