export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 120

import { NextResponse } from 'next/server'
import { verifyCronAuth } from '@/lib/auth/cron'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { allRows } from '@/lib/pos/read-all'
import { stoppedShops } from '@/lib/aria/stop-all'
import { checkGoals } from '@/lib/aria/goals/weekly-run'
import { trackCron } from '../_lib/track-cron'

const BUDGET_MS = 60_000

/** V14 — runs every day, and each goal is looked at once a week: on Monday, or the first day after it. One shop at a time; what does not fit in its minute is done tomorrow. */
export async function GET(req: Request) {
  const denied = verifyCronAuth(req)
  if (denied) return denied
  const started = Date.now()
  const out = await trackCron('goal-check', async mark => {
    const { data, error } = await allRows<{ business_id: string }>(supabaseAdmin.from('aria_goals').select('id, business_id').eq('status', 'active').not('target_metric', 'is', null).order('id'))
    if (error) throw new Error('goals not read: ' + error.message)
    const shops = [...new Set((data ?? []).map(r => r.business_id))], halted = await stoppedShops(shops)
    let done = 0, checked = 0, raised = 0, unread = 0
    for (const id of shops.filter(s => !halted.has(s))) {
      if (Date.now() - started > BUDGET_MS) break
      try { const r = await checkGoals(id); checked += r.checked; if (r.raised) raised++ } catch (e) { unread++; console.error('[goal-check] a shop’s goals were not checked:', (e as Error).message) }
      done++
    }
    const totals = { shops: done, checked, raised, unread }
    mark({ rowsAffected: checked, metadata: totals })
    return totals
  })
  return NextResponse.json(out)
}
