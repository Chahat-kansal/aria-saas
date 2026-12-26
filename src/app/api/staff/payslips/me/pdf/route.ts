export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
/** TEAM-8 (bar 17) — one of the signed-in person's own pay slips as a PDF. A run they are not in is "not found", the same as one that does not exist. */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateQuery } from '@/lib/api/validate'
import { resolvePortalIdentity } from '@/lib/staff/portal'
import { myLeaveLeft, myPayslips } from '@/lib/staff/my-payslips'
import { payslipPdf } from '@/lib/staff/payslip-pdf'

const Q = z.object({ run: z.string().optional() }).passthrough()

async function _GET(req: Request) {
  const me = await resolvePortalIdentity()
  if (!me) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const q = validateQuery(req, Q)
  if ('error' in q) return q.error
  const slip = (await myPayslips(me.business_id, me.staff_member_id)).find(p => p.run_id === q.params.get('run'))
  if (!slip) return NextResponse.json({ error: 'That pay slip was not found.' }, { status: 404 })
  const file = payslipPdf(slip, await myLeaveLeft(me.business_id, me.staff_member_id))
  return new NextResponse(new Uint8Array(file), { headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="pay-slip-${slip.period.from}-to-${slip.period.to}.pdf"`, 'Cache-Control': 'private, no-store' } })
}
export const GET = withErrorCapture('staff/payslips/me/pdf', _GET)
