/** M15 — the reads and the one write behind the Super tab. Server only; the caller has checked who is asking. A failed read throws: "could not look" is not "nothing owed". */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { allRows } from '@/lib/pos/read-all'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { addDaysYmd } from '@/lib/date-au'
import { localWallClock } from './award-pay'
import { payFor } from './cover'
import { filePeople } from './pay-run-load'
import { superGuaranteePct, superRateFor } from './pay-tax'
import { PAYDAY_SUPER } from './pay-extras'
import { payForSheets, type PaidSheet } from './rates-on-file'
import { heldBy, isLiveRun, runsAround } from './payroll-once'
import { loadTeamDays } from './rostered'
import { mondayOf, venueToday } from './schedule-week'
import { owing, sentPeople, superAside, superLines, superPays, withPeopleSent, withSuperSent, type AsideWork, type SuperAside, type SuperPay, type SuperRun } from './super-due'

const LOOK_BACK_DAYS = 45
export interface Coming { /** Super on hours worked and not in an approved pay yet. null = nobody has a pay rate on file. */ building_cents: number | null; building_hours: number; /** MS-MONEY — pay before tax for those same hours, for the people with a pay rate. */ building_wages_cents: number; unpriced_hours: number; rostered: Array<{ week_start: string; cents: number | null }>; rate_pct: number }
export interface SuperView { today: string; pays: SuperPay[]; owed_cents: number; late: number; next: SuperPay | null; coming: Coming; /** M15B — what to have put by before the next pay, to the end of this week. */ aside: SuperAside; week_to: string; source: string; read_on: string }

export async function loadSuperPays(businessId: string, now = new Date()): Promise<{ today: string; tz: string; pays: SuperPay[] }> {
  const tz = await resolveBusinessTimezone(businessId), today = venueToday(tz, now)
  const { data, error } = await supabaseAdmin.from('payroll_runs').select('id,period_start,period_end,status,approved_at,notes,line_items').eq('business_id', businessId).eq('status', 'approved').gte('period_end', addDaysYmd(PAYDAY_SUPER.from, -62)).order('period_start', { ascending: false }).limit(120)
  if (error) throw new Error('payroll_runs read failed: ' + error.message)
  const rows = (data ?? []) as Array<{ id: string; period_start: string; period_end: string; status: string; approved_at: string | null; notes: string | null; line_items: unknown }>
  const runs: SuperRun[] = rows.map(r => ({ ...r, approved_on: r.approved_at ? localWallClock(r.approved_at, tz).slice(0, 10) : null }))
  const ids = [...new Set(runs.flatMap(r => (Array.isArray(r.line_items) ? r.line_items as Array<{ staff_member_id?: string | null }> : []).map(l => l?.staff_member_id).filter((x): x is string => !!x)))]
  const people = Object.values(await filePeople(businessId, ids))
  return { today, tz, pays: superPays(runs, Object.fromEntries(people.map(p => [p.staff_member_id, p.start_date])), today, Object.fromEntries(people.map(p => [p.staff_member_id, p.fund ? p.fund.name || 'Fund on file' : null]))) }
}

