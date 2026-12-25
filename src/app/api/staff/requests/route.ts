export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
/** TEAM-7 — the one requests inbox. READS ONLY: answers go to /api/staff/leave/[id] and /api/staff/swap/[id]. The owner sees all of it; a manager the owner lets approve leave sees leave, never their own. */
import { NextResponse } from 'next/server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { loadInbox } from '@/lib/staff/requests-inbox'
import { routeGate } from '@/lib/staff/team-actor'

async function _GET(_req: Request) {
  const g = await routeGate('approve_leave')
  if ('denied' in g) return g.denied
  return NextResponse.json(await loadInbox(g.bid, { owner: g.actor.kind === 'owner', staffId: g.actor.staffId }))
}
export const GET = withErrorCapture('staff/requests', _GET)
