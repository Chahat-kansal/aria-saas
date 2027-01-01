/** MS-BOOK — deposits kept on one trading day, by the same day as Made today. Server only. */
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { keptDeposits } from '@/lib/bookings/deposit-store'
import { dayRunsOver, tradingDate, tradingWindow } from './trading-day'

export async function keptOn(bid: string, at: string): Promise<{ cents: number; bookings: number }> {
  const [tz, over] = await Promise.all([resolveBusinessTimezone(bid), dayRunsOver(bid)]), day = tradingDate(new Date(at), tz, over), w = tradingWindow(day, day, tz, over)
  const kept = await keptDeposits(bid, w.start, new Date(Date.parse(w.end) + 1).toISOString()); let cents = 0; for (const k of kept) cents += k.cents
  return { cents, bookings: kept.length }
}
