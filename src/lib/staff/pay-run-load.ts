/** TEAM-3 — one pay run with what a pay slip or a file needs beside it: the employer, and each person's fund and details. Server only; the caller has checked the business. */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { localWallClock } from './award-pay'
import type { PayrollLineItem } from './payroll'
import { readHr } from './person-hr'
import type { FilePerson, FileRun } from './pay-files'
import { paidOn } from './pay-paid'
import { buildPayslip, type Payslip } from './payslip'

export interface RunBundle { run: FileRun & { status: string; stp_lodged_at: string | null; /** The venue's calendar date of that moment. */ stp_lodged_on: string | null; /** TEAM-8 — the day somebody marked it as paid; `paid_on` stays the day of approval, which the files use. */ marked_paid_on?: string | null }; lines: PayrollLineItem[]; employer: { name: string | null; abn: string | null }; people: Record<string, FilePerson> }

export async function loadRunBundle(businessId: string, runId: string): Promise<RunBundle | null> {
  const [runQ, bizQ, tz] = await Promise.all([
    supabaseAdmin.from('payroll_runs').select('id,period_start,period_end,status,approved_at,stp_lodged_at,line_items,notes').eq('id', runId).eq('business_id', businessId).limit(1).maybeSingle(),
    supabaseAdmin.from('businesses').select('name,abn').eq('id', businessId).limit(1).maybeSingle(),
    resolveBusinessTimezone(businessId),
  ])
  if (runQ.error) throw new Error('payroll_runs read failed: ' + runQ.error.message)
  if (bizQ.error) throw new Error('businesses read failed: ' + bizQ.error.message)
  if (!runQ.data) return null
  const r = runQ.data as { id: string; period_start: string; period_end: string; status: string; approved_at: string | null; stp_lodged_at: string | null; line_items: unknown; notes?: string | null }
  const lines = (Array.isArray(r.line_items) ? r.line_items : []) as PayrollLineItem[]
  return {
    run: { id: r.id, period_start: r.period_start, period_end: r.period_end, status: r.status, stp_lodged_at: r.stp_lodged_at, stp_lodged_on: r.stp_lodged_at ? localWallClock(r.stp_lodged_at, tz).slice(0, 10) : null, paid_on: r.status === 'approved' && r.approved_at ? localWallClock(r.approved_at, tz).slice(0, 10) : null, marked_paid_on: r.status === 'approved' ? paidOn(r.notes) : null, notes: r.notes ?? null },
    lines, employer: { name: (bizQ.data as { name?: string | null } | null)?.name ?? null, abn: (bizQ.data as { abn?: string | null } | null)?.abn ?? null },
    people: await filePeople(businessId, lines.map(l => l.staff_member_id).filter((x): x is string => !!x)),
  }
}

export async function filePeople(businessId: string, ids: string[]): Promise<Record<string, FilePerson>> {
  if (!ids.length) return {}
  // The tax file number is read ONLY to say whether one is on record. It is never returned or written anywhere.
  const { data, error } = await supabaseAdmin.from('staff_members').select('id,employment_type,date_of_birth,start_date,tax_file_number,custom_fields').eq('business_id', businessId).in('id', [...new Set(ids)])
  if (error) throw new Error('staff_members read failed: ' + error.message)
  return Object.fromEntries(((data ?? []) as Array<{ id: string; employment_type: string | null; date_of_birth: string | null; start_date: string | null; tax_file_number: string | null; custom_fields: unknown }>)
    .map(p => [p.id, { staff_member_id: p.id, employment_type: p.employment_type, date_of_birth: p.date_of_birth, start_date: p.start_date, tfn_on_file: !!String(p.tax_file_number ?? '').trim(), fund: readHr(p.custom_fields).super_fund }]))
}

export const payslipsOf = (b: RunBundle): Payslip[] => b.lines.map(l => buildPayslip({ ...b.run, paid_on: b.run.marked_paid_on ?? null, approved_on: b.run.paid_on }, l, b.employer, (l.staff_member_id ? b.people[l.staff_member_id]?.fund?.name : null) ?? null))
