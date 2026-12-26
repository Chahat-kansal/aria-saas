/**
 * TEAM-8 — THE ONE WAY LEAVE IS COUNTED, for a request from a phone and for time off typed by a manager. Pure and client-safe.
 *
 * THE LAW, read 26 Dec 2026.
 *  Fair Work Act 2009, compilation of 28 March 2026 (https://www.legislation.gov.au/C2009A00028/2026-03-28/2026-03-28/text/original/pdf/1):
 *   s 87 four weeks of paid annual leave a year, building up progressively with ordinary hours; s 88 taken for a period the two agree;
 *   s 89 a public holiday inside the leave is not annual leave, nor is a day covered by most other leave; s 90 paid at the base rate for
 *   the ordinary hours in the period; s 98 the same for sick and carer's leave and public holidays; s 116 the holiday itself is paid.
 *  Fair Work (https://www.fairwork.gov.au/leave/public-holidays/not-working-on-public-holidays): the holiday is not counted as annual or
 *   sick leave, and someone who does not normally work that day is not paid for it.
 *  Fair Work (https://www.fairwork.gov.au/leave/annual-leave/taking-annual-leave): leave can be part of a day if both agree.
 *
 * SO: leave uses the ordinary hours the person would have worked, and nothing on a day they would not have worked or on a public holiday.
 * What they would have worked is, week by week: the published roster, if they are on it that week; else their repeating pattern; else what
 * they usually worked in the last four published weeks; else their agreed hours spread over Monday to Friday. Which one was used is kept
 * and said. No week uses more than their ordinary week: s 90 pays, and so uses, "ordinary hours of work in the period", and s 147 leaves it to the
 * award to say which hours those are. For a part-timer that differs. Retail (MA000004 cl. 10.5, 10.6, 10.8): hours past the agreed ones are
 * overtime unless varied in writing, so the agreed hours are the limit. Hospitality and restaurants (cl. 10.13): rostered hours are ordinary up to
 * 38. The rule is the pay engine's own (award-pay.ts weekly_clause), so a week at work and a week away are cut at the same place.
 */
import { addDaysYmd } from '@/lib/date-au'
import { dayHoursOf, NES_LEAVE, weekHoursOf, type AccrualPerson } from './leave-accrual'
import { mondayOf } from './schedule-week'
import { breakWindow } from './break-plan'
import type { Window } from './time-off'

export interface WorkSpan { start_time: string; end_time: string; break_minutes?: number | null; /** When the break is planned, HH:MM. */ break_at?: string | null }
export type LeaveBasis = 'roster' | 'pattern' | 'usual' | 'agreed' | 'unknown'
export interface LeaveFacts {
  person: AccrualPerson
  /** Their shifts on published rosters, any week asked about. Shifts they are marked off still say what they would have worked. */
  roster: WorkSpan[]
  /** The shifts their repeating pattern gives a week (its Monday), or null when they have no pattern. */
  pattern: ((monday: string) => WorkSpan[]) | null
  /** Hours usually worked on each weekday (0 = Monday), from recent published weeks. null = too little to go on. */
  usual: Array<{ hours: number; from: string; to: string; break_minutes?: number; break_at?: string | null } | null> | null
  /** The award makes a part-timer's hours past the agreed ones overtime (retail). Otherwise their ordinary week runs to 38. */
  past_agreed_is_overtime?: boolean
  /** true, false, or null when the table does not reach that date. */
  holiday: (day: string) => boolean | null
}
export interface LeaveDay { day: string; hours: number; basis: LeaveBasis; /** When in the day the work would have been, break taken out where its time is known. Missing = no times to go on. */ work?: Array<[from: number, to: number]> }
export interface LeaveCount {
  /** Hours the leave uses; null = Aria has nothing to go on. */
  hours: number | null
  /** The same in this person's days, which is what a balance is kept in. When their day length is unknown: the number of days they would have worked. */
  days: number
  by_day: LeaveDay[]; holidays: string[]; /** Dates Aria cannot say are holidays or not. */ holiday_unknown: string[]
  bases: LeaveBasis[]; capped: boolean
  /** Sentences for whoever is looking: which way it was worked out, and what was left out. */
  words: string[]
}

