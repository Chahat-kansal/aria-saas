export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { isOwn, logTeamUse, OWN_RECORD, deny, routeGate, ownerRoute } from '@/lib/staff/team-actor'
import { entriesOf } from '@/lib/staff/time-clock'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { computeHours } from '@/lib/staff/timesheets'
import { lockedWhy, venueDayOf } from '@/lib/staff/payroll-periods'
import { writeEdits } from '@/lib/staff/timesheet-edits'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { shiftInstant } from '@/lib/staff/roster-shape'
import { beforeRemoving } from '@/lib/staff/timesheet-remove'
import { unconfirmWeek } from '@/lib/staff/hours-claims'
import { noticeNow } from '@/lib/staff/notices-store'
import { z } from 'zod'
import { validateOptionalBody, zNumeric, zFlag } from '@/lib/api/validate'

// M21 — an owner's edit or approval of one timesheet. The handler keeps its own messages.
const TimesheetPatchBody = z.object({
  clock_in: z.string().nullish(),
  clock_out: z.string().nullish(),
  break_minutes: zNumeric.nullish(),
  notes: z.string().nullish(),
  approved: zFlag.nullish(),
  /** TEAM-7 — why the time was changed. Kept in the timesheet's history beside what changed. */
  reason: z.string().nullish(),
}).passthrough()

