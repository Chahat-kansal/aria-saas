export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { addDaysYmd } from '@/lib/date-au'
import { venueMonday, venueToday } from '@/lib/staff/schedule-week'
import { loadCheckedDays } from '@/lib/staff/timesheet-check-load'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { resolvePortalIdentity } from '@/lib/staff/portal'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { z } from 'zod'
import { validateQuery } from '@/lib/api/validate'

// M21 B6 — the query keys this route reads (all optional strings, unknown keys kept).
const RouteQuery = z.object({ weeks: z.string().optional() }).passthrough()

async function _GET(req: Request) {
  const identity = await resolvePortalIdentity()
  if (!identity) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const url = new URL(req.url)
  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const weeks = Math.min(Number(searchParams.get('weeks')) || 4, 12)
  // TEAM-1 — pay is the verified-award engine's (weekend, evening and holiday rates), or null when there is no rate on file.
  // It was hours x the base rate, which on a Sunday is less than the award.
  const timezone = await resolveBusinessTimezone(identity.business_id), today = venueToday(timezone)
  const { sheets } = await loadCheckedDays(identity.business_id, addDaysYmd(venueMonday(timezone), -7 * (weeks - 1)), today, { staffId: identity.staff_member_id })
  const { data, error } = await supabaseAdmin.from('pos_timesheets').select('id,clock_in,clock_out,break_minutes,status,approved,notes')
    .eq('business_id', identity.business_id).eq('staff_member_id', identity.staff_member_id).in('id', sheets.length ? sheets.map(s => s.id) : ['00000000-0000-0000-0000-000000000000'])
    .order('clock_in', { ascending: false })
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  const checked = new Map(sheets.map(s => [s.id, s]))
  const timesheets = (data ?? []).map((t: Record<string, unknown>) => {
    const c = checked.get(String(t.id))
    return { ...t, hours_worked: c?.hours ?? 0, pay_cents: c?.pay_cents ?? null, pay_estimate: c?.pay_cents != null ? `$${(c.pay_cents / 100).toFixed(2)}` : null }
  })
  const totalHours = timesheets.reduce((s: number, t) => s + t.hours_worked, 0)
  return NextResponse.json({ timesheets, totalHours: +totalHours.toFixed(2), timezone })
}

export const GET = withErrorCapture('staff/portal/timesheets', _GET)
