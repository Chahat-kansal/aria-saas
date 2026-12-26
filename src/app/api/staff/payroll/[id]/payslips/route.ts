export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
/** TEAM-3 — every pay slip in a run with what Fair Work requires, what is missing in words, the Payday Super date, and whether a lodging service is connected. */
import { NextResponse } from 'next/server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { teamGate } from '@/lib/staff/team-actor'
import { loadRunBundle, payslipsOf } from '@/lib/staff/pay-run-load'
import { PAYDAY_SUPER, superDueDate } from '@/lib/staff/pay-extras'
import { superForRun } from '@/lib/staff/pay-super'
import { longerDates } from '@/lib/staff/pay-super-load'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { venueToday } from '@/lib/staff/schedule-week'
import { loadLeaveBalances } from '@/lib/staff/leave-balance'
import { stpLodgingConnected } from '@/lib/staff/pay-connect'

async function _GET(_req: Request, { params }: { params: { id: string } }) {
  const g = await teamGate('run_pay')
  if ('denied' in g) return g.denied
  const b = await loadRunBundle(g.actor.businessId, params.id)
  if (!b) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const slips = payslipsOf(b)
  // TEAM-7 (bar 28) — the leave each person has left: the same call, so the same figure, as their own phone. If it cannot be read the
  // slips still come, with null, and the page says so instead of showing no balance.
  const left = await loadLeaveBalances(g.actor.businessId).then(rows => rows.filter(r => slips.some(s => s.staff_member_id === r.staff_member_id)).map(r => ({ staff_member_id: r.staff_member_id, leave_type: r.leave_type, days: r.remaining_days })))
    .catch(e => { console.error('[payslips] leave balances not read:', e instanceof Error ? e.message : String(e)); return null })
  // M15 — the clock starts on the day wages are paid: the marked day when there is one, else the day of approval.
  const payDay = b.run.marked_paid_on ?? b.run.paid_on, [longer, tz] = await Promise.all([longerDates(g.actor.businessId), resolveBusinessTimezone(g.actor.businessId)]), today = venueToday(tz)
  return NextResponse.json({
    run: b.run, payslips: slips, leave_balances: left, missing: [...new Set(slips.flatMap(s => s.missing))],
    pay_notes: b.lines.flatMap(l => (l.pay_notes ?? []).map(n => `${l.staff_name}: ${n}`)),
    super: { total_cents: b.lines.reduce((s, l) => s + l.super_cents, 0), due: payDay ? superDueDate(payDay) : null, source: PAYDAY_SUPER.source, read_on: PAYDAY_SUPER.read_on, no_fund: b.lines.filter(l => l.super_cents > 0 && !(l.staff_member_id && b.people[l.staff_member_id]?.fund)).map(l => l.staff_name), late_source: PAYDAY_SUPER.late_source, run: superForRun(b.run, b.lines, b.people, today, longer) },
    stp: { lodging_connected: stpLodgingConnected(), lodged_on: b.run.stp_lodged_on },
    payslip_rule: 'Give each person their pay slip within 1 working day of pay day, on paper or electronically. Staff with a login can open theirs in the staff app as soon as the run is approved.',
  })
}
export const GET = withErrorCapture('staff/payroll/[id]/payslips', _GET)
