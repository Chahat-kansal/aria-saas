export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
/** TEAM-3 — a staff member's own pay slips, from approved pay runs. The server finds the person from their login and returns only their own line: nobody else's pay leaves it. */
import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { resolvePortalIdentity } from '@/lib/staff/portal'
import { localWallClock } from '@/lib/staff/award-pay'
import type { PayrollLineItem } from '@/lib/staff/payroll'
import { filePeople } from '@/lib/staff/pay-run-load'
import { buildPayslip } from '@/lib/staff/payslip'

async function _GET() {
  const me = await resolvePortalIdentity()
  if (!me) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const [runsQ, bizQ, tz, people] = await Promise.all([
    supabaseAdmin.from('payroll_runs').select('id,period_start,period_end,status,approved_at,line_items').eq('business_id', me.business_id).eq('status', 'approved').order('period_end', { ascending: false }).limit(60),
    supabaseAdmin.from('businesses').select('name,abn').eq('id', me.business_id).limit(1).maybeSingle(),
    resolveBusinessTimezone(me.business_id), filePeople(me.business_id, [me.staff_member_id]),
  ])
  if (runsQ.error) return NextResponse.json({ error: runsQ.error.message }, { status: 500 })
  if (bizQ.error) return NextResponse.json({ error: bizQ.error.message }, { status: 500 })
  const employer = { name: (bizQ.data as { name?: string | null } | null)?.name ?? null, abn: (bizQ.data as { abn?: string | null } | null)?.abn ?? null }
  const payslips = ((runsQ.data ?? []) as Array<{ id: string; period_start: string; period_end: string; status: string; approved_at: string | null; line_items: unknown }>).flatMap(r => {
    const mine = ((Array.isArray(r.line_items) ? r.line_items : []) as PayrollLineItem[]).find(l => l.staff_member_id === me.staff_member_id)
    return mine ? [buildPayslip({ id: r.id, period_start: r.period_start, period_end: r.period_end, status: r.status, paid_on: r.approved_at ? localWallClock(r.approved_at, tz).slice(0, 10) : null }, mine, employer, people[me.staff_member_id]?.fund?.name ?? null)] : []
  })
  return NextResponse.json({ payslips })
}
export const GET = withErrorCapture('staff/payslips/me', _GET)
