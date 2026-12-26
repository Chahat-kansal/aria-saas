export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { resolvePortalIdentity } from '@/lib/staff/portal'
import { noticeNow } from '@/lib/staff/notices-store'
import { answerRequest, createRequest, loadPicture, refOf } from '@/lib/staff/shift-requests-store'
import { shiftInstant } from '@/lib/staff/roster-shape'
import { loadSwapFit } from '@/lib/staff/swap-fit'
import { mondayOf } from '@/lib/staff/schedule-week'
import { z } from 'zod'
import { validateBody, validateQuery, zId } from '@/lib/api/validate'

// TEAM-1 — swap, offer, or claim an open shift. Nothing changes on the roster until the owner approves it.
const RouteQuery = z.object({ shift_id: z.string().optional() }).passthrough()
const AskBody = z.object({ kind: z.enum(['claim', 'offer', 'swap']), shift_id: zId, target_id: zId.nullish(), their_shift_id: zId.nullish(), message: z.string().nullish() }).passthrough()
const AnswerBody = z.object({ id: zId, answer: z.enum(['yes', 'no', 'withdraw']) }).passthrough()

/** Who could take this shift, and which of their shifts that week I could take back. Names and times only, never pay. */
async function _GET(req: Request) {
  const me = await resolvePortalIdentity()
  if (!me) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const pic = await loadPicture(me.business_id), now = new Date().toISOString()
  const mine = pic.days.shifts.find(s => s.id === qp.params.get('shift_id') && s.staff_member_id === me.staff_member_id && s.published)
  if (!mine) return NextResponse.json({ error: 'That shift is not on your roster any more.' }, { status: 404 })
  // TEAM-8 — only people who could really take it: free, down for that job, and inside the rules. Nobody is told why somebody else is not here.
  const fit = await loadSwapFit(me.business_id, mine.start_time), give = refOf(mine), ahead = (s: { start_time: string }) => shiftInstant(s.start_time, pic.timezone).toISOString() > now
  const people = fit.people.filter(p => p.id !== me.staff_member_id).flatMap(p => {
    const swaps = fit.pic.days.shifts.filter(s => s.staff_member_id === p.id && s.published && s.source === 'roster' && !s.absent && !s.locked && s.start_time !== mine.start_time && ahead(s) && mondayOf(s.start_time.slice(0, 10)) === give.week_start
      && !fit.why(me.staff_member_id, refOf(s), [mine.id]) && !fit.why(p.id, give, [s.id])).slice(0, 3).map(s => ({ id: s.id, start: s.start_time, end: s.end_time, role: s.role }))
    const free = !fit.why(p.id, give)
    return free || swaps.length ? [{ id: p.id, name: p.first + ' ' + p.last.slice(0, 1), busy: free ? null : 'not free then', swaps }] : []
  })
  return NextResponse.json({ people })
}

async function _POST(req: Request) {
  const me = await resolvePortalIdentity()
  if (!me) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const parsed = await validateBody(req, AskBody)
  if ('error' in parsed) return parsed.error
  const b = parsed.data
  const r = await createRequest(me.business_id, me.staff_member_id, { kind: b.kind, shift_id: String(b.shift_id), target_id: b.target_id ? String(b.target_id) : null, their_shift_id: b.their_shift_id ? String(b.their_shift_id) : null, message: b.message })
  // TEAM-2 — the colleague asked, or the owner if it is ready for a yes, is told now rather than at the next sweep.
  if (r.ok) await noticeNow(me.business_id)
  return r.ok ? NextResponse.json({ ok: true, id: r.id, got_it: r.got_it ?? false, waiting_on: r.waiting_on ?? [] }, { status: 201 }) : NextResponse.json({ error: r.error }, { status: r.status })
}

async function _PATCH(req: Request) {
  const me = await resolvePortalIdentity()
  if (!me) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const parsed = await validateBody(req, AnswerBody)
  if ('error' in parsed) return parsed.error
  const r = await answerRequest(me.business_id, me.staff_member_id, String(parsed.data.id), parsed.data.answer)
  if (r.ok) await noticeNow(me.business_id)
  return r.ok ? NextResponse.json({ ok: true }) : NextResponse.json({ error: r.error }, { status: r.status })
}

export const GET = withErrorCapture('staff/portal/requests', _GET)
export const POST = withErrorCapture('staff/portal/requests', _POST)
export const PATCH = withErrorCapture('staff/portal/requests', _PATCH)
