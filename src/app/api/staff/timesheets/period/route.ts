export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** TEAM-7 job 9 (bar 25) — close and lock the pay period a week is in. Owner only. There is no way to open one again here: a fix after closing is a correction. */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { ownerRoute } from '@/lib/staff/team-actor'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateBody } from '@/lib/api/validate'
import { closePeriod } from '@/lib/staff/payroll-periods'

const Body = z.object({ week_start: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }).passthrough()

async function _POST(req: Request) {
  const g = await ownerRoute()
  if ('denied' in g) return g.denied
  const parsed = await validateBody(req, Body)
  if ('error' in parsed) return parsed.error
  const r = await closePeriod(g.bid, parsed.data.week_start, g.user.id)
  return 'refused' in r ? NextResponse.json({ error: r.refused }, { status: r.status }) : NextResponse.json({ ok: true, period: r.closed })
}
export const POST = withErrorCapture('staff/timesheets/period', _POST)
