export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
/** TEAM-3 — why the sales forecast for a week is up or down. READ-ONLY. */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateQuery } from '@/lib/api/validate'
import { addDaysYmd } from '@/lib/date-au'
import { mondayOf } from '@/lib/staff/schedule-week'
import { teamGate } from '@/lib/staff/team-actor'
import { loadOutlook } from '@/lib/staff/outlook'

async function _GET(req: Request) {
  const g = await teamGate('edit_roster')
  if ('denied' in g) return g.denied
  const qp = validateQuery(req, z.object({ week_start: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }).passthrough())
  if ('error' in qp) return qp.error
  const week = mondayOf(String(qp.params.get('week_start')))
  return NextResponse.json({ days: await loadOutlook(g.actor.businessId, week, addDaysYmd(week, 6)) })
}
export const GET = withErrorCapture('staff/roster/outlook', _GET)
