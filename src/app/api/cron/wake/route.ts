export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const fetchCache = 'force-no-store'
export const maxDuration = 300

import { NextResponse } from 'next/server'
import { verifyCronAuth } from '@/lib/auth/cron'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { AGENT_EVENTS } from '@/lib/aria/agents/events'
import { lookForEvents } from '@/lib/aria/agents/wake'
import { stoppedShops } from '@/lib/aria/stop-all'
import { startStanding } from '../standing-jobs-scan/start'

/** An agent is not begun after this; what was seen is already kept, so the looks stop here too. */
const BUDGET_MS = 120_000

/** V13 — every five minutes: has a bill, a review, low stock or a missed clock-in woken an agent? One small read, and nothing more, when no shop has one. */
async function _GET(req: Request) {
  const denied = verifyCronAuth(req); if (denied) return denied
  const now = new Date()
  const { data, error } = await supabaseAdmin.from('aria_user_tasks').select('id, business_id, schedule, enabled, last_run_at, task_prompt, title, spec').in('schedule', AGENT_EVENTS.map(e => 'on_' + e)).eq('enabled', true).order('id').limit(1000)
  if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 })
  if (!data?.length) return NextResponse.json({ ok: true, waiting: 0, looked: 0, started: 0 })
  let halted: Set<string>
  try { halted = await stoppedShops(data.map(j => j.business_id as string)) } catch (e) { return NextResponse.json({ ok: false, error: (e as Error).message }, { status: 500 }) }
  const jobs = data.filter(j => !halted.has(j.business_id as string)), shops = [...new Set(jobs.map(j => j.business_id as string))]
  let looked = 0, started = 0
  // Shop by shop, so a slow one holds up only what comes after it, and that is looked at again in five minutes.
  for (const shop of shops) {
    if (Date.now() - now.getTime() > BUDGET_MS) break
    const r = await lookForEvents(jobs.filter(j => j.business_id === shop) as never[] as Array<(typeof jobs)[number] & { id: string; business_id: string; schedule: string; enabled: boolean; last_run_at: string | null }>, now, true)
    looked += r.looked
    for (const j of r.start) { await startStanding(j as never, now); started++ }
  }
  return NextResponse.json({ ok: true, waiting: jobs.length, looked, started })
}
export const GET = withErrorCapture('cron/wake', _GET)
