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
  const { data: roster } = await supabase.from('pos_rosters')
    .select('id,shifts').eq('business_id', identity.business_id)
    .eq('week_start', weekStart).maybeSingle()

  if (!roster) return NextResponse.json({ error: 'Roster not found' }, { status: 404 })

  const shifts = Array.isArray(roster.shifts) ? roster.shifts : []
  let updated = false
  const newShifts = shifts.map((s: Record<string, unknown>) => {
    if (String(s.id) === shiftId && String(s.staff_member_id) === identity.staff_member_id) {
      updated = true
      return { ...s, confirmed_by_staff: true }
    }
    return s
  })

  if (!updated) return NextResponse.json({ error: 'Shift not found or not yours' }, { status: 404 })

  // LIVE-REPAIR-4 C3 — a confirmation that was not saved must not answer ok:true.
  const { error: confirmErr } = await supabase.from('pos_rosters').update({ shifts: newShifts }).eq('id', String((roster as { id: string }).id))
  if (confirmErr) return NextResponse.json({ error: confirmErr.message }, { status: 500 })
  return NextResponse.json({ ok: true })
}

export const GET = withErrorCapture('staff/portal/schedule', _GET)
export const POST = withErrorCapture('staff/portal/schedule', _POST)
