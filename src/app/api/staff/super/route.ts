export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
/** M15 — super owed for each pay and the last day it can reach the funds. POST records that the owner sent it; no money moves here. */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateBody } from '@/lib/api/validate'
import { logTeamUse, routeGate } from '@/lib/staff/team-actor'
import { loadSuper, markSuperSent } from '@/lib/staff/super-due-load'

const Body = z.object({ run_id: z.string().uuid(), /** null takes the mark off. */ sent_on: z.string().nullable() })

async function _GET() {
  const g = await routeGate('run_pay')
  if ('denied' in g) return g.denied
  return NextResponse.json(await loadSuper(g.bid))
}
async function _POST(req: Request) {
  const g = await routeGate('run_pay')
  if ('denied' in g) return g.denied
  const parsed = await validateBody(req, Body)
  if ('error' in parsed) return parsed.error
  const { run_id, sent_on } = parsed.data
  { const refused = await logTeamUse(g.actor, 'run_pay', sent_on ? `Marked super as sent on ${sent_on.slice(0, 10)}` : 'Took off the mark that super was sent', { type: 'payroll_runs', id: run_id }); if (refused) return refused }
  const no = await markSuperSent(g.bid, run_id, sent_on)
  return no ? NextResponse.json({ error: no.error }, { status: no.status }) : NextResponse.json({ ok: true })
}
export const GET = withErrorCapture('staff/super', _GET)
export const POST = withErrorCapture('staff/super', _POST)
