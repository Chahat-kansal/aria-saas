export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { resolvePortalIdentity, getOwnShifts } from '@/lib/staff/portal'
import { z } from 'zod'
import { validateOptionalBody, zId } from '@/lib/api/validate'

// M21 — the shift a staff member is confirming. The handler keeps its own 'week_start and shift_id required'.
const ConfirmShiftBody = z.object({
  week_start: z.string().nullish(),
  shift_id: zId.nullish(),
}).passthrough()

async function _GET(_req: Request) {
  const identity = await resolvePortalIdentity()
  if (!identity) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const shifts = await getOwnShifts(identity.staff_member_id, identity.business_id, 4)
  return NextResponse.json({ shifts })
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

  const supabase = createServerSupabaseClient()
  // ROSTER-ONE — two outlets can each have a roster for the week; .maybeSingle() errored on that and
  // answered "Roster not found". Only a published one can be confirmed, as only those are shown.
  const { data: rosters, error: readErr } = await supabase.from('pos_rosters')
    .select('id,shifts').eq('business_id', identity.business_id)
    .eq('week_start', weekStart).eq('published', true)
  if (readErr) return NextResponse.json({ error: readErr.message }, { status: 500 })
  if (!rosters?.length) return NextResponse.json({ error: 'Roster not found' }, { status: 404 })

  const isMine = (s: Record<string, unknown> | null) => !!s && String(s.id) === shiftId && String(s.staff_member_id) === identity.staff_member_id
  const roster = rosters.find(r => Array.isArray(r.shifts) && (r.shifts as Record<string, unknown>[]).some(isMine))
  if (!roster) return NextResponse.json({ error: 'Shift not found or not yours' }, { status: 404 })
  const newShifts = (roster.shifts as Record<string, unknown>[]).map(s => (isMine(s) ? { ...s, confirmed_by_staff: true } : s))

  // LIVE-REPAIR-4 C3 — a confirmation that was not saved must not answer ok:true.
  const { data: confirmed, error: confirmErr } = await supabase.from('pos_rosters').update({ shifts: newShifts }).eq('id', String(roster.id)).select('id')
  if (confirmErr) return NextResponse.json({ error: confirmErr.message }, { status: 500 })
  // ROSTER-ONE — live RLS lets staff read pos_rosters but not update it, so this write matches no row and
  // returns no error. It answered ok:true for a confirmation nobody would ever see (parked: RUN-ROSTER-ONE).
  if (!confirmed?.length) return NextResponse.json({ error: 'Your confirmation could not be saved. Tell your manager you can work this shift.' }, { status: 500 })
  return NextResponse.json({ ok: true })
}

export const GET = withErrorCapture('staff/portal/schedule', _GET)
export const POST = withErrorCapture('staff/portal/schedule', _POST)
