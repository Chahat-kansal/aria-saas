export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
// This job reads no cookies, so Next kept its database answers and gave the next run the same ones. Every run reads afresh.
export const fetchCache = 'force-no-store'
export const maxDuration = 120

import { allRows } from '@/lib/pos/read-all'
import { NextResponse } from 'next/server'
import { verifyCronAuth } from '@/lib/auth/cron'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { syncNotices } from '@/lib/staff/notices-store'
import { runAutoRosters } from '@/lib/staff/auto-roster-run'
import { tellOwnerLate, venuesWantingLateAlerts } from '@/lib/staff/late-alert'

/**
 * TEAM-2 — every 15 minutes: for each venue where someone has a staff login, notice what changed (a published roster, an
 * answered leave request, a certificate about to lapse) and release the notices whose time has come. No model call.
 * One venue failing never stops the next.
 */
async function _GET(req: Request) {
  const denied = verifyCronAuth(req)
  if (denied) return denied
  const started = new Date().toISOString()
  const { data, error } = await allRows(supabaseAdmin.from('staff_members').select('business_id').not('user_id', 'is', null).eq('portal_enabled', true).eq('status', 'active').order('id'))
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  const venues = [...new Set(((data ?? []) as Array<{ business_id: string }>).map(r => r.business_id))]
  let created = 0, released = 0, pushed = 0
  const errors: string[] = []
  for (const id of venues) {
    try { const r = await syncNotices(id); created += r.created; released += r.released; pushed += r.pushed } catch (e) { errors.push(`${id}: ${(e as Error).message}`) }
  }
  // TEAM-3 — owners who asked to be told when someone has not clocked in. Off for everyone until they switch it on.
  let late = 0
  try { for (const id of await venuesWantingLateAlerts()) try { late += await tellOwnerLate(id) } catch (e) { errors.push(`late ${id}: ${(e as Error).message}`) } } catch (e) { errors.push('late: ' + (e as Error).message) }
  // TEAM-5 — rosters that build themselves, for owners who switched that on. Off for everyone until then.
  let rosters = { built: 0, published: 0 }
  try { const r = await runAutoRosters(); rosters = { built: r.built, published: r.published }; errors.push(...r.errors.map(x => 'roster ' + x)) } catch (e) { errors.push('roster: ' + (e as Error).message) }
  const { error: logErr } = await supabaseAdmin.from('cron_logs').insert({ job_name: 'staff-notices', started_at: started, finished_at: new Date().toISOString(), businesses_processed: venues.length, status: errors.length === venues.length && venues.length ? 'failed' : 'completed', errors: errors.length })
  if (logErr) console.error('[staff-notices] cron_logs insert refused:', logErr.message)
  if (errors.length) console.error('[staff-notices]', errors.join(' | '))
  return NextResponse.json({ venues: venues.length, created, released, pushed, late, rosters, errors: errors.length })
}

export const GET = _GET
