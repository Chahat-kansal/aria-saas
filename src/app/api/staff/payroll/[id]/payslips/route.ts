export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
/** TEAM-3 — every pay slip in a run with what Fair Work requires, what is missing in words, the Payday Super date, and whether a lodging service is connected. */
import { NextResponse } from 'next/server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { teamGate } from '@/lib/staff/team-actor'
import { loadRunBundle, payslipsOf } from '@/lib/staff/pay-run-load'
import { PAYDAY_SUPER, superDueDate } from '@/lib/staff/pay-extras'
import { stpLodgingConnected } from '@/lib/staff/pay-connect'

async function _GET(_req: Request, { params }: { params: { id: string } }) {
  const g = await teamGate('run_pay', { ownerMustOwn: true })
  if ('denied' in g) return g.denied
  const b = await loadRunBundle(g.actor.businessId, params.id)
  if (!b) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const slips = payslipsOf(b)
  return NextResponse.json({
    run: b.run, payslips: slips, missing: [...new Set(slips.flatMap(s => s.missing))],
    pay_notes: b.lines.flatMap(l => (l.pay_notes ?? []).map(n => `${l.staff_name}: ${n}`)),
    super: { total_cents: b.lines.reduce((s, l) => s + l.super_cents, 0), due: b.run.paid_on ? superDueDate(b.run.paid_on) : null, source: PAYDAY_SUPER.source, read_on: PAYDAY_SUPER.read_on, no_fund: b.lines.filter(l => l.super_cents > 0 && !(l.staff_member_id && b.people[l.staff_member_id]?.fund)).map(l => l.staff_name) },
    stp: { lodging_connected: stpLodgingConnected(), lodged_on: b.run.stp_lodged_on },
    payslip_rule: 'Give each person their pay slip within 1 working day of pay day, on paper or electronically. Staff with a login can open theirs in the staff app as soon as the run is approved.',
  })
}
export const GET = withErrorCapture('staff/payroll/[id]/payslips', _GET)
