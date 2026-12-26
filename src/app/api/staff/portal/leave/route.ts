export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
/**
 * A staff member's own leave: the list, a new request, and taking one back. Who they are comes from their login only.
 * TEAM-8 — a request uses the hours they would have worked (leave-count.ts), overlaps are refused in words, and a failed read says so
 * instead of "no requests". Installed phones run older code: every field they read is still here, and their old request still works.
 */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateBody, validateOptionalBody, zId } from '@/lib/api/validate'
import { resolvePortalIdentity } from '@/lib/staff/portal'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { askForLeave, cancelLeave } from '@/lib/staff/leave-ask'
import { loadLeaveBalances } from '@/lib/staff/leave-balance'
import { readLeaveNotes } from '@/lib/staff/leave-notes'
import { leaveToShown } from '@/lib/staff/leave-status'
import { noticeNow } from '@/lib/staff/notices-store'
import { venueToday } from '@/lib/staff/schedule-week'
import { partOf } from '@/lib/staff/time-off'

// M21 — the handler keeps its own words for anything missing.
const PortalLeaveBody = z.object({ leave_type: z.string().nullish(), start_date: z.string().nullish(), end_date: z.string().nullish(), notes: z.string().nullish(), part_from: z.string().nullish(), part_to: z.string().nullish() }).passthrough()
const CancelBody = z.object({ id: zId, why: z.string().max(400).nullish() }).passthrough()
interface Row { id: string; leave_type: string; start_date: string; end_date: string; days_taken: number | null; status: string; notes: string | null; created_at: string }

async function _GET(_req: Request) {
  const me = await resolvePortalIdentity()
  if (!me) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const [leaveQ, balances, timezone] = await Promise.all([
    supabaseAdmin.from('staff_leave').select('id,leave_type,start_date,end_date,days_taken,status,notes,created_at').eq('business_id', me.business_id).eq('staff_id', me.staff_member_id).order('created_at', { ascending: false }).limit(50),
    loadLeaveBalances(me.business_id, me.staff_member_id), resolveBusinessTimezone(me.business_id),
  ])
  if (leaveQ.error) return NextResponse.json({ error: 'Your leave could not be loaded.' }, { status: 500 })
  const today = venueToday(timezone)
  const leave = ((leaveQ.data ?? []) as Row[]).filter(l => l.leave_type !== 'accrual' && l.notes !== 'auto-accrual').map(l => {
    const said = readLeaveNotes(l.notes), part = partOf(l)
    return { ...leaveToShown(l), days_taken: +Number(l.days_taken ?? 0).toFixed(2), notes: said.note, part, declined_because: said.declined_because, cancel_asked: said.cancel_asked, can_cancel: l.status === 'pending' ? 'now' : l.status === 'approved' && l.end_date >= today && !said.cancel_asked ? 'ask' : null }
  })
  return NextResponse.json({ leave, balances, today, casual: me.employment_type === 'casual' })
}

async function _POST(req: Request) {
  const me = await resolvePortalIdentity()
  if (!me) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const parsed = await validateOptionalBody(req, PortalLeaveBody)
  if ('error' in parsed) return parsed.error
  const r = await askForLeave(me, parsed.data)
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status })
  await noticeNow(me.business_id)
  return NextResponse.json({ leave: { ...r.leave, days_taken: +Number(r.leave.days_taken).toFixed(2) }, hours: r.preview.hours }, { status: 201 })
}

/** Cancel a waiting request, or ask the manager to cancel one already approved. */
async function _PATCH(req: Request) {
  const me = await resolvePortalIdentity()
  if (!me) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const parsed = await validateBody(req, CancelBody)
  if ('error' in parsed) return parsed.error
  const r = await cancelLeave(me, String(parsed.data.id), parsed.data.why ?? null)
  // TEAM-8 — the manager is told in their inbox, the way every other notice reaches them. No text, no email.
  if (r.ok && !r.cancelled) await noticeNow(me.business_id)
  return r.ok ? NextResponse.json(r) : NextResponse.json({ error: r.error }, { status: r.status })
}

export const GET = withErrorCapture('staff/portal/leave', _GET)
export const POST = withErrorCapture('staff/portal/leave', _POST)
export const PATCH = withErrorCapture('staff/portal/leave', _PATCH)
