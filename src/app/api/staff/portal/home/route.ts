export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { resolvePortalIdentity } from '@/lib/staff/portal'
import { loadHome } from '@/lib/staff/portal-home'

async function _GET(_req: Request) {
  const me = await resolvePortalIdentity()
  if (!me) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  // TEAM-8 — whose answer this is: the app's worker keeps it for them alone (public/staff-sw.js).
  return NextResponse.json(await loadHome(me), { headers: { 'X-Aria-For': me.staff_member_id } })
}

export const GET = withErrorCapture('staff/portal/home', _GET)
