export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
/** M80-2 — the owner's choice to hide "Powered by Aria". Refused when the plan does not allow it. */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { validateBody } from '@/lib/api/validate'
import { requireOwner, resolveMembership } from '@/lib/access/membership'
import { readMark, saveMark } from '@/lib/brand/powered-by'

async function _GET(_req: Request, _c: unknown, { businessId }: BusinessContext) { return NextResponse.json(await readMark(businessId)) }
async function _PUT(req: Request, _c: unknown, { userId, businessId }: BusinessContext) {
  const no = requireOwner(await resolveMembership(userId, businessId)); if (no) return no
  const b = await validateBody(req, z.object({ hide: z.boolean() }))
  if ('error' in b) return b.error
  if (b.data.hide && !(await readMark(businessId)).allowed) return NextResponse.json({ error: 'Your plan shows “Powered by Aria”. The Pro plan can hide it.' }, { status: 403 })
  await saveMark(businessId, b.data.hide)
  return NextResponse.json(await readMark(businessId))
}
export const GET = withBusinessContext('brand/mark', _GET)
export const PUT = withBusinessContext('brand/mark', _PUT)
