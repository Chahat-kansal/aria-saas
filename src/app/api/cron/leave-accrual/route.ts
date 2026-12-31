export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

/**
 * TEAM-3 — the nightly leave job (dispatcher h01), rebuilt.
 *
 * WHAT IT WAS: every night it gave each full-time and part-time person 20/365 of a day of annual leave whatever hours they
 * worked, by inserting a negative staff_leave row and bumping staff_members.leave_balance_days. No screen read either, the
 * part-time figure was wrong (leave follows ordinary hours), and its write errors were never checked.
 *
 * WHAT IT IS: for each business with at least one balance the owner has set, it works out what has built up since that figure
 * under the National Employment Standards (leave-accrual.ts) and keeps it in staff_leave_balances.accrued_days. It recomputes
 * from the owner's date every time, so a missed or repeated night changes nothing. It writes no leave rows.
 */
import { allRows } from '@/lib/pos/read-all'
import { NextResponse } from 'next/server'
import { verifyCronAuth } from '@/lib/auth/cron'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { runLeaveAccrual } from '@/lib/staff/leave-balance'

export async function GET(req: Request) {
  const denied = verifyCronAuth(req)
  if (denied) return denied
  const { data, error } = await allRows(supabaseAdmin.from('staff_leave_balances').select('business_id').order('id'))
  if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 })
  const businesses = [...new Set(((data ?? []) as Array<{ business_id: string }>).map(r => r.business_id))]
  let updated = 0, unchanged = 0, skipped = 0
  const failed: Array<{ business_id: string; error: string }> = []
  for (const bid of businesses) {
    try { const r = await runLeaveAccrual(bid); updated += r.updated; unchanged += r.unchanged; skipped += r.skipped.length }
    catch (e) { failed.push({ business_id: bid, error: e instanceof Error ? e.message : String(e) }) }
  }
  return NextResponse.json({ ok: failed.length === 0, businesses: businesses.length, updated, unchanged, skipped, failed }, { status: failed.length ? 500 : 200 })
}
