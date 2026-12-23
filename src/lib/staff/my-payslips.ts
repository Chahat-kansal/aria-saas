/** TEAM-3's own-pay-slips read, moved here unchanged by TEAM-2 so "Ask about me" reads the same ones. Only this person's line leaves it. Server only. */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { localWallClock } from './award-pay'
import type { PayrollLineItem } from './payroll'
import { filePeople } from './pay-run-load'
import { buildPayslip, type Payslip } from './payslip'

export async function myPayslips(businessId: string, staffId: string): Promise<Payslip[]> {
  const [runsQ, bizQ, tz, people] = await Promise.all([
    supabaseAdmin.from('payroll_runs').select('id,period_start,period_end,status,approved_at,line_items').eq('business_id', businessId).eq('status', 'approved').order('period_end', { ascending: false }).limit(60),
    supabaseAdmin.from('businesses').select('name,abn').eq('id', businessId).limit(1).maybeSingle(),
    resolveBusinessTimezone(businessId), filePeople(businessId, [staffId]),
  ])
  if (runsQ.error) throw new Error('payroll_runs read failed: ' + runsQ.error.message)
  if (bizQ.error) throw new Error('businesses read failed: ' + bizQ.error.message)
  const employer = { name: (bizQ.data as { name?: string | null } | null)?.name ?? null, abn: (bizQ.data as { abn?: string | null } | null)?.abn ?? null }
  return ((runsQ.data ?? []) as Array<{ id: string; period_start: string; period_end: string; status: string; approved_at: string | null; line_items: unknown }>).flatMap(r => {
    const mine = ((Array.isArray(r.line_items) ? r.line_items : []) as PayrollLineItem[]).find(l => l.staff_member_id === staffId)
    return mine ? [buildPayslip({ id: r.id, period_start: r.period_start, period_end: r.period_end, status: r.status, paid_on: r.approved_at ? localWallClock(r.approved_at, tz).slice(0, 10) : null }, mine, employer, people[staffId]?.fund?.name ?? null)] : []
  })
}
