export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * TEAM-7 (bars 22 and 23) — one person's timecard for one week. The owner, or a staff member the owner has let approve
 * timesheets. Dollar figures are blanked for a manager without "see pay rates" (hidePay); hours never are.
 */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { validateQuery } from '@/lib/api/validate'
import { hidePay, may, routeGate } from '@/lib/staff/team-actor'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { loadTimecard } from '@/lib/staff/timesheet-card-load'

// The handler keeps its own words for a missing week or person.
const TimecardQuery = z.object({ week_start: z.string().optional(), staff: z.string().optional() }).passthrough()
const YMD = /^\d{4}-\d{2}-\d{2}$/

async function _GET(req: Request) {
  const g = await routeGate('approve_timesheets')
  if ('denied' in g) return g.denied
  const asked = validateQuery(req, TimecardQuery)
  if ('error' in asked) return asked.error
  const q = asked.params, week = q.get('week_start') ?? '', staff = q.get('staff') ?? ''
  if (!YMD.test(week) || !staff) return NextResponse.json({ error: 'week_start and staff required' }, { status: 400 })
  const card = await loadTimecard(g.bid, staff, week, { viewerStaffId: g.actor.staffId })
  if (!card) return NextResponse.json({ error: 'That person is not on your team.' }, { status: 404 })
  return NextResponse.json(hidePay(g.actor, { ...card, sees_pay: may(g.actor, 'see_pay_rates'), is_owner: g.actor.kind === 'owner' }))
}

export const GET = withErrorCapture('staff/timesheets/timecard', _GET)
