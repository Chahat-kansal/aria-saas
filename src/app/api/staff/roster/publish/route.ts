export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 30

import { NextResponse } from 'next/server'
import { logTeamUse, routeGate } from '@/lib/staff/team-actor'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { publishWeek } from '@/lib/staff/roster-publish'
import { checkSite } from '@/lib/staff/sites'
import { z } from 'zod'
import { validateBody } from '@/lib/api/validate'

// M21 — the week being published and its shifts. The handler keeps its own messages.
const PublishRosterBody = z.object({
  week_start: z.string().nullish(),
  shifts: z.array(z.unknown()).nullish(),
  /** TEAM-3 — the site this week is for, when there is more than one. */
  outlet_id: z.string().nullish(),
  /** TEAM-1 — true = tell everyone again. Omitted = only people whose shifts are new or moved since they were last told. */
  notify_all: z.boolean().nullish(),
  /** TEAM-7 — the week as this page loaded it. A page that is behind the saved week is refused (409 roster_changed), never published over it. */
  base: z.array(z.unknown()).nullish(),
}).passthrough()

async function _POST(req: Request) {
  // TEAM-3 — the owner as before, or a staff member the owner has let edit roster (team-actor.ts).
  const g = await routeGate('edit_roster')
  if ('denied' in g) return g.denied
  const { db: supabase, bid, actor } = g

  const parsed = await validateBody(req, PublishRosterBody)
  if ('error' in parsed) return parsed.error
  const body = parsed.data
  const weekStart = String(body.week_start ?? '')
  if (!weekStart) return NextResponse.json({ error: 'week_start required' }, { status: 400 })

  { const refused = await logTeamUse(actor, 'edit_roster', `Published the roster for the week of ${weekStart}`, { type: 'pos_rosters' }); if (refused) return refused }
  const site = await checkSite(bid, body.outlet_id)
  if (site === undefined) return NextResponse.json({ error: 'That site is not one of yours.' }, { status: 404 })
  const r = await publishWeek({ db: supabase, bid, weekStart, shifts: body.shifts, site, notifyAll: body.notify_all === true, by: { user_id: actor.userId, name: actor.name }, guarded: true, base: body.base })
  return NextResponse.json(r.body, { status: r.status })
}

export const POST = withErrorCapture('staff/roster/publish', _POST)
