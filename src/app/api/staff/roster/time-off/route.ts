export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60
/**
 * TEAM-5 — time off put straight onto the roster. It is a normal approved row in staff_leave, and the shifts it covers are marked. The owner, or a
 * manager holding BOTH permissions (approve leave, and edit the roster), never for themselves.
 */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateBody } from '@/lib/api/validate'
import { syncNotices } from '@/lib/staff/notices-store'
import { addTimeOff } from '@/lib/staff/shift-actions'
import { deny, isOwn, logTeamUse, may, OWN_RECORD, routeGate } from '@/lib/staff/team-actor'

const YMD = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const Body = z.object({
  staff_id: z.string().min(1).max(40), from: YMD, to: YMD, leave_type: z.enum(['annual', 'sick', 'personal', 'parental', 'long_service', 'unpaid', 'compassionate', 'other']),
  part: z.object({ from: z.string(), to: z.string() }).nullable(), note: z.string().max(300).nullable(), days: z.number().nullable(), open: z.boolean().optional(),
})
async function _POST(req: Request) {
  const g = await routeGate('approve_leave')
  if ('denied' in g) return g.denied
  if (!may(g.actor, 'edit_roster')) return deny('The owner has not let you edit the roster, so you cannot put time off on it.')
  const parsed = await validateBody(req, Body)
  if ('error' in parsed) return parsed.error
  const b = parsed.data
  if (isOwn(g.actor, b.staff_id)) return deny(OWN_RECORD)
  if (b.open && g.actor.kind !== 'owner') return deny('Only the owner can make an open shift. Leave that off and the time off still goes on.')
  const refused = await logTeamUse(g.actor, 'approve_leave', `Put time off on the roster, ${b.from} to ${b.to}`, { type: 'staff_leave' })
  if (refused) return refused
  const r = await addTimeOff(g.bid, b, { user_id: g.actor.userId, name: g.actor.name })
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status })
  try { await syncNotices(g.bid) } catch (e) { console.error('[roster/time-off] notice sync failed:', e instanceof Error ? e.message : String(e)) }
  return NextResponse.json(r, { status: 201 })
}
export const POST = withErrorCapture('staff/roster/time-off', _POST)
