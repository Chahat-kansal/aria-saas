export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

import { allRows } from '@/lib/pos/read-all'
import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { venueClock } from '@/lib/aria/proactive/schedule'
import { todayAEST } from '@/lib/date-au'
import { belowPar } from '@/lib/aria/watchers/parse'
import { pickShiftOpener, type OpenerFacts } from '@/lib/aria/opener/shift-opener'

/**
 * OTHER-AI-45 P6 — GET → { opener } — the one item Aria opens Ask with, picked on the venue's clock.
 * Business-scoped; reads only. A fact that fails to read is null, so nothing is built on it.
 */
async function _GET(_req: Request, _ctx: unknown, { businessId: bid }: BusinessContext) {
  const now = new Date()
  const since = new Date(now.getTime() - 7 * 86_400_000).toISOString()
  // SPEED-1 — the venue's zone is read beside the facts; none of these three reads needs it.
  const [tz, prods, dec, biz] = await Promise.all([
    resolveBusinessTimezone(bid),
    allRows(supabaseAdmin.from('pos_products').select('stock_quantity, reorder_point, low_stock_threshold').eq('business_id', bid).eq('is_active', true).not('track_stock', 'is', false).not('track_inventory', 'is', false).order('id')),
    supabaseAdmin.from('aria_autopilot_actions').select('id', { count: 'exact', head: true }).eq('business_id', bid).eq('status', 'pending').gte('created_at', since),
    supabaseAdmin.from('businesses').select('slug').eq('id', bid).maybeSingle(),
  ])
  const clock = venueClock(tz, now)
  if (prods.error) console.error('[aria/opener] stock read failed (unknown):', prods.error.message)
  if (dec.error) console.error('[aria/opener] decisions count failed (unknown):', dec.error.message)
  if (biz.error) console.error('[aria/opener] business read failed:', biz.error.message)
  let takings: number | null = null, sales: number | null = null
  if (clock.minutes >= 19 * 60) {
    try {
      const { getRevenueSnapshot } = await import('@/lib/aria/revenue-snapshot')
      const s = await getRevenueSnapshot(bid, todayAEST(tz), tz)
      takings = s.revenue; sales = s.transaction_count
    } catch (e) { console.error('[aria/opener] takings failed (unknown):', (e as Error).message) }
  }
  const facts: OpenerFacts = {
    low_stock: prods.error ? null : ((prods.data ?? []) as Array<{ stock_quantity: number | null; reorder_point: number | null; low_stock_threshold: number | null }>).filter(p => belowPar(p) === true).length,
    decisions: dec.error ? null : (dec.count ?? 0),
    takings_today: takings, sales_today: sales,
  }
  const slug = (biz.data?.slug as string | undefined) ?? null
  return NextResponse.json({ opener: pickShiftOpener(clock.minutes, facts, slug ? '/owner/' + slug + '/decisions' : '/dashboard/autopilot') })
}

export const GET = withBusinessContext('aria/opener', _GET)
