export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { hidePay, may, routeGate, ownerRoute } from '@/lib/staff/team-actor'
import { noticeNow } from '@/lib/staff/notices-store'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { getWeekTimesheets, computeHours } from '@/lib/staff/timesheets'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { shiftInstant } from '@/lib/staff/roster-shape'
import { beforeRemoving } from '@/lib/staff/timesheet-remove'
import { lockedWhy, venueDayOf } from '@/lib/staff/payroll-periods'
import { writeEdits } from '@/lib/staff/timesheet-edits'
import { addDaysYmd } from '@/lib/date-au'
import { mondayOf } from '@/lib/staff/schedule-week'
import { loadCheckedDays } from '@/lib/staff/timesheet-check-load'
import { z } from 'zod'
import { validateOptionalBody, zNumeric } from '@/lib/api/validate'

// M21 — a manual timesheet entry. The handler keeps its own 'clock_in required'.
const TimesheetCreateBody = z.object({
  staff_member_id: z.string().nullish(),
  clock_in: z.string().nullish(),
  clock_out: z.string().nullish(),
  break_minutes: zNumeric.nullish(),
  break_type: z.string().nullish(),
  notes: z.string().nullish(),
  /** TEAM-7 — why the entry was added by hand. Kept in the timesheet's history. */
  reason: z.string().nullish(),
}).passthrough()

async function _GET(req: Request) {
  // TEAM-3 — the owner as before, or a staff member the owner has let approve timesheets. Wage figures are blanked without "see pay rates".
  const g = await routeGate('approve_timesheets')
  if ('denied' in g) return g.denied.status === 400 ? NextResponse.json({ timesheets: [], totalHours: 0, totalPayCents: 0, activeCount: 0 }) : g.denied
  const { bid, actor } = g

  const url = new URL(req.url)
  const weekStart = url.searchParams.get('week_start') ?? new Date().toISOString().slice(0, 10)
  const timesheets = await getWeekTimesheets(bid, weekStart)
  const totalHours = timesheets.reduce((s, t) => s + t.hours_worked, 0)
  const totalPayCents = timesheets.reduce((s, t) => s + (t.total_pay_cents ?? 0), 0)
  const activeCount = timesheets.filter(t => !t.clock_out).length

  // TEAM-1 — what each shift really costs (award weekend, evening and holiday rates), and how many things need a look. total_pay_cents stays
  // hours x rate: payroll starts from it.
  const from = mondayOf(weekStart), checked = new Map((await loadCheckedDays(bid, from, addDaysYmd(from, 6))).sheets.map(s => [s.id, s]))
  const withPay = timesheets.map(t => ({ ...t, award_pay_cents: checked.get(t.id)?.pay_cents ?? null, issues: checked.get(t.id)?.issues.length ?? 0 }))
  return NextResponse.json(may(actor, 'see_pay_rates') ? { timesheets: withPay, totalHours: +totalHours.toFixed(2), totalPayCents, activeCount } : hidePay(actor, { timesheets: withPay.map(t => ({ ...t, award_pay_cents: null })), totalHours: +totalHours.toFixed(2), totalPayCents: null, activeCount }))
}

