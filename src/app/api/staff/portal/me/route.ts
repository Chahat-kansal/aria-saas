export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { resolvePortalIdentity } from '@/lib/staff/portal'
import { loadLeaveBalances } from '@/lib/staff/leave-balance'

async function _GET(_req: Request) {
  const identity = await resolvePortalIdentity()
  if (!identity) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const balances = await loadLeaveBalances(identity.business_id, identity.staff_member_id)
  return NextResponse.json({ identity, balances })
}

export const GET = withErrorCapture('staff/portal/me', _GET)
