export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { dayRunsOver, tradingDate, tradingWindow } from '@/lib/money/trading-day'
import { addDaysYmd, todayAEST } from '@/lib/date-au'
import { getRevenueForWindow } from '@/lib/aria/revenue-snapshot'
import { NextResponse } from 'next/server'
import { withErrorCapture, withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'

async function _GET(_req: Request, _context: unknown, { businessId: bid }: BusinessContext) {
  const tz = await resolveBusinessTimezone(bid)
  // MS-MONEY — the same trading day as the rest of Home, when the shop closes after midnight.
  const over = await dayRunsOver(bid), day = over ? tradingDate(new Date(), tz, over) : todayAEST(tz)
  const on = (d: string) => { const w = tradingWindow(d, d, tz, over); return getRevenueForWindow(bid, w.start, w.end).then(r => r.revenue) }
  const [today, yesterday, lastWeek] = await Promise.all([on(day), on(addDaysYmd(day, -1)), on(addDaysYmd(day, -7))])

  return NextResponse.json({ today, yesterday, lastWeek })
}

export const GET = withBusinessContext('pos/revenue-comparison', _GET)
