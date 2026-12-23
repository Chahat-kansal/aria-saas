export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
/** TEAM-3 — the owner's timesheet rule: whether clean timesheets approve themselves, and how many minutes from the roster still counts as clean. */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateBody } from '@/lib/api/validate'
import { teamGate } from '@/lib/staff/team-actor'
import { loadTeamRules, saveTeamRules } from '@/lib/staff/team-rules'

async function _GET() {
  const g = await teamGate('approve_timesheets', { ownerMustOwn: true })
  if ('denied' in g) return g.denied
  const r = await loadTeamRules(g.actor.businessId)
  return NextResponse.json({ auto_approve: r.timesheet_auto_approve, tolerance_min: r.timesheet_tolerance_min, can_change: g.actor.kind === 'owner' })
}

const Body = z.object({ auto_approve: z.boolean(), tolerance_min: z.number().int().min(1).max(30) })
async function _PUT(req: Request) {
  const g = await teamGate(null)
  if ('denied' in g) return g.denied
  const parsed = await validateBody(req, Body)
  if ('error' in parsed) return parsed.error
  const r = await saveTeamRules(g.actor.businessId, { timesheet_auto_approve: parsed.data.auto_approve, timesheet_tolerance_min: parsed.data.tolerance_min })
  return NextResponse.json({ ok: true, auto_approve: r.timesheet_auto_approve, tolerance_min: r.timesheet_tolerance_min })
}

export const GET = withErrorCapture('staff/timesheets/rules', _GET)
export const PUT = withErrorCapture('staff/timesheets/rules', _PUT)
