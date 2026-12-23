/** TEAM-3 — the reads behind leave-accrual.ts. Server only; the caller has checked the business. A failed read throws (RULE 7). */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { localWallClock } from './award-pay'
import { venueDayWindow, venueToday } from './schedule-week'
import { readHr } from './person-hr'
import { accrueLeave, dayHoursOf, weekHoursOf, type Accrual, type AccrualLeave, type AccrualPerson, type AccrualSheet } from './leave-accrual'

export interface PersonRow {
  id: string; first_name: string; last_name: string; employment_type: string | null; pay_type: string | null
  pay_rate_cents: number | null; pay_per_annum_cents: number | null; custom_fields: unknown; status: string | null; position?: string | null; start_date?: string | null
}
export interface BuiltUp { accrual: Accrual; days: number | null; hours: number }
export interface AccrualSet { byKey: Map<string, BuiltUp>; people: Map<string, PersonRow>; today: string; timezone: string }

export const poolOf = (t: string) => (t === 'personal' ? 'sick' : t)
export const nameOf = (p: Pick<PersonRow, 'first_name' | 'last_name'>) => `${p.first_name ?? ''} ${p.last_name ?? ''}`.trim()
export const accrualPerson = (p: PersonRow): AccrualPerson => { const hr = readHr(p.custom_fields); return { employment_type: p.employment_type, week_hours: hr.week_hours, day_hours: hr.day_hours } }

/** The base hourly rate leave is paid at, in cents; null when it is not on file. */
export function baseRateCents(p: PersonRow): number | null {
  if (Number(p.pay_rate_cents) > 0) return Number(p.pay_rate_cents)
  const wk = weekHoursOf(accrualPerson(p))
  if (p.pay_type === 'salary' && Number(p.pay_per_annum_cents) > 0 && wk) return Math.round(Number(p.pay_per_annum_cents) / 52 / wk)
  return null
}

const PAGE = 1000, MAX_ROWS = 20_000
interface SheetRow { staff_member_id: string | null; clock_in: string; clock_out: string | null; break_minutes: number | null; break_type: string | null; hours_worked: number | string | null; approved: boolean | null; status: string | null }

/** Leave built up since each balance was set. `latest` = one entry per person and kind, with the date its figure counts from. */
export async function accrualsFor(businessId: string, latest: Array<{ staff_member_id: string; leave_type: string; as_at: string }>, now = new Date()): Promise<AccrualSet> {
  const timezone = await resolveBusinessTimezone(businessId), today = venueToday(timezone, now)
  const ids = [...new Set(latest.map(l => l.staff_member_id))]
  const out: AccrualSet = { byKey: new Map(), people: new Map(), today, timezone }
  if (!ids.length) return out
  const earliest = latest.reduce((m, l) => (l.as_at < m ? l.as_at : m), today)
  const win = venueDayWindow(earliest, today, timezone)
  const [peopleQ, leaveQ] = await Promise.all([
    supabaseAdmin.from('staff_members').select('id,first_name,last_name,employment_type,pay_type,pay_rate_cents,pay_per_annum_cents,custom_fields,status,position,start_date').eq('business_id', businessId).in('id', ids),
    supabaseAdmin.from('staff_leave').select('staff_id,leave_type,start_date,end_date,days_taken').eq('business_id', businessId).eq('status', 'approved').in('staff_id', ids).gte('end_date', earliest),
  ])
  if (peopleQ.error) throw new Error('staff_members read failed: ' + peopleQ.error.message)
  if (leaveQ.error) throw new Error('staff_leave read failed: ' + leaveQ.error.message)
  const sheets: SheetRow[] = []
  for (let off = 0; ; off += PAGE) {
    const q = await supabaseAdmin.from('pos_timesheets').select('staff_member_id,clock_in,clock_out,break_minutes,break_type,hours_worked,approved,status')
      .eq('business_id', businessId).in('staff_member_id', ids).gte('clock_in', win.from).lte('clock_in', win.to).order('clock_in').range(off, off + PAGE - 1)
    if (q.error) throw new Error('pos_timesheets read failed: ' + q.error.message)
    const page = (q.data ?? []) as SheetRow[]
    sheets.push(...page)
    if (page.length < PAGE) break
    if (sheets.length >= MAX_ROWS) throw new Error('Too many timesheets to add up leave in one go. Set a newer opening balance.')
  }
  for (const p of (peopleQ.data ?? []) as PersonRow[]) out.people.set(p.id, p)
  const byStaff = new Map<string, AccrualSheet[]>()
  for (const s of sheets) {
    if (!s.staff_member_id || !s.clock_out) continue
    const span = Math.max(0, (Date.parse(s.clock_out) - Date.parse(s.clock_in)) / 3_600_000 - (s.break_type === 'paid' ? 0 : Number(s.break_minutes) || 0) / 60)
    const hours = Number(s.hours_worked) > 0 ? Number(s.hours_worked) : +span.toFixed(2)
    const list = byStaff.get(s.staff_member_id) ?? []
    list.push({ date: localWallClock(s.clock_in, timezone).slice(0, 10), hours, approved: s.approved === true || s.status === 'approved' })
    byStaff.set(s.staff_member_id, list)
  }
  const leave = (leaveQ.data ?? []) as Array<AccrualLeave & { staff_id: string }>
  for (const l of latest) {
    const p = out.people.get(l.staff_member_id)
    if (!p) continue
    const a = accrueLeave(accrualPerson(p), l.as_at, today, byStaff.get(p.id) ?? [], leave.filter(x => x.staff_id === p.id).map(x => ({ ...x, days_taken: Number(x.days_taken) || 0 })))
    const annual = poolOf(l.leave_type) === 'annual'
    out.byKey.set(p.id + poolOf(l.leave_type), { accrual: a, days: annual ? a.annual_days : a.personal_days, hours: annual ? a.annual_hours : a.personal_hours })
  }
  return out
}

export { dayHoursOf }
