export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateBody, zId } from '@/lib/api/validate'
import { logTeamUse, routeGate } from '@/lib/staff/team-actor'
import { rollbackAction } from '@/lib/aria/ask/action-rollback'

/** M90 — the last saved draft of a week, taken back. Whoever may edit the roster may undo a roster save, and nothing else. */
async function _POST(req: Request) {
  const g = await routeGate('edit_roster')
  if ('denied' in g) return g.denied
  const parsed = await validateBody(req, z.object({ log_id: zId }))
  if ('error' in parsed) return parsed.error
  { const refused = await logTeamUse(g.actor, 'edit_roster', 'Undid a saved roster draft', { type: 'pos_rosters' }); if (refused) return refused }
  const r = await rollbackAction(String(parsed.data.log_id), g.bid, String(g.actor.userId), { name: g.actor.name, only: 'roster_saved' })
  return NextResponse.json(r, { status: r.ok ? 200 : 409 })
}
export const POST = withErrorCapture('staff/roster/undo', _POST)
