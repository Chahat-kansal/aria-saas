export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
/** M214 — ?business_id=&product_id=: what happened to the amount sold at each past price change. The owner, or a manager the owner lets see reports. No model. */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateQuery } from '@/lib/api/validate'
import { ownerRouteContext } from '@/lib/owner-app/owner-route'
import { maySeeReports, resolveMembership } from '@/lib/access/membership'
import { loadPriceMoves } from '@/lib/pricing/price-moves-load'

const Query = z.object({ business_id: z.string().optional(), product_id: z.string().uuid() })
async function _GET(req: Request) {
  const q = validateQuery(req, Query)
  if ('error' in q) return q.error
  const c = await ownerRouteContext(q.params.get('business_id'))
  if (!c.ok) return c.res
  if (!maySeeReports(await resolveMembership(c.userId, c.businessId))) return NextResponse.json({ error: 'Only the owner, or a manager who may see reports, can see this.' }, { status: 403 })
  const id = q.params.get('product_id')!
  return NextResponse.json((await loadPriceMoves(c.businessId, [id])).get(id))
}
export const GET = withErrorCapture('pos/price-moves', _GET)
