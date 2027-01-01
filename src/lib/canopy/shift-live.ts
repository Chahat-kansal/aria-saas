/**
 * CANOPY-SHIFT-2 — the live side of the day: who should be here and isn't, who must have a meal break soon, what the wages are
 * against the sales, and what was out of the ordinary. Every figure comes from the engine that already owns it (Who's in, the
 * award rules, the timesheet pay); the rules here are pure so they can be tested.
 */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { addDaysYmd } from '@/lib/date-au'
import { allRows } from '@/lib/pos/read-all'
import { labourToday, type LabourToday } from '@/lib/staff/attention'
import { AWARD_RULES } from '@/lib/staff/award-rules'
import { mealLimitHours } from '@/lib/staff/break-plan'
import { loadAwardContext } from '@/lib/staff/roster'
import { breaksOf } from '@/lib/staff/time-clock'
import { GRACE_MIN } from '@/lib/staff/timesheet-check'
import { loadCheckedDays } from '@/lib/staff/timesheet-check-load'
import { lateWords, type InRow } from '@/lib/staff/whos-in'
import { loadWhosIn } from '@/lib/staff/whos-in-load'

export interface Punch { name: string; clock_in: string; allowances: unknown }
/** Half an hour's warning, so a break can still be given in time. */
export const BREAK_WARN_MIN = 30

/** Who must stop for a meal soon, or should have already. Nobody is named without a known award limit. */
export function breaksDue(on: Punch[], limitHours: number | null, now: Date): Array<{ name: string; by: string; over: boolean }> {
  if (limitHours === null) return []
  return on.filter(p => breaksOf(p.allowances).length === 0).map(p => ({ name: p.name, by: new Date(Date.parse(p.clock_in) + limitHours * 3_600_000) }))
    .filter(p => p.by.getTime() - now.getTime() <= BREAK_WARN_MIN * 60_000)
    .map(p => ({ name: p.name, by: p.by.toISOString(), over: p.by.getTime() <= now.getTime() }))
}

export const notHere = (rows: InRow[]) => rows.filter(r => r.group === 'missing' && (r.late_minutes ?? 0) > GRACE_MIN).map(r => `${r.first} is ${lateWords(r.late_minutes!)}`)

export interface TeamNow { missing: string[]; breaks: ReturnType<typeof breaksDue> }
export async function teamNow(businessId: string, now = new Date()): Promise<TeamNow> {
  const [who, ctx, open] = await Promise.all([loadWhosIn(businessId, false, now), loadAwardContext(businessId),
    allRows(supabaseAdmin.from('pos_timesheets').select('id, staff_name, staff_member_id, clock_in, allowances').eq('business_id', businessId).is('clock_out', null).order('id'))])
  if (open.error) throw new Error(open.error.message)
  const first = new Map(who.rows.map(r => [r.id, r.first]))
  const punches = ((open.data ?? []) as Array<{ staff_name: string | null; staff_member_id: string | null; clock_in: string; allowances: unknown }>)
    .filter(p => now.getTime() - Date.parse(p.clock_in) < 16 * 3_600_000) // older than that is a forgotten clock-out, not a break to give
    .map(p => ({ name: first.get(p.staff_member_id ?? '') ?? p.staff_name ?? 'Someone', clock_in: p.clock_in, allowances: p.allowances }))
  return { missing: notHere(who.rows), breaks: breaksDue(punches, mealLimitHours(ctx.awards.map(k => AWARD_RULES[k].breaks.max_without_meal_hours)), now) }
}

export async function wagesOn(businessId: string, date: string, tz: string, now = new Date()): Promise<LabourToday> {
  // From the day before: someone who started before midnight is still being paid now. labourToday counts them from midnight only.
  return labourToday(businessId, date, tz, (await loadCheckedDays(businessId, addDaysYmd(date, -1), date, { now })).sheets, now)
}

/** Out of the ordinary, against this shop's own last four weeks. With too few days behind it, it stays quiet. */
export function unusual(i: { back: number; back_before: number; days_before: number; cash: Array<number | null>; sales: number; usual: number | null }): string[] {
  const out: string[] = [], per = i.days_before ? i.back_before / i.days_before : 0
  if (i.days_before >= 7 && i.back >= 3 && i.back >= per * 2) out.push(`${i.back} refunds and voids. A day here usually has ${per < 1 ? 'fewer than one' : `about ${Math.round(per)}`}.`)
  for (const d of i.cash) if (d !== null && Math.abs(d) >= 10) out.push(`The till was $${Math.abs(d).toFixed(2)} ${d < 0 ? 'short' : 'over'}.`)
  if (i.usual !== null && i.usual >= 100 && i.sales <= i.usual * 0.6) out.push('Sales were well under a usual day like this.')
  if (i.usual !== null && i.usual >= 100 && i.sales >= i.usual * 1.5) out.push('Sales were well over a usual day like this.')
  return out
}
