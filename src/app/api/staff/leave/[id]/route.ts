export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { sendSMS } from '@/lib/clicksend'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { NextResponse } from 'next/server'
import { leaveToShown, leaveToStored } from '@/lib/staff/leave-status'
import { deny, isOwn, logTeamUse, managerFor, may, OWN_RECORD, ownerActor } from '@/lib/staff/team-actor'
import { putLeaveOnRoster, takeLeaveOffRoster } from '@/lib/staff/shift-actions'
import { readLeaveNotes, withCancelRefused, withReason } from '@/lib/staff/leave-notes'
import { datesBetween, heldBy, leaveKey, runsAround } from '@/lib/staff/payroll-once'
import { noticeNow } from '@/lib/staff/notices-store'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateBody, zNumeric } from '@/lib/api/validate'

// LIVE-REPAIR-4 B2 — the body used to be spread whole into the update (via the service-role
// client), so a caller could rewrite business_id, id or created_at. The update is now built from
// this allow-list of staff_leave columns (database.types.ts) minus id, business_id, created_at.
// staff_leave has NO updated_at column (live schema checked 18 Dec 2026): writing one failed every
// Approve/Reject from /dashboard/staff/leave, so it is no longer written. Every column a caller could
// set before stays writable.
const LEAVE_FIELDS = [
  'approved_at', 'approved_by', 'days_taken', 'end_date', 'leave_type', 'notes', 'return_date',
  'staff_id', 'staff_name', 'start_date', 'status', 'swap_shift_date', 'swap_type', 'swap_with_staff_id',
] as const

const LeavePatchBody = z.object({
  approved_at: z.string().nullish(),
  approved_by: z.string().nullish(),
  days_taken: zNumeric.nullish(),
  end_date: z.string().nullish(),
  leave_type: z.string().nullish(),
  notes: z.string().nullish(),
  return_date: z.string().nullish(),
  staff_id: z.string().nullish(),
  staff_name: z.string().nullish(),
  start_date: z.string().nullish(),
  status: z.string().nullish(),
  swap_shift_date: z.string().nullish(),
  swap_type: z.string().nullish(),
  swap_with_staff_id: z.string().nullish(),
  // TEAM-8 — why it was declined, said to the person; and "no" to a request to cancel approved leave.
  reason: z.string().max(400).nullish(),
  keep: z.boolean().optional(),
}).passthrough()

type Params = { params: Promise<{ id: string }> | { id: string } }

