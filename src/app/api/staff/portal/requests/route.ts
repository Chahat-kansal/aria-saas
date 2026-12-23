export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { resolvePortalIdentity } from '@/lib/staff/portal'
import { noticeNow } from '@/lib/staff/notices-store'
import { answerRequest, createRequest, loadPicture } from '@/lib/staff/shift-requests-store'
import { whyNotFree } from '@/lib/staff/who-is-free'
import { mondayOf } from '@/lib/staff/schedule-week'
import { supabaseAdmin } from '@/lib/supabase-admin'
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
  const pic = await loadPicture(me.business_id)
  const mine = pic.days.shifts.find(s => s.id === qp.params.get('shift_id') && s.staff_member_id === me.staff_member_id && s.published)
  if (!mine) return NextResponse.json({ error: 'That shift is not on your roster any more.' }, { status: 404 })
  const { data, error } = await supabaseAdmin.from('staff_members').select('id,first_name,last_name,preferred_name').eq('business_id', me.business_id).eq('status', 'active').neq('id', me.staff_member_id).order('first_name')
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  const now = pic.today, week = mondayOf(mine.start_time.slice(0, 10))
  const people = ((data ?? []) as Array<{ id: string; first_name: string; last_name: string; preferred_name: string | null }>).map(p => {
    const swaps = pic.days.shifts.filter(s => s.staff_member_id === p.id && s.published && s.source === 'roster' && s.start_time !== mine.start_time && s.start_time.slice(0, 10) > now && mondayOf(s.start_time.slice(0, 10)) === week
      && !whyNotFree(me.staff_member_id, s.start_time, s.end_time, pic, [mine.id]) && !whyNotFree(p.id, mine.start_time, mine.end_time, pic, [s.id]))
    return { id: p.id, name: (p.preferred_name || p.first_name) + ' ' + p.last_name.slice(0, 1), busy: whyNotFree(p.id, mine.start_time, mine.end_time, pic), swaps: swaps.map(s => ({ id: s.id, start: s.start_time, end: s.end_time, role: s.role })) }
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
