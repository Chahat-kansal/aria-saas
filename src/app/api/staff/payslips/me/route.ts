export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
/** TEAM-3 — a staff member's own pay slips, from approved pay runs. The server finds the person from their login and returns only their own line: nobody else's pay leaves it. */
import { NextResponse } from 'next/server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { resolvePortalIdentity } from '@/lib/staff/portal'
import { myPayslips } from '@/lib/staff/my-payslips'

async function _GET() {
  const me = await resolvePortalIdentity()
  if (!me) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const payslips = await myPayslips(me.business_id, me.staff_member_id)
  return NextResponse.json({ payslips })
}
export const GET = withErrorCapture('staff/payslips/me', _GET)
