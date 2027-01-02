export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
/** M169 — one past hire, for the owner to read: what they wrote then, and what happened since. Nothing is stored from it. */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateQuery } from '@/lib/api/validate'
import { teamGate } from '@/lib/staff/team-actor'
import { lookBack } from '@/lib/staff/hiring-store'

const Query = z.object({ id: z.string() }).passthrough()
async function _GET(req: Request) {
  const g = await teamGate(null)
  if ('denied' in g) return g.denied
  const qp = validateQuery(req, Query)
  if ('error' in qp) return qp.error
  const r = await lookBack(g.actor.businessId, qp.params.get('id') ?? '')
  return 'error' in r ? NextResponse.json({ error: r.error }, { status: r.status }) : NextResponse.json(r)
}
export const GET = withErrorCapture('staff/hiring/look-back', _GET)
