/** TEAM-3's own-pay-slips read, moved here unchanged by TEAM-2 so "Ask about me" reads the same ones. Only this person's line leaves it. Server only. */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { localWallClock } from './award-pay'
import type { PayrollLineItem } from './payroll'
import { filePeople } from './pay-run-load'
import { loadLeaveBalances } from './leave-balance'
import { paidOn } from './pay-paid'
import { buildPayslip, LEAVE_LABEL, PRIVATE, type LeaveLeft, type Payslip } from './payslip'
import { venueToday } from './schedule-week'

export async function myPayslips(businessId: string, staffId: string): Promise<Payslip[]> {
  const [runsQ, bizQ, tz, people] = await Promise.all([
    supabaseAdmin.from('payroll_runs').select('id,period_start,period_end,status,approved_at,line_items,notes').eq('business_id', businessId).eq('status', 'approved').order('period_end', { ascending: false }).limit(60),
    supabaseAdmin.from('businesses').select('name,abn').eq('id', businessId).limit(1).maybeSingle(),
    resolveBusinessTimezone(businessId), filePeople(businessId, [staffId]),
  ])
  if (runsQ.error) throw new Error('payroll_runs read failed: ' + runsQ.error.message)
  if (bizQ.error) throw new Error('businesses read failed: ' + bizQ.error.message)
  const employer = { name: (bizQ.data as { name?: string | null } | null)?.name ?? null, abn: (bizQ.data as { abn?: string | null } | null)?.abn ?? null }
  return ((runsQ.data ?? []) as Array<{ id: string; period_start: string; period_end: string; status: string; approved_at: string | null; line_items: unknown; notes: string | null }>).flatMap(r => {
    const mine = ((Array.isArray(r.line_items) ? r.line_items : []) as PayrollLineItem[]).find(l => l.staff_member_id === staffId)
    return mine ? [buildPayslip({ id: r.id, period_start: r.period_start, period_end: r.period_end, status: r.status, paid_on: paidOn(r.notes), approved_on: r.approved_at ? localWallClock(r.approved_at, tz).slice(0, 10) : null }, mine, employer, people[staffId]?.fund?.name ?? null)] : []
  })
}

/** TEAM-8 — the leave this person has left today: the same call as their Leave page and their manager's. null = it could not be read, which is said. */
export async function myLeaveLeft(businessId: string, staffId: string): Promise<LeaveLeft | null> {
  try {
    const [rows, tz] = await Promise.all([loadLeaveBalances(businessId, staffId), resolveBusinessTimezone(businessId)])
    return { as_at: venueToday(tz), rows: rows.filter(r => !PRIVATE.test(r.leave_type)).map(r => ({ leave_type: r.leave_type, label: LEAVE_LABEL[r.leave_type] ?? 'Other leave', days: r.remaining_days })) }
  } catch (e) { console.error('[my-payslips] leave balance not read:', e instanceof Error ? e.message : String(e)); return null }
}
