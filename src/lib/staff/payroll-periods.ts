/**
 * TEAM-7 job 9 (bar 25) — pay periods, and the lock. Server only; the caller has checked the business and, for closing, the owner.
 *
 * WHAT LOCKS A TIMESHEET, and this is all of it:
 *   1. it is in a closed pay period (pay_periods.status = 'closed' over its venue day), or
 *   2. an approved pay run has paid it (pos_timesheets.payroll_run_id).
 * Every server route that changes, adds or removes a timesheet by hand asks `lockedWhy` first. A period closes only once every
 * timesheet in it is finished and approved, and an approved timesheet cannot be edited, so nothing can be half-way through.
 * What does NOT lock: a direct database login. The owner's own row security lets the owner write the table; a trigger would be
 * needed, and that is schema.
 *
 * A period is the Monday-to-Sunday week, for the whole business, unless a pay_periods row already covers those days: Aria has no
 * setting for how long a shop's pay period is. A fortnightly shop closes its two weeks.
 */
import { allRows } from '@/lib/pos/read-all'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { addDaysYmd } from '@/lib/date-au'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { localWallClock } from './award-pay'
import { mondayOf, venueDayWindow, venueToday } from './schedule-week'

export interface Period { id: string; period_start: string; period_end: string; status: string; closed_at: string | null }
const COLS = 'id,period_start,period_end,status,closed_at'
const au = (ymd: string) => ymd.slice(0, 10).split('-').reverse().join('/')

/** Periods touching these venue days. A failed read throws: "not closed" must never be a guess. */
export async function periodsOver(businessId: string, from: string, to: string): Promise<Period[]> {
  const { data, error } = await supabaseAdmin.from('pay_periods').select(COLS).eq('business_id', businessId).lte('period_start', to).gte('period_end', from).order('period_start')
  if (error) throw new Error('pay_periods read failed: ' + error.message)
  return ((data ?? []) as Period[]).map(p => ({ ...p, period_start: p.period_start.slice(0, 10), period_end: p.period_end.slice(0, 10) }))
}
export const closedOver = async (businessId: string, day: string): Promise<Period | null> => (await periodsOver(businessId, day, day)).find(p => p.status === 'closed') ?? null

export const closedWords = (p: Pick<Period, 'period_start' | 'period_end'>) => `The pay period ${au(p.period_start)} to ${au(p.period_end)} is closed and locked, so this cannot be changed. Make a correction instead: it is paid in the next pay run.`
export const PAID_WORDS = 'These hours have already been paid in an approved pay run, so this cannot be changed. Make a correction instead: it is paid in the next pay run.'

/** Why a timesheet cannot be changed, in words, or null. `days` = every venue day it is on or would move to. */
export async function lockedWhy(businessId: string, sheet: { payroll_run_id?: unknown } | null, days: string[]): Promise<string | null> {
  for (const d of [...new Set(days)]) { const p = await closedOver(businessId, d); if (p) return closedWords(p) }
  return sheet?.payroll_run_id ? PAID_WORDS : null
}
/** The venue day of a stored instant. */
export async function venueDayOf(businessId: string, iso: string): Promise<string> { return localWallClock(iso, await resolveBusinessTimezone(businessId)).slice(0, 10) }

export interface PeriodState { from: string; to: string; state: 'open' | 'closed'; closed_at: string | null }
export async function periodForWeek(businessId: string, week: string): Promise<PeriodState> {
  const from = mondayOf(week), to = addDaysYmd(from, 6), over = await periodsOver(businessId, from, to), p = over.find(x => x.period_start <= from && x.period_end >= to) ?? over[0]
  return p ? { from: p.period_start, to: p.period_end, state: p.status === 'closed' ? 'closed' : 'open', closed_at: p.closed_at } : { from, to, state: 'open', closed_at: null }
}

/** Timesheets in these days that are not ready to be locked. */
async function notReady(businessId: string, from: string, to: string, tz: string): Promise<{ running: number; waiting: number; ids: string[] }> {
  const w = venueDayWindow(from, to, tz)
  const { data, error } = await allRows<{ id: string; clock_out: string | null; approved: boolean | null }>(supabaseAdmin.from('pos_timesheets').select('id,clock_out,approved').eq('business_id', businessId).gte('clock_in', w.from).lte('clock_in', w.to).order('id'))
  if (error) throw new Error('pos_timesheets read failed: ' + error.message)
  const rows = data ?? []
  return { running: rows.filter(r => !r.clock_out).length, waiting: rows.filter(r => r.clock_out && r.approved !== true).length, ids: rows.map(r => r.id) }
}
const n = (k: number, one: string) => `${k} ${one}${k === 1 ? '' : 's'}`

export type CloseResult = { closed: PeriodState } | { refused: string; status: number }
export async function closePeriod(businessId: string, week: string, by: string, now = new Date()): Promise<CloseResult> {
  const tz = await resolveBusinessTimezone(businessId), at = now.toISOString(), p0 = await periodForWeek(businessId, week)
  if (p0.state === 'closed') return { closed: p0 }
  const { from, to } = p0
  if (venueToday(tz, now) <= to) return { refused: `This pay period runs to ${au(to)}. It can be closed once that day is over.`, status: 409 }
  const why = (r: { running: number; waiting: number }) => (r.running || r.waiting ? `Not closed: ${[r.waiting ? `${n(r.waiting, 'timesheet')} not approved yet` : '', r.running ? `${n(r.running, 'timesheet')} with no finish time` : ''].filter(Boolean).join(' and ')}. Sort those out first, then close.` : null)
  const before = why(await notReady(businessId, from, to, tz))
  if (before) return { refused: before, status: 409 }

  const open = (await periodsOver(businessId, from, to)).find(p => p.period_start === from && p.status === 'open')
  let id = open?.id ?? null
  if (open) {
    const { data, error } = await supabaseAdmin.from('pay_periods').update({ status: 'closed', closed_by: by, closed_at: at, updated_at: at }).eq('id', open.id).eq('business_id', businessId).eq('status', 'open').select('id')
    if (error) return { refused: error.message, status: 500 }
    if (!data?.length) return { closed: await periodForWeek(businessId, week) }   // someone else closed it a moment ago
  } else {
    const { data, error } = await supabaseAdmin.from('pay_periods').insert({ business_id: businessId, period_start: from, period_end: to, status: 'closed', closed_by: by, closed_at: at }).select('id').single()
    if (error) {
      // Two people closing at once: the unique rule lets one through, and the period is closed either way.
      if ((error as { code?: string }).code === '23505') return { closed: await periodForWeek(businessId, week) }
      return { refused: error.message, status: 500 }
    }
    id = String((data as { id: string }).id)
  }
  // Look again now that it says closed: hours added in that same moment are not approved, and must not be locked away unseen.
  const after = await notReady(businessId, from, to, tz), late = why(after)
  if (late) {
    const { error } = await supabaseAdmin.from('pay_periods').update({ status: 'open', closed_by: null, closed_at: null, updated_at: at }).eq('id', id!).eq('business_id', businessId)
    return { refused: error ? `${late} The period could not be opened again (${error.message}).` : late, status: 409 }
  }
  // Which period each timesheet belongs to. The lock does not depend on this mark: it is asked by date.
  for (let i = 0; i < after.ids.length; i += 100) {
    const { error } = await supabaseAdmin.from('pos_timesheets').update({ pay_period_id: id }).eq('business_id', businessId).in('id', after.ids.slice(i, i + 100))
    if (error) console.error('[pay-period] closed, but some timesheets were not marked with their period:', id, error.message)
  }
  return { closed: { from, to, state: 'closed', closed_at: at } }
}
