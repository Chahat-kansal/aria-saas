export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 30

import { createServerSupabaseClient } from '@/lib/supabase-server'
import { NextResponse } from 'next/server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { addDaysYmd } from '@/lib/date-au'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { mondayOf, venueMonday } from '@/lib/staff/schedule-week'
import { draftRosterWeek, RosterDraftError } from '@/lib/staff/scheduler-load'
import { z } from 'zod'
import { validateBody } from '@/lib/api/validate'

// M21 — which business to draft a staff schedule for. The handler keeps its own messages.
const StaffScheduleBody = z.object({
  business_id: z.string().nullish(),
  /** The week on screen. Omitted = next week, as before. */
  week_start: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullish(),
  min_cover: z.number().int().min(1).max(20).nullish(),
  open_holidays: z.array(z.string()).max(14).nullish(),
}).passthrough()

/**
 * "Auto-schedule this week" — a preview; it saves nothing.
 *
 * ROSTER-ONE. It asked a model for shifts, always for NEXT week whatever week was on screen (so on "this
 * week" the suggestions never appeared), in server time, and showed $600 a day as "predicted" when there
 * were no sales. It is now the same scheduler as "Generate roster", for the week asked for, and a day with
 * no recent sales has no predicted figure.
 */
async function _POST(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error: authError } = await supabase.auth.getUser()
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const parsed = await validateBody(req, StaffScheduleBody)
  if ('error' in parsed) return parsed.error
  const { business_id } = parsed.data
  if (!business_id) return NextResponse.json({ error: 'business_id required' }, { status: 400 })

  const { data: biz, error: bizError } = await supabase.from('businesses').select('id, name').eq('id', business_id).eq('user_id', user.id).maybeSingle()
  if (bizError) return NextResponse.json({ error: bizError.message }, { status: 500 })
  if (!biz) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const weekStart = parsed.data.week_start
    ? mondayOf(parsed.data.week_start)
    : addDaysYmd(venueMonday(await resolveBusinessTimezone(business_id)), 7)
  try {
    const d = await draftRosterWeek(business_id, weekStart, { minCover: parsed.data.min_cover ?? undefined, openHolidays: parsed.data.open_holidays ?? undefined })
    return NextResponse.json({
      week_start: weekStart,
      forecast: d.days.map(x => ({ date: x.date, day: x.weekday, predicted_revenue: x.predicted_revenue, recommended_staff: x.recommended_staff })),
      suggested_shifts: d.shifts.map(s => ({
        staff_member_id: s.staff_member_id, staff_name: s.staff_name, shift_date: s.start_time.slice(0, 10),
        start_time: s.start_time.slice(11, 16), end_time: s.end_time.slice(11, 16), role: s.role ?? 'staff', notes: '',
      })),
      has_enough_data: d.basis === 'sales',
      shifts: d.shifts, reasoning: d.reasoning, warnings: d.warnings, holidays: d.holidays,
      total_hours: d.total_hours, total_cost_cents: d.total_cost_cents, unknown_cost_shifts: d.unknown_cost_shifts,
    })
  } catch (e) {
    if (e instanceof RosterDraftError) return NextResponse.json({ error: e.message }, { status: 400 })
    throw e
  }
}

export const POST = withErrorCapture('aria/staff-schedule', _POST)
