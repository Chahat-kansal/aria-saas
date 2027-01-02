export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 120
/** M110 — ?business_id=&months=12: the lender pack. The owner only: it is the whole of the business's money on one page. Read only, no model. */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateQuery } from '@/lib/api/validate'
import { ownerRouteContext } from '@/lib/owner-app/owner-route'
import { requireOwner, resolveMembership } from '@/lib/access/membership'
import { loadLenderPack } from '@/lib/money/lender-pack'

const Query = z.object({ business_id: z.string().optional(), months: z.coerce.number().int().min(3).max(24).optional() })
async function _GET(req: Request) {
  const q = validateQuery(req, Query)
  if ('error' in q) return q.error
  const c = await ownerRouteContext(q.params.get('business_id'))
  if (!c.ok) return c.res
  const no = requireOwner(await resolveMembership(c.userId, c.businessId))
  if (no) return no
  return NextResponse.json(await loadLenderPack(c.businessId, Number(q.params.get('months') ?? 12)))
}
export const GET = withErrorCapture('money/lender-pack', _GET)
