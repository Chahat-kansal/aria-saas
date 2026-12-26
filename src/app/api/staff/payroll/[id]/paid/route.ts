export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
/** TEAM-8 (bar 17) — whoever runs pay says the money has gone, and on which day. It moves no money. Staff pay slips say "Paid" from then on. */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateBody } from '@/lib/api/validate'
import { logTeamUse, routeGate } from '@/lib/staff/team-actor'
import { markPaid } from '@/lib/staff/pay-paid'

const Body = z.object({ on: z.string() }).passthrough()

async function _POST(req: Request, { params }: { params: { id: string } }) {
  const g = await routeGate('run_pay')
  if ('denied' in g) return g.denied
  const parsed = await validateBody(req, Body)
  if ('error' in parsed) return parsed.error
  { const refused = await logTeamUse(g.actor, 'run_pay', `Marked a pay run as paid on ${parsed.data.on.slice(0, 10)}`, { type: 'payroll_runs', id: params.id }); if (refused) return refused }
  const no = await markPaid(g.bid, params.id, parsed.data.on, new Date(), g.actor.userId)
  return no ? NextResponse.json({ error: no.error }, { status: no.status }) : NextResponse.json({ ok: true, paid_on: parsed.data.on })
}
export const POST = withErrorCapture('staff/payroll/[id]/paid', _POST)
