export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { allRows } from '@/lib/pos/read-all'
import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { resolvePortalSession } from '@/lib/staff-portal/session'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { usableShifts } from '@/lib/staff/roster-shape'
import { mondayOf } from '@/lib/staff/schedule-week'

async function _GET(req: Request) {
  const identity = await resolvePortalSession(req)
  if (!identity) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const today = new Date().toISOString().slice(0, 10)
  const inFourWeeks = new Date(Date.now() + 28 * 86400000).toISOString().slice(0, 10)

  const { data: shifts } = await allRows(supabaseAdmin
    .from('staff_shifts')
    .select('id, shift_date, start_time, end_time, role, status, notes, break_minutes')
    .eq('business_id', identity.business_id)
    .eq('staff_member_id', identity.staff_member_id)
    .gte('shift_date', today)
    .lte('shift_date', inFourWeeks)
    .order('shift_date')
    .order('start_time').order('id'))

  // ROSTER-ONE — a published roster lives in pos_rosters, which this portal never read, so staff here saw only
  // hand-added shifts. Same fields; times are the venue's clock.
  const timezone = await resolveBusinessTimezone(identity.business_id)
  const { data: rosters, error: rosterErr } = await supabaseAdmin
    .from('pos_rosters').select('shifts')
    .eq('business_id', identity.business_id).eq('published', true)
    .gte('week_start', mondayOf(today)).lte('week_start', inFourWeeks)
  if (rosterErr) return NextResponse.json({ error: rosterErr.message }, { status: 500 })
  const rostered = (rosters ?? []).flatMap(r => usableShifts(r.shifts, timezone).shifts)
    .filter(s => s.staff_member_id === identity.staff_member_id && s.start_time.slice(0, 10) >= today && s.start_time.slice(0, 10) <= inFourWeeks)
    .map(s => ({
      id: s.id, shift_date: s.start_time.slice(0, 10), start_time: s.start_time, end_time: s.end_time,
      role: s.role, status: 'scheduled', notes: s.notes, break_minutes: s.break_minutes,
    }))
  const all = [...(shifts ?? []), ...rostered].sort((a, b) => String(a.shift_date).localeCompare(String(b.shift_date)) || String(a.start_time).localeCompare(String(b.start_time)))
  return NextResponse.json({ shifts: all })
}

export const GET = withErrorCapture('staff-portal/shifts', _GET)
