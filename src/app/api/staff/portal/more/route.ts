export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { resolvePortalIdentity } from '@/lib/staff/portal'
import { loadMore } from '@/lib/staff/portal-more'

/** TEAM-8 — which of the pages under More have something in them for the signed-in staff member. */
async function _GET() {
  const me = await resolvePortalIdentity()
  if (!me) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  return NextResponse.json(await loadMore(me.business_id, me.staff_member_id))
}
export const GET = withErrorCapture('staff/portal/more', _GET)
