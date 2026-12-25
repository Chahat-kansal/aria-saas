export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
/** TEAM-5 — each person's staff app, till and stock app access on one list. Owner only. READ-ONLY. */
import { NextResponse } from 'next/server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { loadLogins } from '@/lib/staff/logins'
import { ownerRoute } from '@/lib/staff/team-actor'

async function _GET() {
  const g = await ownerRoute()
  if ('denied' in g) return g.denied
  return NextResponse.json({ logins: await loadLogins(g.bid) })
}
export const GET = withErrorCapture('staff/logins', _GET)
