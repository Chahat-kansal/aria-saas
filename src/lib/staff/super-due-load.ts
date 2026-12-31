/** M15 — the reads and the one write behind the Super tab. Server only; the caller has checked who is asking. A failed read throws: "could not look" is not "nothing owed". */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { allRows } from '@/lib/pos/read-all'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { addDaysYmd } from '@/lib/date-au'
import { localWallClock } from './award-pay'
import { superGuaranteePct } from './pay-tax'
import { PAYDAY_SUPER } from './pay-extras'
import { payForSheets, type PaidSheet } from './rates-on-file'
import { heldBy, runsAround } from './payroll-once'
import { mondayOf, venueToday } from './schedule-week'
import { owing, superPays, withSuperSent, type SuperPay, type SuperRun } from './super-due'

const LOOK_BACK_DAYS = 45
export interface Coming { /** Super on hours worked and not in an approved pay yet. null = nobody has a pay rate on file. */ building_cents: number | null; building_hours: number; unpriced_hours: number; rostered: Array<{ week_start: string; cents: number | null }>; rate_pct: number }
export interface SuperView { today: string; pays: SuperPay[]; owed_cents: number; late: number; next: SuperPay | null; coming: Coming; source: string; read_on: string }

export async function loadSuperPays(businessId: string, now = new Date()): Promise<{ today: string; tz: string; pays: SuperPay[] }> {
  const tz = await resolveBusinessTimezone(businessId), today = venueToday(tz, now)
  const { data, error } = await supabaseAdmin.from('payroll_runs').select('id,period_start,period_end,status,approved_at,notes,line_items').eq('business_id', businessId).eq('status', 'approved').gte('period_end', addDaysYmd(PAYDAY_SUPER.from, -62)).order('period_start', { ascending: false }).limit(120)
  if (error) throw new Error('payroll_runs read failed: ' + error.message)
  const rows = (data ?? []) as Array<{ id: string; period_start: string; period_end: string; status: string; approved_at: string | null; notes: string | null; line_items: unknown }>
  const runs: SuperRun[] = rows.map(r => ({ ...r, approved_on: r.approved_at ? localWallClock(r.approved_at, tz).slice(0, 10) : null }))
  const ids = [...new Set(runs.flatMap(r => (Array.isArray(r.line_items) ? r.line_items as Array<{ staff_member_id?: string | null }> : []).map(l => l?.staff_member_id).filter((x): x is string => !!x)))]
  const people = ids.length ? await supabaseAdmin.from('staff_members').select('id,start_date').eq('business_id', businessId).in('id', ids) : { data: [], error: null }
  if (people.error) throw new Error('staff_members read failed: ' + people.error.message)
  return { today, tz, pays: superPays(runs, Object.fromEntries(((people.data ?? []) as Array<{ id: string; start_date: string | null }>).map(p => [p.id, p.start_date])), today) }
}

export async function loadSuper(businessId: string, now = new Date()): Promise<SuperView> {
  const { today, tz, pays } = await loadSuperPays(businessId, now), from = addDaysYmd(today, -LOOK_BACK_DAYS), rate = superGuaranteePct(today)
  const [sheetQ, runs, rosterQ] = await Promise.all([
    allRows<PaidSheet & { id: string }>(supabaseAdmin.from('pos_timesheets').select('id,staff_member_id,staff_id,clock_in,hours_worked,total_pay_cents,pay_rate_cents').eq('business_id', businessId).gte('clock_in', from + 'T00:00:00Z').not('clock_out', 'is', null).order('id')),
    runsAround(businessId, from, today),
    supabaseAdmin.from('pos_rosters').select('week_start,total_cost_cents,shifts').eq('business_id', businessId).eq('published', true).gt('week_start', mondayOf(today)).lte('week_start', addDaysYmd(today, 21)).order('week_start'),
  ])
  if (sheetQ.error) throw new Error('pos_timesheets read failed: ' + sheetQ.error.message)
  if (rosterQ.error) throw new Error('pos_rosters read failed: ' + rosterQ.error.message)
  const paid = heldBy(runs, { approvedOnly: true }), sheets = ((sheetQ.data ?? []) as Array<PaidSheet & { id: string }>).filter(s => !paid.has(String(s.id)))
  const priced = await payForSheets(businessId, sheets, tz), hours = sheets.reduce((t, s) => t + (Number(s.hours_worked) || 0), 0)
  const weeks = new Map<string, number | null>()
  for (const r of (rosterQ.data ?? []) as Array<{ week_start: string; total_cost_cents: number | null; shifts: unknown }>) {
    if (!Array.isArray(r.shifts) || !r.shifts.length) continue
    const w = r.week_start.slice(0, 10), c = Number(r.total_cost_cents) > 0 ? Number(r.total_cost_cents) : null, had = weeks.get(w)
    weeks.set(w, had === null || c === null ? null : (had ?? 0) + c)
  }
  const o = owing(pays)
  return {
    today, pays, owed_cents: o.cents, late: o.late, next: o.next, source: PAYDAY_SUPER.source, read_on: PAYDAY_SUPER.read_on,
    coming: { building_cents: hours > 0 && priced.unknown === sheets.length ? null : Math.round(priced.total * rate / 100), building_hours: +hours.toFixed(1), unpriced_hours: priced.unknown_hours, rostered: [...weeks].map(([week_start, c]) => ({ week_start, cents: c === null ? null : Math.round(c * rate / 100) })), rate_pct: rate },
  }
}

/** null = done. Aria moves no money: this only records what the owner says they did. */
export async function markSuperSent(businessId: string, runId: string, on: string | null, now = new Date()): Promise<{ error: string; status: number } | null> {
  const today = venueToday(await resolveBusinessTimezone(businessId), now)
  if (on !== null && (!/^\d{4}-\d{2}-\d{2}$/.test(on) || Number.isNaN(Date.parse(on)))) return { error: 'Pick the day it was sent.', status: 400 }
  if (on !== null && on > today) return { error: 'That day has not come yet. Mark it once the super has gone.', status: 400 }
  const { data, error } = await supabaseAdmin.from('payroll_runs').select('id,status,period_start,notes,updated_at').eq('id', runId).eq('business_id', businessId).limit(1).maybeSingle()
  if (error) return { error: error.message, status: 500 }
  if (!data) return { error: 'That pay was not found.', status: 404 }
  const run = data as { status: string; period_start: string; notes: string | null; updated_at: string }
  if (run.status !== 'approved') return { error: 'Approve the pay first.', status: 409 }
  if (on !== null && on < run.period_start.slice(0, 10)) return { error: 'That is before the first day of this pay.', status: 400 }
  // Only if nobody changed the pay since it was read: the day it was paid lives in the same notes.
  const { data: done, error: e } = await supabaseAdmin.from('payroll_runs').update({ notes: withSuperSent(run.notes, on), updated_at: now.toISOString() }).eq('id', runId).eq('business_id', businessId).eq('updated_at', run.updated_at).select('id')
  return e ? { error: e.message, status: 500 } : (done ?? []).length ? null : { error: 'That pay has just changed. Reload and try again.', status: 409 }
}