async function _PATCH(req: Request, { params }: Params) {
  const { id } = 'then' in params ? await params : params
  const supabase = createServerSupabaseClient()
  const { data: { user }, error } = await supabase.auth.getUser()
  if (error || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const parsed = await validateBody(req, LeavePatchBody)
  if ('error' in parsed) return parsed.error
  const raw = parsed.data as Record<string, unknown>
  const body: Record<string, unknown> = {}
  for (const k of LEAVE_FIELDS) if (k in raw) body[k] = k === 'status' && raw[k] != null ? leaveToStored(raw[k]) : raw[k]

  // Verify this leave belongs to a business owned by user
  const { data: ownBiz, error: ownErr } = await supabase.from('businesses').select('id')
    .eq('user_id', user.id).eq('is_active', true).limit(1).maybeSingle()
  if (ownErr) return NextResponse.json({ error: ownErr.message }, { status: 500 })
  // TEAM-3 — not the owner: a staff member gets in only if the owner has let them approve leave (team-actor.ts).
  const mgr = ownBiz ? null : await managerFor(user.id, 'approve_leave')
  if (!ownBiz && !mgr) return NextResponse.json({ error: 'No business' }, { status: 404 })
  if (mgr && 'denied' in mgr) return mgr.denied
  const actor = mgr ? mgr.actor : ownerActor(user.id, String(ownBiz!.id)), biz = { id: actor.businessId }
  if (actor.kind === 'manager') {
    // A manager decides a request and nothing else, and never their own. The use is recorded before it is done.
    const extra = Object.keys(body).filter(k => k !== 'status')
    if (extra.length || !(raw.keep === true || ['approved', 'rejected', 'cancelled'].includes(String(body.status)))) return deny('You can approve or decline a request. Ask the owner to change anything else.')
    const { data: mine, error: mineErr } = await supabaseAdmin.from('staff_leave').select('staff_id,start_date,end_date,status,notes').eq('id', id).eq('business_id', biz.id).limit(1).maybeSingle()
    if (mineErr) return NextResponse.json({ error: mineErr.message }, { status: 500 })
    if (!mine) return NextResponse.json({ error: 'Not found' }, { status: 404 })
    const row = mine as { staff_id: string | null; start_date: string; end_date: string; status: string; notes: string | null }
    if (isOwn(actor, row.staff_id)) return deny(OWN_RECORD)
    // TEAM-8 — leave already approved is undone by a manager only when the person asked for it.
    if ((raw.keep === true || body.status === 'cancelled' || (row.status === 'approved' && body.status === 'rejected')) && !(row.status === 'approved' && readLeaveNotes(row.notes).cancel_asked)) return deny('They have not asked to cancel this leave. Ask the owner to change it.')
    const refused = await logTeamUse(actor, 'approve_leave', `${raw.keep === true ? 'Did not cancel' : body.status === 'approved' ? 'Approved' : body.status === 'cancelled' ? 'Cancelled' : 'Declined'} leave ${row.start_date} to ${row.end_date}`, { type: 'staff_leave', id })
    if (refused) return refused
  }

  // Re-pointing the leave (staff_id) or the swap partner (swap_with_staff_id) at another staff
  // member: that staff member must be in this business.
  for (const k of ['staff_id', 'swap_with_staff_id'] as const) {
    const v = body[k]
    if (typeof v !== 'string' || v === '') continue
    const { data: sm, error: smErr } = await supabaseAdmin.from('staff_members').select('id')
      .eq('id', v).eq('business_id', biz.id).maybeSingle()
    if (smErr) return NextResponse.json({ error: smErr.message }, { status: 500 })
    if (!sm) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  // TEAM-8 — an answer (yes, no, cancelled, or "no" to cancelling) carries when and by whom, so the person is told; and it is checked against the row as it is now.
  type Before = { status: string; notes: string | null; staff_id: string | null; start_date: string; end_date: string }
  let before = null as Before | null
  if (raw.keep === true || body.status != null) {
    const { data: now, error: nowErr } = await supabaseAdmin.from('staff_leave').select('status,notes,staff_id,start_date,end_date').eq('id', id).eq('business_id', biz.id).limit(1).maybeSingle()
    if (nowErr) return NextResponse.json({ error: nowErr.message }, { status: 500 })
    if (!now) return NextResponse.json({ error: 'Not found' }, { status: 404 })
    before = now as unknown as Before
    const ended = before.status === 'approved' && (body.status === 'cancelled' || body.status === 'rejected')
    if (before.status === 'cancelled' && body.status === 'approved') return NextResponse.json({ error: 'They have taken this request back, so there is nothing to approve.' }, { status: 409 })
    if (ended) {
      const held = heldBy(await runsAround(biz.id, before.start_date, before.end_date))
      if (datesBetween(before.start_date, before.end_date).some(d => held.has(leaveKey(id, d)))) return NextResponse.json({ error: 'This leave is already on a pay run, so it cannot be cancelled here. Cancel that pay run first if it is not approved yet.' }, { status: 409 })
    }
    if (raw.keep === true) { delete body.status; body.notes = withCancelRefused(before.notes, new Date().toISOString().slice(0, 10)) }
    else if (body.status === 'rejected' && typeof raw.reason === 'string') body.notes = withReason(body.notes as string | null ?? before.notes, raw.reason)
    if (raw.keep === true || ['approved', 'rejected', 'cancelled'].includes(String(body.status))) { body.approved_at ??= new Date().toISOString(); body.approved_by ??= actor.userId }
  }

  const { data, error: e } = await supabaseAdmin.from('staff_leave')
    .update(body)
    .eq('id', id)
    .eq('business_id', biz.id)
    .select('*, staff_members!staff_leave_staff_id_fkey(first_name, last_name, mobile)')
    .single()
  if (e) return NextResponse.json({ error: e.message }, { status: 500 })

  if (body.status === 'approved') {
    const row = data as Record<string, unknown>
    const sm = row.staff_members as { first_name: string; mobile: string | null } | null
    if (sm?.mobile) {
      const leaveType = String(row.leave_type ?? 'leave').replace(/_/g, ' ')
      const msg = `Hi ${sm.first_name}, your ${leaveType} request from ${row.start_date} to ${row.end_date} has been approved.`
      sendSMS(sm.mobile, msg).catch(() => null)
    }
  }

  // TEAM-7 — a yes changes the roster too: the shifts it covers are marked "On leave", so the gap shows. The leave is already saved, so a
  // roster that could not be changed is said, never hidden. A manager without the roster permission approves the leave and nothing else.
  let roster: { empty: number; changed: number; missed: string[] } | null = null
  const l = data as unknown as { id: string; staff_id: string | null; start_date: string; end_date: string; notes: string | null }
  if (body.status === 'approved' && l.staff_id && /^\d{4}-/.test(String(l.start_date)) && may(actor, 'edit_roster')) {
    try { roster = await putLeaveOnRoster(biz.id, { ...l, staff_id: l.staff_id }, { user_id: actor.userId, name: actor.name }) }
    catch (err) { console.error('[staff/leave] the roster was not changed:', err instanceof Error ? err.message : String(err)); roster = { empty: 0, changed: 0, missed: ['The roster could not be changed. Take them off their shifts there.'] } }
  }

  // TEAM-8 — approved leave that has been cancelled gives them their shifts back.
  let back: { back: number; missed: string[] } | null = null
  if (before?.status === 'approved' && (body.status === 'cancelled' || body.status === 'rejected') && l.staff_id && may(actor, 'edit_roster')) {
    try { back = await takeLeaveOffRoster(biz.id, { ...l, staff_id: l.staff_id }, { user_id: actor.userId, name: actor.name }) }
    catch (err) { console.error('[staff/leave] the shifts were not given back:', err instanceof Error ? err.message : String(err)); back = { back: 0, missed: ['The roster could not be changed. Put them back on their shifts there.'] } }
  }
  if (before) await noticeNow(biz.id)

  return NextResponse.json({ leave: leaveToShown(data as Record<string, unknown>), roster, ...(back ? { back } : {}) })
}

export const PATCH = withErrorCapture('staff/leave/[id]', _PATCH)
