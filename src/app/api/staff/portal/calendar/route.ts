export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
/** TEAM-2 — my shifts in my phone's calendar. GET: is it on. POST: make a new private address (shown once; the old one stops). DELETE: turn it off. */
import { NextResponse } from 'next/server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { resolvePortalIdentity } from '@/lib/staff/portal'
import { feedOn, makeFeed, stopFeed } from '@/lib/staff/roster-feed'

async function _GET() {
  const me = await resolvePortalIdentity()
  if (!me) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  return NextResponse.json(await feedOn(me.business_id, me.staff_member_id))
}
async function _POST() {
  const me = await resolvePortalIdentity()
  if (!me) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const r = await makeFeed(me.business_id, me.staff_member_id)
  return 'error' in r ? NextResponse.json({ error: r.error }, { status: 500 }) : NextResponse.json({ path: `/api/public/staff-calendar/${r.token}` }, { status: 201 })
}
async function _DELETE() {
  const me = await resolvePortalIdentity()
  if (!me) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const err = await stopFeed(me.business_id, me.staff_member_id)
  return err ? NextResponse.json({ error: err }, { status: 500 }) : NextResponse.json({ ok: true })
}
export const GET = withErrorCapture('staff/portal/calendar', _GET)
export const POST = withErrorCapture('staff/portal/calendar', _POST)
export const DELETE = withErrorCapture('staff/portal/calendar', _DELETE)
