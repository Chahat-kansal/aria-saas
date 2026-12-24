export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { addDaysYmd, toAESTEnd, toAESTStart, todayAEST } from '@/lib/date-au'
import { allRows, orStop } from '@/lib/pos/read-all'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { NextResponse } from 'next/server'
import { withErrorCapture, withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'

async function sumSales(bid: string, from: string, to: string): Promise<number> {
  const { data } = await orStop(allRows(supabaseAdmin
    .from('pos_sales')
    .select('total_amount')
    .eq('business_id', bid)
    .eq('status', 'completed')
    .gte('created_at', from)
    .lte('created_at', to).order('id')))
  return (data ?? []).reduce((s, r) => s + (Number((r as { total_amount?: number }).total_amount) || 0), 0)
}

async function _GET(_req: Request, _context: unknown, { businessId: bid }: BusinessContext) {
  const tz = await resolveBusinessTimezone(bid)
  const day = todayAEST(tz)
  const on = (d: string) => sumSales(bid, toAESTStart(d, tz), toAESTEnd(d, tz))
  const [today, yesterday, lastWeek] = await Promise.all([on(day), on(addDaysYmd(day, -1)), on(addDaysYmd(day, -7))])

  return NextResponse.json({ today, yesterday, lastWeek })
}

export const GET = withBusinessContext('pos/revenue-comparison', _GET)
