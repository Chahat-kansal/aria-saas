/**
 * TEAM-5 — sales and hours per person over the SAME days. The page divided 30 or 90 days of sales by the last 7 days of hours, and read at most
 * 2,000 sales, so $ an hour was wrong on every choice but 7 days. Server only; owner only.
 */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { addDaysYmd } from '@/lib/date-au'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { REVENUE_PAGE_SIZE } from '@/lib/aria/revenue-snapshot'
import { computeHours } from './timesheets'
import { venueDayWindow, venueToday } from './schedule-week'

export interface PersonResult { name: string; sales_cents: number; count: number; hours: number; /** null = no hours on the clock, so an hourly figure would mean nothing. */ per_hour_cents: number | null }
export interface Performance { from: string; to: string; people: PersonResult[]; /** Completed sales with nobody's name on them. */ unnamed: number }
const key = (n: string) => n.trim().toLowerCase().replace(/\s+/g, ' ')

export function combine(sales: Array<{ served_by: string | null; total_amount: number | string | null }>, sheets: Array<{ name: string; hours: number }>): { people: PersonResult[]; unnamed: number } {
  const all = new Map<string, PersonResult>(); let unnamed = 0
  const row = (name: string) => { const k = key(name), r = all.get(k) ?? { name: name.trim(), sales_cents: 0, count: 0, hours: 0, per_hour_cents: null }; all.set(k, r); return r }
  for (const s of sheets) if (s.name.trim()) { const r = row(s.name); r.hours += s.hours }
  for (const s of sales) { if (!s.served_by?.trim()) { unnamed++; continue } const r = row(s.served_by); r.sales_cents += Math.round(Number(s.total_amount ?? 0) * 100); r.count++ }
  const people = [...all.values()].map(r => ({ ...r, hours: +r.hours.toFixed(2), per_hour_cents: r.hours > 0 && r.count ? Math.round(r.sales_cents / r.hours) : null }))
  return { unnamed, people: people.sort((a, b) => (b.per_hour_cents ?? -1) - (a.per_hour_cents ?? -1) || b.sales_cents - a.sales_cents || a.name.localeCompare(b.name)) }
}

async function pages<T extends { id: string }>(read: (after: string | null) => PromiseLike<{ data: unknown; error: { message: string } | null }>, what: string): Promise<T[]> {
  const out: T[] = []
  for (let last: string | null = null; ;) {
    const { data, error } = await read(last)
    if (error) throw new Error(what + ' read failed: ' + error.message)
    const rows = (data ?? []) as T[]
    out.push(...rows)
    if (rows.length < REVENUE_PAGE_SIZE) return out
    last = rows[rows.length - 1].id
  }
}
/** The last `days` venue days, today included, midnight to midnight, for sales and hours alike. */
export async function loadPerformance(businessId: string, days: number, now = new Date()): Promise<Performance> {
  const tz = await resolveBusinessTimezone(businessId), to = venueToday(tz, now), from = addDaysYmd(to, 1 - days), w = venueDayWindow(from, to, tz)
  const [sales, sheets, staffQ] = await Promise.all([
    pages<{ id: string; served_by: string | null; total_amount: number | string | null }>(after => {
      const q = supabaseAdmin.from('pos_sales').select('id,served_by,total_amount').eq('business_id', businessId).eq('status', 'completed').gte('created_at', w.from).lte('created_at', w.to)
      return (after ? q.gt('id', after) : q).order('id').limit(REVENUE_PAGE_SIZE)
    }, 'pos_sales'),
    pages<{ id: string; staff_member_id: string | null; staff_name: string | null; clock_in: string; clock_out: string | null; break_minutes: number | null }>(after => {
      const q = supabaseAdmin.from('pos_timesheets').select('id,staff_member_id,staff_name,clock_in,clock_out,break_minutes').eq('business_id', businessId).gte('clock_in', w.from).lte('clock_in', w.to)
      return (after ? q.gt('id', after) : q).order('id').limit(REVENUE_PAGE_SIZE)
    }, 'pos_timesheets'),
    supabaseAdmin.from('staff_members').select('id,first_name,last_name').eq('business_id', businessId),
  ])
  if (staffQ.error) throw new Error('staff_members read failed: ' + staffQ.error.message)
  const names = new Map(((staffQ.data ?? []) as Array<{ id: string; first_name: string; last_name: string | null }>).map(p => [p.id, `${p.first_name} ${p.last_name ?? ''}`.trim()]))
  return { from, to, ...combine(sales, sheets.filter(s => s.clock_out).map(s => ({ name: (s.staff_member_id && names.get(s.staff_member_id)) || s.staff_name || '', hours: computeHours(s.clock_in, s.clock_out!, Number(s.break_minutes) || 0) }))) }
}
