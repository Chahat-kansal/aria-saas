export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
/** TEAM-5 — sales and hours per person over the same days. Owner only. READ-ONLY. ?days=7|30|90 */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateQuery } from '@/lib/api/validate'
import { loadPerformance } from '@/lib/staff/performance'
import { ownerRoute } from '@/lib/staff/team-actor'

async function _GET(req: Request) {
  const g = await ownerRoute()
  if ('denied' in g) return g.denied
  const qp = validateQuery(req, z.object({ days: z.enum(['7', '30', '90']) }).passthrough())
  if ('error' in qp) return qp.error
  return NextResponse.json(await loadPerformance(g.bid, Number(qp.params.get('days'))))
}
export const GET = withErrorCapture('staff/performance', _GET)
