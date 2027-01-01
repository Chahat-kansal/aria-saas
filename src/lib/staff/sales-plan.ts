/**
 * TEAM-7 (bars 1 and 2) — the sales plan: for each day, what the till says to expect, what the manager says instead, the hours that takes,
 * a wage target, and what was really sold once the day is over. Pure and client-safe; sales-plan-load.ts does the reading.
 *
 * A figure that cannot be worked out is null and the screen says "unknown". Never 0, never a stand-in.
 */
import { addDaysYmd } from '@/lib/date-au'
import type { PricedDay } from './roster-price'
import type { ScheduledDay } from './scheduler'

export interface PlanDay {
  date: string
  holiday: string | null
  past: boolean
  /** Dollars. The usual takings of this weekday (scheduler's own sales pattern: the last 4 weeks, public holidays left out); null = too little history. */
  till: number | null
  typed: number | null
  /** Dollars: typed when there is one, else the till's. */
  forecast: number | null
  source: 'till' | 'typed' | null
  /** Dollars really sold on the same weekday a week before and 52 weeks before; null = nothing sold that day on record. */
  week_before: number | null
  year_before: number | null
  /** Dollars. Only once the day is over. */
  actual: number | null
  hours_needed: number | null
  /** Why there is no figure for hours needed. */
  needed_note: string | null
  hours_rostered: number
  cost_cents: number | null
  target_cents: number | null
  /** share = the owner's wage target, as a share of the forecast. needed = no target set: the hours needed at the team's average pay. */
  target_from: 'share' | 'needed' | null
}
export interface SalesPlan {
  week: string
  outlet_id: string | null
  sites: Array<{ id: string; name: string }>
  days: PlanDay[]
  /** The owner's wage target, % of sales; null = none set. */
  target_pct: number | null
  /** The team's average ordinary pay an hour, cents: what a target with no share set is worked out on. */
  avg_hour_cents: number | null
  /** Dollars of sales one hour of work is reckoned on in "hours needed", and whose figure that is. null = the week is over. */
  per_hour: { dollars: number; from: 'own' | 'target' | 'standard' } | null
  /** false = this person may not see pay, so every dollar figure is left out. */
  money: boolean
  may_change: boolean
  owner: boolean
}

/** The dates the forecast for a week may look at: the 28 days before it, or before today when the week is still ahead. So last week's forecast never uses last week's sales. */
export function historyFor(week: string, today: string): { from: string; to: string } {
  const before = week < today ? week : today
  return { from: addDaysYmd(before, -28), to: addDaysYmd(before, -1) }
}
const mins = (hm: string) => +hm.slice(0, 2) * 60 + +hm.slice(3, 5)
/** People needed in each opening hour, added up into hours of work. A part hour at opening or closing counts as the part it is. */
export function hoursNeeded(d: Pick<ScheduledDay, 'status' | 'open' | 'close' | 'needs'>): number | null {
  if (d.status !== 'open' || !d.needs?.length) return null
  const a = d.open ? mins(d.open) : 0, z0 = d.close ? mins(d.close) : 1440, z = z0 <= a ? z0 + 1440 : z0
  return +d.needs.reduce((t, n) => t + n.people * (n.why === 'work' ? 1 : Math.max(0, Math.min(z, n.hour * 60 + 60) - Math.max(a, n.hour * 60)) / 60), 0).toFixed(2)
}
export function wageTarget(forecast: number | null, pct: number | null, needed: number | null, avgHourCents: number | null): { cents: number | null; from: PlanDay['target_from'] } {
  if (pct !== null) return forecast === null ? { cents: null, from: null } : { cents: Math.round(forecast * pct), from: 'share' }
  return needed === null || avgHourCents === null ? { cents: null, from: null } : { cents: Math.round(needed * avgHourCents), from: 'needed' }
}
/** "sold $812 more than planned (9%)". null until both are known. */
export function againstPlan(actual: number | null, forecast: number | null): { diff: number; pct: number | null } | null {
  if (actual === null || forecast === null) return null
  return { diff: +(actual - forecast).toFixed(2), pct: forecast > 0 ? Math.round((actual - forecast) / forecast * 100) : null }
}
/** Without pay rights: no dollar of any kind, sales included (founder, 25 Dec 2026). Hours stay. */
export const withoutMoney = (d: PlanDay): PlanDay => ({ ...d, till: null, typed: null, forecast: null, week_before: null, year_before: null, actual: null, cost_cents: null, target_cents: null })

