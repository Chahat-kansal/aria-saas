export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
/**
 * TEAM-3 — early pay for the signed-in staff member (the staff app's wallet reads and writes here). The server finds the
 * person from their login; nothing in the request says who they are. GET: what is earned and available, or why not.
 * POST: ask for an amount, with the written authorisation typed in their own name.
 */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateBody, validateQuery } from '@/lib/api/validate'
import { resolvePortalIdentity } from '@/lib/staff/portal'
import { askEarlyPay, staffView } from '@/lib/staff/early-pay-store'

const Query = z.object({ amount_cents: z.string().optional() }).passthrough()
async function _GET(req: Request) {
  const me = await resolvePortalIdentity()
  if (!me) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const qp = validateQuery(req, Query)
  if ('error' in qp) return qp.error
  const v = await staffView(me.business_id, me.staff_member_id, new Date(), Number(qp.params.get('amount_cents')) || undefined)
  return v ? NextResponse.json(v) : NextResponse.json({ error: 'Staff record not found.' }, { status: 404 })
}

const Body = z.object({ amount_cents: z.number().int().positive(), authorise: z.literal(true), typed_name: z.string().min(2).max(80) })
async function _POST(req: Request) {
  const me = await resolvePortalIdentity()
  if (!me) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const parsed = await validateBody(req, Body)
  if ('error' in parsed) return parsed.error
  const r = await askEarlyPay(me.business_id, me.staff_member_id, parsed.data)
  return r.ok ? NextResponse.json({ id: r.id, status: r.status }, { status: 201 }) : NextResponse.json({ error: r.error }, { status: r.status })
}
export const GET = withErrorCapture('staff/early-pay/me', _GET)
export const POST = withErrorCapture('staff/early-pay/me', _POST)