const ms = (t: string) => Date.parse(t.slice(0, 16) + ':00Z')
const r = (n: number, p = 4) => +n.toFixed(p)
/** Paid hours of a shift, or of the part of it inside a window. Only the part of the break inside the window comes off; when nobody has said when the break is, it comes off in proportion. */
export function hoursIn(s: WorkSpan, w?: { from: number; to: number }): number {
  const a = ms(s.start_time), b = ms(s.end_time), gross = (b - a) / 3600_000
  if (!(gross > 0)) return 0
  const net = Math.max(0, gross - (Number(s.break_minutes) || 0) / 60)
  if (!w) return net
  const both = (x: number, y: number) => Math.max(0, Math.min(y, w.to) - Math.max(x, w.from)), inside = both(a, b), rest = s.break_at ? breakWindow({ start_time: s.start_time, end_time: s.end_time, break_minutes: Number(s.break_minutes) || 0, break_at: s.break_at }) : null
  return rest ? Math.max(0, inside - both(rest.from, rest.to)) / 3600_000 : net * inside / (b - a)
}
/** A shift that does not say when its break is (a repeating pattern never does) takes it from the same shift on recent rosters. */
const withBreak = (s: WorkSpan, u: { from: string; to: string; break_minutes?: number; break_at?: string | null } | null | undefined): WorkSpan => (!s.break_at && u?.break_at && u.from === s.start_time.slice(11, 16) && u.to === s.end_time.slice(11, 16) && u.break_minutes === (Number(s.break_minutes) || 0) ? { ...s, break_at: u.break_at } : s)
/** The stretches of a shift (or of the part inside a window) somebody would have been working. */
function workIn(s: WorkSpan, w?: { from: number; to: number }): Array<[number, number]> {
  const a = Math.max(ms(s.start_time), w?.from ?? -Infinity), z = Math.min(ms(s.end_time), w?.to ?? Infinity), rest = s.break_at ? breakWindow({ start_time: s.start_time, end_time: s.end_time, break_minutes: Number(s.break_minutes) || 0, break_at: s.break_at }) : null
  return (rest ? [[a, Math.min(z, rest.from)], [Math.max(a, rest.to), z]] as Array<[number, number]> : [[a, z]] as Array<[number, number]>).filter(([x, y]) => y > x)
}
const weekday = (day: string) => (new Date(day + 'T12:00:00Z').getUTCDay() + 6) % 7

/** What somebody usually works, from published weeks they were on: a weekday counts when they worked it in at least half of them. Two weeks or nothing. */
export function usualWeek(shifts: WorkSpan[]): LeaveFacts['usual'] {
  const weeks = new Set(shifts.map(s => mondayOf(s.start_time.slice(0, 10))))
  if (weeks.size < 2) return null
  return Array.from({ length: 7 }, (_, d) => {
    const on = shifts.filter(s => weekday(s.start_time.slice(0, 10)) === d), seen = new Set(on.map(s => s.start_time.slice(0, 10))).size
    if (seen * 2 < weeks.size) return null
    const last = [...on].sort((a, b) => b.start_time.localeCompare(a.start_time))[0]
    return { hours: r(on.reduce((t, s) => t + hoursIn(s), 0) / seen, 2), from: last.start_time.slice(11, 16), to: last.end_time.slice(11, 16), break_minutes: Number(last.break_minutes) || 0, break_at: last.break_at ?? null }
  })
}
/** The hours somebody can expect to work in an ordinary week, for looking ahead. null = not known. */
export function usualWeekHours(f: Pick<LeaveFacts, 'person' | 'usual'>): number | null {
  const agreed = weekHoursOf(f.person)
  return agreed ?? (f.usual ? r(Math.min(NES_LEAVE.max_ordinary_week_hours, f.usual.reduce((t, u) => t + (u?.hours ?? 0), 0)), 2) : null)
}

const au = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).replace(',', '')
const BASIS_WORDS: Record<LeaveBasis, string> = {
  roster: 'Worked out from the published roster.', pattern: 'The roster is not out yet, so this uses the repeating pattern.',
  usual: 'The roster is not out yet, so this uses the usual days and hours of the last few weeks.',
  agreed: 'There is no roster yet, so this spreads the agreed weekly hours over Monday to Friday.',
  unknown: 'Aria has no roster, pattern or agreed hours to go on, so the hours are not known. It counts Monday to Friday.',
}

