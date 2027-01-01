export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
/** MS-MONEY (M93d) — card payments taken online, and sending one back. Owner only. */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateBody, validateQuery } from '@/lib/api/validate'
import { ownerDoor } from '@/lib/payments/owner-door'
import { onlinePayments, refundOnline } from '@/lib/payments/refund'

const Query = z.object({ business_id: z.string().optional() }).passthrough()
const Body = z.object({ business_id: z.string(), kind: z.enum(['order', 'gift', 'topup']), id: z.string().uuid() })
async function _GET(req: Request) {
  const q = validateQuery(req, Query); if ('error' in q) return q.error
  const c = await ownerDoor(q.params.get('business_id')); return c.ok ? NextResponse.json({ payments: await onlinePayments(c.businessId) }) : c.res
}
async function _POST(req: Request) {
  const parsed = await validateBody(req, Body); if ('error' in parsed) return parsed.error
  const b = parsed.data, c = await ownerDoor(b.business_id); if (!c.ok) return c.res
  const r = await refundOnline(c.businessId, b.kind, b.id, c.userId)
  return r.ok ? NextResponse.json(r) : NextResponse.json({ error: r.error }, { status: r.status })
}
export const GET = withErrorCapture('payments/refunds', _GET)
export const POST = withErrorCapture('payments/refunds', _POST)
