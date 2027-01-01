/** MS-MONEY — the shop's own today: its time zone, and its closing time when that is after midnight. Server only. */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { getRevenueForWindow, getRevenueSnapshot } from '@/lib/aria/revenue-snapshot'
import { addDaysYmd, toAESTEnd, toAESTStart, toAESTWallClock } from '@/lib/date-au'
import type { HoursRow } from '@/lib/trading-hours'
import { dayEndsAfterMidnight } from './made'

/** The trading date at an instant, `over` minutes past midnight being the end of a day. */
export const tradingDate = (now: Date, tz: string, over: number): string => toAESTWallClock(new Date(now.getTime() - over * 60_000).toISOString(), tz).toISOString().slice(0, 10)

/** How many minutes past midnight the shop's day runs, from its opening hours. 0 for ordinary hours. A failed read is midnight, and is logged. */
export async function dayRunsOver(businessId: string): Promise<number> {
  const { data, error } = await supabaseAdmin.from('business_hours').select('day_of_week, open_time, close_time, is_closed').eq('business_id', businessId)
  if (error) console.error('[trading-day] opening hours unread, midnight used:', error.message)
  return dayEndsAfterMidnight((Array.isArray(data) ? data : []) as HoursRow[])
}
/** The two ends of a trading date, both included. With `over` 0 these are exactly the calendar day's. */
export function tradingWindow(from: string, to: string, tz: string | null | undefined, over: number): { start: string; end: string } {
  const at = (iso: string) => over ? new Date(Date.parse(iso) + over * 60_000).toISOString() : iso
  return { start: at(toAESTStart(from, tz)), end: at(toAESTEnd(to, tz)) }
}

/** Sales so far on the shop's own day. Ordinary hours: exactly getRevenueSnapshot for the venue's date. */
export async function salesToday(businessId: string, now = new Date()): Promise<{ day: string; start: string; revenue: number; transaction_count: number }> {
  const tz = await resolveBusinessTimezone(businessId)
  const over = await dayRunsOver(businessId), day = tradingDate(now, tz, over), from = Date.parse(toAESTStart(day, tz)) + over * 60_000, start = new Date(from).toISOString()
  if (!over) { const s = await getRevenueSnapshot(businessId, day, tz); return { day, start, revenue: s.revenue, transaction_count: s.transaction_count } }
  return { day, start, ...(await getRevenueForWindow(businessId, start, new Date(Math.min(now.getTime(), Date.parse(toAESTStart(addDaysYmd(day, 1), tz)) + over * 60_000 - 1)).toISOString())) }
}
