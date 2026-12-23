export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
/** TEAM-3 — one person's last eight weeks against the roster, in a sentence. Owner only. */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateQuery } from '@/lib/api/validate'
import { loadTeam } from '@/lib/staff/people-store'
import { timekeeping } from '@/lib/staff/report-data'
import { teamGate } from '@/lib/staff/team-actor'

async function _GET(req: Request) {
  const g = await teamGate(null)
  if ('denied' in g) return g.denied
  const qp = validateQuery(req, z.object({ id: z.string().max(40) }).passthrough())
  if ('error' in qp) return qp.error
  const id = String(qp.params.get('id'))
  if (!(await loadTeam(g.actor.businessId)).some(p => p.id === id)) return NextResponse.json({ error: 'That person is not on your team.' }, { status: 404 })
  return NextResponse.json({ words: await timekeeping(g.actor.businessId, id) })
}
export const GET = withErrorCapture('staff/people/record', _GET)
