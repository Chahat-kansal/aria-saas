export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
/** TEAM-3 — the staff member withdraws their written authorisation. Always allowed, at any time: nothing more comes off their pay under it, and requests not yet paid are cancelled. */
import { NextResponse } from 'next/server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { resolvePortalIdentity } from '@/lib/staff/portal'
import { withdrawAuthorisation } from '@/lib/staff/early-pay-store'

async function _POST() {
  const me = await resolvePortalIdentity()
  if (!me) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  return NextResponse.json({ ok: true, ...(await withdrawAuthorisation(me.business_id, me.staff_member_id)) })
}
export const POST = withErrorCapture('staff/early-pay/me/withdraw', _POST)