async function _PATCH(req: Request, { params }: { params: { id: string } }) {
  // TEAM-3 — the owner as before, or a staff member the owner has let approve timesheets (team-actor.ts).
  const g = await routeGate('approve_timesheets')
  if ('denied' in g) return g.denied
  const { db: supabase, user, bid, actor } = g

  const { data: existing } = await supabase.from('pos_timesheets')
    .select('*').eq('id', params.id).eq('business_id', bid).maybeSingle()
  if (!existing) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  // TEAM-7 job 9 — the lock: a closed pay period, or hours already paid, refuses in words.
  { const why = await lockedWhy(bid, existing, [await venueDayOf(bid, String(existing.clock_in))]); if (why) return NextResponse.json({ error: why, code: 'locked' }, { status: 409 }) }
  if (existing.approved) return NextResponse.json({ error: 'Cannot edit an approved timesheet' }, { status: 409 })
  // TEAM-3 — a manager can never edit or approve their own timesheet; each use is recorded first, with who and when.
  if (isOwn(actor, existing.staff_member_id as string | null)) return deny(OWN_RECORD)
  { const refused = await logTeamUse(actor, 'approve_timesheets', `Changed a timesheet for ${String(existing.staff_name ?? 'a staff member')}`, { type: 'pos_timesheets', id: params.id }); if (refused) return refused }

  const parsed = await validateOptionalBody(req, TimesheetPatchBody)
  if ('error' in parsed) return parsed.error
  const body = parsed.data
  const update: Record<string, unknown> = { updated_at: new Date().toISOString() }

  if (body.clock_in || body.clock_out) {
    const tz = await resolveBusinessTimezone(bid) // a time typed with no zone is the venue's
    for (const k of ['clock_in', 'clock_out'] as const) {
      if (!body[k]) continue
      const at = shiftInstant(String(body[k]), tz)
      if (Number.isNaN(at.getTime())) return NextResponse.json({ error: 'That time could not be read.' }, { status: 400 })
      update[k] = at.toISOString()
    }
  }
  // Nor may an open timesheet be moved into a closed period.
  if (update.clock_in) { const why = await lockedWhy(bid, null, [await venueDayOf(bid, String(update.clock_in))]); if (why) return NextResponse.json({ error: why, code: 'locked' }, { status: 409 }) }
  if (body.break_minutes !== undefined) update.break_minutes = Number(body.break_minutes) || 0
  if (body.notes !== undefined) update.notes = body.notes ?? null

  const clockIn = String(update.clock_in ?? existing.clock_in)
  const clockOut = String(update.clock_out ?? existing.clock_out ?? '')
  if (clockOut) {
    const unpaid = existing.break_type === 'paid' ? 0 : Number(update.break_minutes ?? existing.break_minutes) || 0
    if (new Date(clockOut) <= new Date(clockIn)) return NextResponse.json({ error: 'Clock out has to be after clock in.' }, { status: 400 })
    const hours = computeHours(clockIn, clockOut, unpaid)
    update.total_pay_cents = Math.round(hours * (Number(existing.pay_rate_cents) || 0))
    // TEAM-1 — payroll pays from hours_worked. An edited time changed the pay shown here but not the hours paid.
    update.hours_worked = hours
    update.status = 'pending'
  }

  // TEAM-3 — edit history: what the clock said before a person changed it, who changed it and when, kept on the timesheet itself.
  const was = { clock_in: existing.clock_in ?? null, clock_out: existing.clock_out ?? null, break_minutes: Number(existing.break_minutes) || 0 }
  const now = { clock_in: update.clock_in ?? was.clock_in, clock_out: update.clock_out ?? was.clock_out, break_minutes: update.break_minutes !== undefined ? Number(update.break_minutes) || 0 : was.break_minutes }
  const at = new Date().toISOString(), edited = was.clock_in !== now.clock_in || was.clock_out !== now.clock_out || was.break_minutes !== now.break_minutes
  if (edited) {
    // Job 8 — the person confirmed the hours as they were: a changed time has to be confirmed again.
    if (existing.staff_confirmed_at) update.staff_confirmed_at = null
    update.allowances = [...entriesOf(existing.allowances), { type: 'edit', at, by: user.id, ...(actor.kind === 'manager' ? { by_name: actor.name } : {}), was, now, ...(String(body.reason ?? '').trim() ? { why: String(body.reason).trim().slice(0, 300) } : {}) }]
  }

  if (body.approved === true) {
    update.approved = true
    update.approved_by = user.id
    update.approved_at = new Date().toISOString()
    update.status = 'approved'
  }

  let write = supabase.from('pos_timesheets').update(update).eq('id', params.id).eq('business_id', bid)
  // The history line rewrites `allowances`, which also holds breaks and questions: only if nothing else wrote there since the read.
  if (update.allowances) write = write.eq('updated_at', existing.updated_at)
  const { data, error } = await write.select('*').maybeSingle()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  if (!data && update.allowances) return NextResponse.json({ error: 'That timesheet changed while you were saving. Reload and try again.' }, { status: 409 })
  if (!data) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  // Job 8 — the same change as rows in timesheet_edits. The entry above went in with the change itself, so if these rows cannot be
  // written the change still has its record; that is logged, and said in the answer.
  const missed = edited ? await writeEdits(bid, { sheetId: params.id, staffId: (existing.staff_member_id as string | null) ?? null, by: user.id, byName: actor.kind === 'manager' ? actor.name : 'The owner', at, reason: body.reason, changes: (['clock_in', 'clock_out', 'break_minutes'] as const).filter(k => was[k] !== now[k]).map(k => ({ field: k, old: was[k], new: now[k] })) }) : null
  if (edited) {
    // TEAM-8 — the whole week was confirmed as it was, so the whole week is confirmed again; and the person is told what changed, by whom and why.
    const staffId = existing.staff_member_id as string | null
    if (staffId) for (const d of new Set([String(was.clock_in), String(now.clock_in)])) { const e = await unconfirmWeek(bid, staffId, await venueDayOf(bid, d), await resolveBusinessTimezone(bid)); if (e) console.error('[timesheets] the week kept its confirmation:', e) }
    await noticeNow(bid)
  }
  return NextResponse.json({ timesheet: data, ...(missed ? { history_warning: 'The change is saved and is on the timesheet’s own history, but not in the change table.' } : {}) })
}

async function _DELETE(_req: Request, { params }: { params: { id: string } }) {
  // Founder, 23 Dec 2026: the business owner only. A till or staff login of the business is refused.
  const g = await ownerRoute()
  if ('denied' in g) return g.denied
  const { user, bid, db: supabase } = g
  // LIVE-REPAIR-4 A1 — scope the delete to the caller's business; supabaseAdmin bypasses RLS,
  // so without the business_id filter any signed-in user could delete any business's timesheet.
  const { supabaseAdmin } = await import('@/lib/supabase-admin')
  const refused = await beforeRemoving(bid, params.id, user.id)
  if (refused) return refused
  const { data: deleted, error } = await supabaseAdmin.from('pos_timesheets')
    .delete().eq('id', params.id).eq('business_id', bid).select('id')
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  if (!deleted || deleted.length === 0) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  await noticeNow(bid)
  return NextResponse.json({ ok: true })
}

export const PATCH = withErrorCapture('staff/timesheets/[id]', _PATCH)
export const DELETE = withErrorCapture('staff/timesheets/[id]', _DELETE)
