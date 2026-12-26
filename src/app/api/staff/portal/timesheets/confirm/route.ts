export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** TEAM-7 job 8 — a staff member says "these hours are right" for one of their own weeks. Only their own records; sets staff_confirmed_at. If a time is changed afterwards, the confirmation comes off (they confirmed other hours). */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { allRows } from '@/lib/pos/read-all'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { addDaysYmd } from '@/lib/date-au'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateBody } from '@/lib/api/validate'
import { resolvePortalIdentity } from '@/lib/staff/portal'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { mondayOf, venueDayWindow, venueToday } from '@/lib/staff/schedule-week'

const Body = z.object({ week_start: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }).passthrough()

async function _POST(req: Request) {
  const me = await resolvePortalIdentity()
  if (!me) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const parsed = await validateBody(req, Body)
  if ('error' in parsed) return parsed.error
  const from = mondayOf(parsed.data.week_start), tz = await resolveBusinessTimezone(me.business_id), w = venueDayWindow(from, addDaysYmd(from, 6), tz)
  // TEAM-8 — hours still to come cannot be right yet.
  if (addDaysYmd(from, 6) >= venueToday(tz)) return NextResponse.json({ error: 'This week has not finished yet. You can say it is right from Monday.' }, { status: 409 })
  const { data, error } = await allRows<{ id: string; clock_out: string | null; staff_confirmed_at: string | null }>(supabaseAdmin.from('pos_timesheets').select('id,clock_out,staff_confirmed_at').eq('business_id', me.business_id).eq('staff_member_id', me.staff_member_id).gte('clock_in', w.from).lte('clock_in', w.to).order('id'))
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  const rows = data ?? []
  if (!rows.length) return NextResponse.json({ error: 'You have no hours in that week.' }, { status: 409 })
  if (rows.some(r => !r.clock_out)) return NextResponse.json({ error: 'One of your shifts that week has no finish time yet. Add it, or ask your manager, then confirm.' }, { status: 409 })
  const todo = rows.filter(r => !r.staff_confirmed_at).map(r => r.id)
  if (todo.length) {
    const { data: done, error: writeErr } = await supabaseAdmin.from('pos_timesheets').update({ staff_confirmed_at: new Date().toISOString() }).eq('business_id', me.business_id).eq('staff_member_id', me.staff_member_id).in('id', todo).select('id')
    if (writeErr) return NextResponse.json({ error: writeErr.message }, { status: 500 })
    if ((done ?? []).length !== todo.length) return NextResponse.json({ error: 'Your hours changed while you were confirming. Look at them again.' }, { status: 409 })
  }
  return NextResponse.json({ ok: true, week: from, confirmed: rows.length })
}
export const POST = withErrorCapture('staff/portal/timesheets/confirm', _POST)