async function _POST(req: Request) {
  // Founder, 23 Dec 2026: the business owner only. A till or staff login of the business is refused.
  const g = await ownerRoute()
  if ('denied' in g) return g.denied
  const { bid, db: supabase } = g

  const parsed = await validateOptionalBody(req, TimesheetCreateBody)
  if ('error' in parsed) return parsed.error
  const body = parsed.data
  if (!body.clock_in) return NextResponse.json({ error: 'clock_in required' }, { status: 400 })

  // PHONE-PASS — the form sends the time the owner typed with no zone, and it was stored as UTC: a typed 9 am came back
  // as 8 pm. It is the venue's 9 am. A value that already carries a zone is left as it is.
  const tz = await resolveBusinessTimezone(bid)
  const clockIn = shiftInstant(body.clock_in, tz), clockOut = body.clock_out ? shiftInstant(body.clock_out, tz) : null
  if (Number.isNaN(clockIn.getTime()) || (clockOut && Number.isNaN(clockOut.getTime()))) return NextResponse.json({ error: 'Those times could not be read. Check the date and the clock in and out times.' }, { status: 400 })
  if (clockOut && clockOut <= clockIn) return NextResponse.json({ error: 'Clock out has to be after clock in.' }, { status: 400 })

  // TEAM-7 job 9 — hours cannot be slipped into a closed pay period.
  { const why = await lockedWhy(bid, null, [await venueDayOf(bid, clockIn.toISOString())]); if (why) return NextResponse.json({ error: why, code: 'locked' }, { status: 409 }) }

  let staffName = 'Manual entry'
  let payRateCents = 0

  if (body.staff_member_id) {
    const { data: sm } = await supabase.from('staff_members')
      .select('first_name,last_name,pay_rate_cents').eq('id', body.staff_member_id).eq('business_id', bid).maybeSingle()
    if (sm) {
      staffName = `${sm.first_name} ${sm.last_name}`
      payRateCents = Number(sm.pay_rate_cents) || 0
    }
  }

  const breakMins = Number(body.break_minutes) || 0
  const breakType = (body as any).break_type === 'paid' ? 'paid' : 'unpaid'
  const paidBreakMins = breakType === 'paid' ? 0 : breakMins
  const hours = clockOut ? computeHours(clockIn.toISOString(), clockOut.toISOString(), paidBreakMins) : 0
  const overtimeHours = Math.max(0, hours - 8)
  // INTEL-COMPUTE-2 — total_pay_cents used to be regularPay + (overtimeHours*rate*1.5), a flat
  // hours-based OT bump baked directly into the stored per-shift pay. buildPayrollRun() then feeds
  // this same total_pay_cents into applyPenaltyRates(), which adds Fair Work's day-of-week/public-
  // holiday/evening LOADING on top of it as `total_pay_cents * (multiplier-1)` — the two stack,
  // compounding rather than replacing (confirmed: a 10h Sunday shift entered here would be double-
  // loaded, ~10% overpaid, in a real payroll run/ABA file). The canonical PIN clock-in/out flow
  // (lib/staff/timesheets.ts) stores plain hours*rate with no OT bump for exactly this reason — this
  // route now matches that contract. overtime_cents/is_overtime are kept as informational-only
  // fields (this shift's own timesheet page/export still shows the OT amount) but are no longer
  // folded into the total_pay_cents that payroll aggregation and penalty-loading operate on.
  const totalPayCents = Math.round(hours * payRateCents)
  const overtimePay = Math.round(overtimeHours * payRateCents * 1.5)

  const at = new Date().toISOString()
  const { data, error } = await supabaseAdmin.from('pos_timesheets').insert({
    business_id: bid,
    staff_member_id: body.staff_member_id ?? null,
    staff_name: staffName,
    clock_in: clockIn.toISOString(),
    clock_out: clockOut?.toISOString() ?? null,
    break_minutes: breakMins,
    break_type: breakType,
    hours_worked: +hours.toFixed(2),
    pay_rate_cents: payRateCents,
    total_pay_cents: totalPayCents,
    is_overtime: overtimeHours > 0,
    overtime_cents: overtimePay,
    notes: (body as any).notes ?? null,
    // TEAM-7 — an entry typed in by hand says so in its own history, with the reason given.
    ...(String(body.reason ?? '').trim() ? { allowances: [{ type: 'added', at, by: g.user.id, why: String(body.reason).trim().slice(0, 300) }] } : {}),
    status: body.clock_out ? 'pending' : 'active',
    updated_at: new Date().toISOString(),
  }).select('*').single()

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  // Job 8 — an entry typed in by hand is a change too: who added it, when and why.
  await writeEdits(bid, { sheetId: String((data as { id: string }).id), staffId: body.staff_member_id ?? null, by: g.user.id, byName: 'The owner', at, reason: body.reason, changes: [{ field: 'added', old: null, new: `${clockIn.toISOString()} to ${clockOut?.toISOString() ?? 'no finish'}` }] })
  await noticeNow(bid)   // TEAM-8 — the person is told
  return NextResponse.json({ timesheet: data }, { status: 201 })
}

async function _DELETE(req: Request) {
  // Founder, 23 Dec 2026: the business owner only. A till or staff login of the business is refused.
  const g = await ownerRoute()
  if ('denied' in g) return g.denied
  const { bid, user } = g
  const id = new URL(req.url).searchParams.get('id')
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 })
  const refused = await beforeRemoving(bid, id, user.id)
  if (refused) return refused
  // LIVE-REPAIR-4 A2 — scope the delete to the caller's business (supabaseAdmin bypasses RLS).
  const { data: deleted, error } = await supabaseAdmin.from('pos_timesheets')
    .delete().eq('id', id).eq('business_id', bid).select('id')
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  if (!deleted || deleted.length === 0) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  await noticeNow(bid)
  return NextResponse.json({ ok: true })
}

export const GET = withErrorCapture('staff/timesheets', _GET)
export const POST = withErrorCapture('staff/timesheets', _POST)
export const DELETE = withErrorCapture('staff/timesheets', _DELETE)
