export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
/** MS-MONEY (M93d) — the shop's own Stripe: how it stands, start or carry on with Stripe's set-up, disconnect. Owner only. No account id is ever taken from the request. */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateBody, validateQuery } from '@/lib/api/validate'
import { ownerDoor } from '@/lib/payments/owner-door'
import { disconnect, refreshConnection, startConnect } from '@/lib/payments/shop-stripe'

const Query = z.object({ business_id: z.string().optional() }).passthrough()
const Body = z.object({ business_id: z.string(), action: z.enum(['start', 'disconnect']) }).strict()
async function _GET(req: Request) {
  const q = validateQuery(req, Query); if ('error' in q) return q.error
  const c = await ownerDoor(q.params.get('business_id')); if (!c.ok) return c.res
  try { return NextResponse.json(await refreshConnection(c.businessId)) } catch (e) { console.error('[payments/connect]', (e as Error).message); return NextResponse.json({ error: 'Stripe could not be checked just now. Please try again.' }, { status: 502 }) }
}
async function _POST(req: Request) {
  const parsed = await validateBody(req, Body); if ('error' in parsed) return parsed.error
  const c = await ownerDoor(parsed.data.business_id); if (!c.ok) return c.res
  if (parsed.data.action === 'disconnect') return NextResponse.json(await disconnect(c.businessId))
  const r = await startConnect(c.businessId)
  return 'url' in r ? NextResponse.json(r) : NextResponse.json({ error: r.error }, { status: r.status })
}
export const GET = withErrorCapture('payments/connect', _GET)
export const POST = withErrorCapture('payments/connect', _POST)
