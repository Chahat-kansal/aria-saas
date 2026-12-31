export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 120
/**
 * TEAM-3 — nightly: for each business whose owner has switched on "clean timesheets approve themselves", approve the ones
 * inside the owner's tolerance (timesheet-auto.ts). Businesses that have not switched it on are not touched. Writes only
 * pos_timesheets rows of that business; sends nothing.
 */
import { allRows } from '@/lib/pos/read-all'
import { NextResponse } from 'next/server'
import { verifyCronAuth } from '@/lib/auth/cron'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { runAutoApprove } from '@/lib/staff/timesheet-auto'

export async function GET(req: Request) {
  const denied = verifyCronAuth(req)
  if (denied) return denied
  const { data, error } = await allRows(supabaseAdmin.from('agent_settings').select('business_id').eq('agent_type', 'team_rules').order('business_id'))
  if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 })
  let approved = 0, on = 0
  const failed: Array<{ business_id: string; error: string }> = []
  for (const bid of [...new Set(((data ?? []) as Array<{ business_id: string }>).map(r => r.business_id))]) {
    try { const r = await runAutoApprove(bid); if (r.on) on++; approved += r.approved }
    catch (e) { failed.push({ business_id: bid, error: e instanceof Error ? e.message : String(e) }) }
  }
  return NextResponse.json({ ok: failed.length === 0, businesses_on: on, approved, failed }, { status: failed.length ? 500 : 200 })
}