type LiveShift = { start_time: string; hours: number; absent?: unknown }
/**
 * The roster drawer: hours and wages for a day as the roster is on screen now. An unsaved shift is priced by the server's award engine a moment
 * after it is put down; until then the two stay together at the last roster that was priced and `settling` says so. `gaveUp` = that answer is
 * not coming: the hours are the real ones and the wages are not known, never an old figure standing still beside new hours.
 */
export function liveDay(shifts: LiveShift[], priced: PricedDay[] | null, date: string, gaveUp = false): { hours: number; cost_cents: number | null; /** What is known of the wages, and how many shifts have no pay rate to add to it. */ known_cents: number; no_rate: number; settling: boolean } {
  const mine = shifts.filter(s => !s.absent && s.start_time.slice(0, 10) === date), hours = +mine.reduce((t, s) => t + (Number(s.hours) || 0), 0).toFixed(2)
  if (!priced) return { hours, cost_cents: null, known_cents: 0, no_rate: 0, settling: false }
  const p = priced.find(x => x.date === date), same = p ? Math.abs(p.hours - hours) <= 0.05 && p.shift_count === mine.length : !mine.length
  if (!same && gaveUp) return { hours, cost_cents: null, known_cents: 0, no_rate: 0, settling: false }
  return { hours: same ? hours : p?.hours ?? 0, cost_cents: p ? p.cost_cents : 0, known_cents: p?.known_cost_cents ?? 0, no_rate: p?.unknown_rate_shifts ?? 0, settling: !same }
}
/** The wages as words. A shift with no pay rate is counted out loud beside what is known. */
export function wagesNow(d: ReturnType<typeof liveDay>, priced: boolean, gaveUp: boolean): string {
  if (!priced) return 'being worked out'
  if (d.no_rate) return `${dollars(d.known_cents / 100)} and ${d.no_rate} ${d.no_rate === 1 ? 'shift has' : 'shifts have'} no pay rate`
  if (d.cost_cents === null) return gaveUp ? 'could not be priced' : 'unknown'
  return dollars(d.cost_cents / 100) + (d.settling ? ', updating' : '')
}
export const dollars = (n: number) => '$' + Math.round(n).toLocaleString('en-AU')
/** What "hours needed" is reckoned on, so the app's own figure is never taken for the shop's. */
export function perHourWords(p: NonNullable<SalesPlan['per_hour']>, targetPct: number | null): string {
  const d = '$' + (Number.isInteger(p.dollars) ? String(p.dollars) : p.dollars.toFixed(2))
  return p.from === 'own' ? `Hours needed: using ${d} of sales per hour of work, as you set it.` : p.from === 'target' ? `Hours needed: using ${d} of sales per hour of work, worked out from your ${targetPct}% wage target and your team’s average pay.`
    : `Hours needed: using ${d} of sales per hour of work, the app’s standard, until you set your own.`
}

/**
 * The plan for the whole week: what it is expected to take and the wages that would meet the target. One figure for every screen that shows a week
 * (the sales plan, the roster's strip, the roster check). `on` = the days with somebody rostered. A day the shop is shut and nobody is on adds
 * nothing; any other day without a figure makes the week's unknown, never a smaller number.
 */
export function planWeek(plan: Pick<SalesPlan, 'days' | 'target_pct'>, on: Set<string>): { forecast: number | null; target_cents: number | null; target_pct: number | null } {
  const days = plan.days.filter(d => on.has(d.date) || (d.hours_needed !== null && d.hours_needed > 0)), add = (f: (d: PlanDay) => number | null) => (days.length && days.every(d => f(d) !== null) ? days.reduce((t, d) => t + f(d)!, 0) : null), forecast = add(d => d.forecast)
  return { forecast: forecast === null ? null : +forecast.toFixed(2), target_cents: add(d => d.target_cents), target_pct: plan.target_pct }
}