export async function loadSuper(businessId: string, now = new Date()): Promise<SuperView> {
  const { today, tz, pays } = await loadSuperPays(businessId, now), from = addDaysYmd(today, -LOOK_BACK_DAYS), rate = superGuaranteePct(today)
  const week_to = addDaysYmd(mondayOf(today), 6)
  const [sheetQ, runs, rosterQ, staffQ, team, onNowQ] = await Promise.all([
    allRows<PaidSheet & { id: string }>(supabaseAdmin.from('pos_timesheets').select('id,staff_member_id,staff_id,clock_in,hours_worked,total_pay_cents,pay_rate_cents').eq('business_id', businessId).gte('clock_in', from + 'T00:00:00Z').not('clock_out', 'is', null).order('id')),
    runsAround(businessId, from, today),
    supabaseAdmin.from('pos_rosters').select('week_start,total_cost_cents,shifts').eq('business_id', businessId).eq('published', true).gt('week_start', mondayOf(today)).lte('week_start', addDaysYmd(today, 21)).order('week_start'),
    supabaseAdmin.from('staff_members').select('id,first_name,last_name,superannuation_rate').eq('business_id', businessId),
    loadTeamDays(businessId, addDaysYmd(today, -1), week_to, tz),
    allRows<{ staff_member_id: string | null }>(supabaseAdmin.from('pos_timesheets').select('id,staff_member_id').eq('business_id', businessId).gte('clock_in', addDaysYmd(today, -1) + 'T00:00:00Z').is('clock_out', null).order('id')),
  ])
  if (sheetQ.error) throw new Error('pos_timesheets read failed: ' + sheetQ.error.message)
  if (rosterQ.error) throw new Error('pos_rosters read failed: ' + rosterQ.error.message)
  if (staffQ.error) throw new Error('staff_members read failed: ' + staffQ.error.message)
  if (onNowQ.error) throw new Error('pos_timesheets read failed: ' + onNowQ.error.message)
  const paid = heldBy(runs, { approvedOnly: true }), sheets = ((sheetQ.data ?? []) as Array<PaidSheet & { id: string }>).filter(s => !paid.has(String(s.id)))
  const priced = await payForSheets(businessId, sheets, tz), hours = sheets.reduce((t, s) => t + (Number(s.hours_worked) || 0), 0)
  const weeks = new Map<string, number | null>()
  for (const r of (rosterQ.data ?? []) as Array<{ week_start: string; total_cost_cents: number | null; shifts: unknown }>) {
    if (!Array.isArray(r.shifts) || !r.shifts.length) continue
    const w = r.week_start.slice(0, 10), c = Number(r.total_cost_cents) > 0 ? Number(r.total_cost_cents) : null, had = weeks.get(w)
    weeks.set(w, had === null || c === null ? null : (had ?? 0) + c)
  }
  const o = owing(pays)
  // M15B — the same priced hours, less those already on a draft run (its own super is counted instead), and the shifts still to come this week.
  const staff = new Map(((staffQ.data ?? []) as Array<{ id: string; first_name: string | null; last_name: string | null; superannuation_rate: unknown }>).map(p => [p.id, { name: `${p.first_name ?? ''} ${p.last_name ?? ''}`.trim(), rate: p.superannuation_rate }]))
  const held = heldBy(runs), worked = sheets.flatMap((s, i): AsideWork[] => { const id = [s.staff_member_id, s.staff_id].find(x => x && staff.has(x)) ?? null; return held.has(String(s.id)) || !(Number(s.hours_worked) > 0) ? [] : [{ staff_member_id: id, name: (id && staff.get(id)!.name) || 'Someone not on the staff list', cents: priced.cents[i] }] })
  const wall = localWallClock(now.toISOString(), tz).slice(0, 16), onNow = new Set((onNowQ.data ?? []).map(s => s.staff_member_id))
  const ahead = new Map<string, typeof team.shifts>()
  for (const s of team.shifts) if (s.staff_member_id && !s.declined_at && s.end_time.slice(0, 16) > wall && (s.start_time.slice(0, 16) > wall || onNow.has(s.staff_member_id))) ahead.set(s.staff_member_id, [...(ahead.get(s.staff_member_id) ?? []), s])
  const toCome = (await Promise.all([...ahead].map(async ([id, list]) => {
    const pay = await payFor(businessId, id, list.map(s => ({ id: s.id, start: s.start_time, end: s.end_time, break_minutes: s.break_minutes ?? 0, role: s.role })))
    return list.map((s): AsideWork => ({ staff_member_id: id, name: s.staff_name, cents: pay.get(s.id) ?? null }))
  }))).flat()
  const draft = runs.filter(r => isLiveRun(r.status) && String(r.status).toLowerCase() !== 'approved').reduce((t, r) => t + superLines(r.line_items).reduce((x, l) => x + Number(l.super_cents), 0), 0)
  return {
    aside: superAside(o.cents, draft, worked, toCome, id => superRateFor(id ? staff.get(id)?.rate : null, today)), week_to,
    today, pays, owed_cents: o.cents, late: o.late, next: o.next, source: PAYDAY_SUPER.source, read_on: PAYDAY_SUPER.read_on,
    coming: { building_cents: hours > 0 && priced.unknown === sheets.length ? null : Math.round(priced.total * rate / 100), building_hours: +hours.toFixed(1), building_wages_cents: priced.total, unpriced_hours: priced.unknown_hours, rostered: [...weeks].map(([week_start, c]) => ({ week_start, cents: c === null ? null : Math.round(c * rate / 100) })), rate_pct: rate },
  }
}

/** null = done. Aria moves no money: this only records what the owner says they did. */
export async function markSuperSent(businessId: string, runId: string, on: string | null, now = new Date(), /** M15B — keys of the people it is for. null = everybody still to send, or everybody when all are already marked or the mark comes off. */ people: string[] | null = null): Promise<{ error: string; status: number } | null> {
  const today = venueToday(await resolveBusinessTimezone(businessId), now)
  if (on !== null && (!/^\d{4}-\d{2}-\d{2}$/.test(on) || Number.isNaN(Date.parse(on)))) return { error: 'Pick the day it was sent.', status: 400 }
  if (on !== null && on > today) return { error: 'That day has not come yet. Mark it once the super has gone.', status: 400 }
  const { data, error } = await supabaseAdmin.from('payroll_runs').select('id,status,period_start,notes,line_items,updated_at').eq('id', runId).eq('business_id', businessId).limit(1).maybeSingle()
  if (error) return { error: error.message, status: 500 }
  if (!data) return { error: 'That pay was not found.', status: 404 }
  const run = data as { status: string; period_start: string; notes: string | null; line_items: unknown; updated_at: string }
  if (run.status !== 'approved') return { error: 'Approve the pay first.', status: 409 }
  if (on !== null && on < run.period_start.slice(0, 10)) return { error: 'That is before the first day of this pay.', status: 400 }
  const keys = superLines(run.line_items).map(l => l.key)
  if (people && (!people.length || people.some(k => !keys.includes(k)))) return { error: 'Someone on that list has no super on this pay. Reload and try again.', status: 400 }
  const unsent = keys.filter(k => !sentPeople(run.notes, keys).has(k)), chosen = people ?? (on && unsent.length ? unsent : keys)
  const notes = keys.length ? withPeopleSent(run.notes, keys, chosen, on) : withSuperSent(run.notes, on)
  // Only if nobody changed the pay since it was read: the day it was paid lives in the same notes.
  const { data: done, error: e } = await supabaseAdmin.from('payroll_runs').update({ notes, updated_at: now.toISOString() }).eq('id', runId).eq('business_id', businessId).eq('updated_at', run.updated_at).select('id')
  return e ? { error: e.message, status: 500 } : (done ?? []).length ? null : { error: 'That pay has just changed. Reload and try again.', status: 409 }
}
