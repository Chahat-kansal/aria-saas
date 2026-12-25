export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
/** TEAM-7 — who is in now. READS ONLY. The owner, or a manager the owner lets edit the roster; phone numbers go to the owner alone. */
import { NextResponse } from 'next/server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { routeGate } from '@/lib/staff/team-actor'
import { loadWhosIn } from '@/lib/staff/whos-in-load'

async function _GET(_req: Request) {
  const g = await routeGate('edit_roster')
  if ('denied' in g) return g.denied
  return NextResponse.json(await loadWhosIn(g.bid, g.actor.kind === 'owner'))
}
export const GET = withErrorCapture('staff/whos-in', _GET)
