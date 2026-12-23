export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
/** TEAM-3 — break times for the roster on screen. Hands back the same shifts with a time on each break that had none. Saves nothing. */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateBody } from '@/lib/api/validate'
import { AWARD_RULES } from '@/lib/staff/award-rules'
import { mealLimitHours, planBreaks } from '@/lib/staff/break-plan'
import { loadCoverHours } from '@/lib/staff/cover-rules'
import { loadAwardContext } from '@/lib/staff/roster'
import { usableShifts } from '@/lib/staff/roster-shape'
import { checkSite, loadSites } from '@/lib/staff/sites'
import { routeGate } from '@/lib/staff/team-actor'

const Body = z.object({ shifts: z.array(z.unknown()).max(500), outlet_id: z.string().nullish() }).passthrough()
async function _POST(req: Request) {
  const g = await routeGate('edit_roster')
  if ('denied' in g) return g.denied
  const parsed = await validateBody(req, Body)
  if ('error' in parsed) return parsed.error
  const site = await checkSite(g.bid, parsed.data.outlet_id)
  if (site === undefined) return NextResponse.json({ error: 'That site is not one of yours.' }, { status: 404 })
  const ctx = await loadAwardContext(g.bid), at = site ?? (await loadSites(g.bid))[0]?.id ?? null
  const { shifts } = usableShifts(parsed.data.shifts, ctx.timezone)
  return NextResponse.json({ shifts: planBreaks(shifts, at ? await loadCoverHours(g.bid, at) : [], mealLimitHours(ctx.awards.map(k => AWARD_RULES[k].breaks.max_without_meal_hours))) })
}
export const POST = withErrorCapture('staff/roster/breaks', _POST)
