export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { venueToday } from '@/lib/staff/schedule-week'
import { editWeek } from '@/lib/staff/roster-store'
import { applyAnswer, type Answer } from '@/lib/staff/shift-answers'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { resolvePortalIdentity, getOwnShifts } from '@/lib/staff/portal'
import { loadMyRoster } from '@/lib/staff/my-roster'
import { readTeamSettings } from '@/lib/staff/team-settings'
import { noticeNow } from '@/lib/staff/notices-store'
import { z } from 'zod'
import { validateOptionalBody, validateQuery, zId } from '@/lib/api/validate'

// M21 — the shift a staff member is confirming. The handler keeps its own 'week_start and shift_id required'.
const ConfirmShiftBody = z.object({
  week_start: z.string().nullish(),
  shift_id: zId.nullish(),
  /** TEAM-1 — confirm (as before, and what an older open page sends), decline with a reason, or tick a job on the shift. */
  answer: z.enum(['confirm', 'decline', 'task']).nullish(),
  reason: z.string().nullish(),
  task_id: zId.nullish(),
  done: z.boolean().nullish(),
}).passthrough()

// TEAM-8 — ?view=roster is the whole of it: four weeks back and ahead, day by day. Without it the answer is what it always was.
const RouteQuery = z.object({ view: z.string().max(20).optional() }).passthrough()
async function _GET(req: Request) {
  const identity = await resolvePortalIdentity()
  if (!identity) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const mine = { headers: { 'X-Aria-For': identity.staff_member_id } }   // TEAM-8 — whose answer this is: the worker keeps no copy that does not say (public/staff-sw.js)
  if (qp.params.get('view') === 'roster') return NextResponse.json(await loadMyRoster(identity), mine)
  const shifts = await getOwnShifts(identity.staff_member_id, identity.business_id, 4)
  return NextResponse.json({ shifts, today: venueToday(await resolveBusinessTimezone(identity.business_id)) }, mine)
}

async function _POST(req: Request) {
  const identity = await resolvePortalIdentity()
  if (!identity) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const parsed = await validateOptionalBody(req, ConfirmShiftBody)
  if ('error' in parsed) return parsed.error
  const body = parsed.data
  const weekStart = String(body.week_start ?? '')
  const shiftId = String(body.shift_id ?? '')
  if (!weekStart || !shiftId) {
    return NextResponse.json({ error: 'week_start and shift_id required' }, { status: 400 })
  }

  // TEAM-1 — live rules let staff read rosters, not change them, so this answer was never saved. It is written by the server
  // after two checks: who they are (their own login, above) and that this shift is theirs (applyAnswer). It can only
  // record their own answer; it cannot move, add or price a shift.
  const answer: Answer = body.answer === 'decline' ? { kind: 'decline', reason: String(body.reason ?? '') }
    : body.answer === 'task' ? { kind: 'task', task_id: String(body.task_id ?? ''), done: body.done !== false } : { kind: 'confirm' }
  if (answer.kind === 'decline' && !answer.reason.trim()) return NextResponse.json({ error: 'Tell your manager why, in a few words.' }, { status: 400 })
  const lists = answer.kind === 'task' ? (await readTeamSettings(identity.business_id)).job_lists : []
  const timezone = await resolveBusinessTimezone(identity.business_id), at = new Date().toISOString()
  const saved = await editWeek(supabaseAdmin, identity.business_id, weekStart, timezone, shiftId, (shifts, published) => (
    published ? applyAnswer(shifts, shiftId, identity.staff_member_id, answer, at, lists) : { error: 'This roster is not published yet.' }
  ))
  if (!saved.ok) return NextResponse.json({ error: saved.error }, { status: saved.status })
  // TEAM-2 — "I can't" reaches the owner now (their phone too, once push is set up), not when they next open the Staff page.
  if (answer.kind === 'decline') await noticeNow(identity.business_id)
  return NextResponse.json({ ok: true })
}

export const GET = withErrorCapture('staff/portal/schedule', _GET)
export const POST = withErrorCapture('staff/portal/schedule', _POST)