export function countLeave(f: LeaveFacts, from: string, to: string, part: Window | null = null): LeaveCount {
  const by_day: LeaveDay[] = [], holidays: string[] = [], unknown: string[] = [], week38 = f.person.employment_type === 'part_time' && !f.past_agreed_is_overtime ? NES_LEAVE.max_ordinary_week_hours : weekHoursOf(f.person) ?? NES_LEAVE.max_ordinary_week_hours, dayHours = dayHoursOf(f.person)
  let capped = false
  for (let mon = mondayOf(from); mon <= to; mon = addDaysYmd(mon, 7)) {
    const sun = addDaysYmd(mon, 6), inWeek = (s: WorkSpan) => { const d = s.start_time.slice(0, 10); return d >= mon && d <= sun }
    const rostered = f.roster.filter(inWeek), planned = rostered.length ? [] : f.pattern?.(mon).filter(inWeek) ?? [], agreed = weekHoursOf(f.person)
    const basis: LeaveBasis = rostered.length ? 'roster' : planned.length ? 'pattern' : f.usual?.some(Boolean) ? 'usual' : agreed != null ? 'agreed' : 'unknown'
    const week: LeaveDay[] = []
    for (let d = mon < from ? from : mon; d <= to && d <= sun; d = addDaysYmd(d, 1)) {
      const spans: WorkSpan[] = basis === 'roster' || basis === 'pattern' ? (rostered.length ? rostered : planned).filter(s => s.start_time.slice(0, 10) === d).map(s => withBreak(s, f.usual?.[weekday(d)])) : []
      const wd = weekday(d), u = basis === 'usual' ? f.usual![wd] : null, flat = basis === 'agreed' && wd < 5 ? agreed! / 5 : basis === 'unknown' && wd < 5 ? 1 : 0
      const w = part ? { from: ms(`${d}T${part.from}`), to: ms(`${d}T${part.to}`) } : undefined, asked = w ? (w.to - w.from) / 3600_000 : Infinity
      let hours = spans.reduce((t, s) => t + hoursIn(s, w), 0), work = spans.flatMap(s => workIn(s, w))
      if (u) { const end = u.to <= u.from ? addDaysYmd(d, 1) : d, s = { start_time: `${d}T${u.from}`, end_time: `${end}T${u.to}`, break_minutes: u.break_minutes, break_at: u.break_at }, all = hoursIn(s); work = workIn(s, w); hours = w && all > 0 ? u.hours * hoursIn(s, w) / all : u.hours }
      // With no times to hold it against, part of a day is the hours asked for, never more than the day.
      if (flat) hours = basis === 'unknown' ? (w ? asked : flat) : Math.min(flat, asked)
      if (!(hours > 0)) continue
      const h = f.holiday(d)
      if (h) { holidays.push(d); continue }
      if (h === null) unknown.push(d)
      week.push({ day: d, hours, basis, ...(work.length ? { work } : {}) })
    }
    const sum = week.reduce((t, x) => t + x.hours, 0)
    if (basis !== 'unknown' && sum > week38 + 1e-9) { capped = true; for (const x of week) x.hours *= week38 / sum }
    by_day.push(...week)
  }
  for (const x of by_day) x.hours = r(x.hours)
  const bases = [...new Set(by_day.map(x => x.basis))], blind = bases.includes('unknown')
  const hours = blind ? null : r(by_day.reduce((t, x) => t + x.hours, 0), 2), words = bases.map(b => BASIS_WORDS[b])
  if (holidays.length) words.push(`${holidays.map(au).join(', ')} ${holidays.length === 1 ? 'is a public holiday, so it does' : 'are public holidays, so they do'} not use leave.`)
  if (unknown.length) words.push(`Aria does not know the public holidays that far ahead, so none were taken out of ${unknown.map(au).slice(0, 3).join(', ')}${unknown.length > 3 ? '…' : ''}. Check before saying yes.`)
  if (capped) words.push(week38 < NES_LEAVE.max_ordinary_week_hours ? `${r(week38, 2)} hours a week are agreed, so leave covers those. If more was agreed in writing, the agreed hours on the profile need changing first.` : 'Hours past an ordinary week do not use leave.')
  if (!by_day.length) words.push(holidays.length ? 'Nothing else in that time is a working day.' : 'There is no work in that time to take leave from.')
  return { hours, days: hours != null && dayHours ? r(hours / dayHours) : new Set(by_day.map(x => x.day)).size, by_day, holidays, holiday_unknown: unknown, bases, capped, words }
}

/** From this day a request is counted the way above. Leave asked for before it keeps the number it was given, spread evenly as it always was. */
export const COUNTED_FROM = '2026-12-26'
/**
 * How much of a leave row falls on `dates`, in days. New rows go on the days they were counted from; when the working no longer comes to the
 * stored number (an older row, a figure somebody typed, or a roster changed since) the stored number is spread evenly, as before.
 */
export function daysOn(l: { start_date: string; end_date: string; days_taken: number; created_at?: string | null }, dates: string[], count: LeaveCount | null): number {
  const all = Math.round((Date.parse(l.end_date + 'T00:00:00Z') - Date.parse(l.start_date + 'T00:00:00Z')) / 86_400_000) + 1, even = l.days_taken * dates.length / all
  if (!count || !(count.days > 0) || String(l.created_at ?? '').slice(0, 10) < COUNTED_FROM || Math.abs(count.days - l.days_taken) > 0.011) return even
  const sum = count.by_day.reduce((t, x) => t + x.hours, 0), on = new Set(dates)
  return sum > 0 ? l.days_taken * count.by_day.filter(x => on.has(x.day)).reduce((t, x) => t + x.hours, 0) / sum : even
}
export const daysWords = (n: number) => `${+n.toFixed(2)} ${+n.toFixed(2) === 1 ? 'day' : 'days'}`
