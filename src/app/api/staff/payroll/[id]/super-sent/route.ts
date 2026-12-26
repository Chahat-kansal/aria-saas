export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
/** M15 — whoever runs pay says super has been sent for people on a run, and on which day, or takes that back. It moves no money and tells no fund. */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateBody } from '@/lib/api/validate'
import { logTeamUse, routeGate } from '@/lib/staff/team-actor'
import { markSuperSent } from '@/lib/staff/pay-super-load'

const Body = z.object({ /** The day it was sent; null takes the mark off. */ on: z.string().nullable(), /** Names as the run lists them. Left out = everybody still to be sent. */ people: z.array(z.string()).max(500).nullish() }).passthrough()

async function _POST(req: Request, { params }: { params: { id: string } }) {
  const g = await routeGate('run_pay')
  if ('denied' in g) return g.denied
  const parsed = await validateBody(req, Body)
  if ('error' in parsed) return parsed.error
  const { on, people } = parsed.data
  { const refused = await logTeamUse(g.actor, 'run_pay', on ? `Marked super on a pay run as sent on ${on.slice(0, 10)}` : 'Took the "super sent" mark off a pay run', { type: 'payroll_runs', id: params.id }); if (refused) return refused }
  const r = await markSuperSent(g.bid, params.id, on, people ?? null)
  return 'error' in r ? NextResponse.json({ error: r.error }, { status: r.status }) : NextResponse.json({ ok: true, sent_on: on, people: r.people })
}
export const POST = withErrorCapture('staff/payroll/[id]/super-sent', _POST)
