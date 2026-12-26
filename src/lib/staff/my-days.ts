/**
 * TEAM-8 — one person's days, as their own app draws them: work, leave, can't work, off, or not out yet. Each has a word of its own and a shape of its
 * own (DayMark.tsx), because telling them apart by colour is what people complain of in other apps. Pure and client-safe.
 */
import { addDaysYmd } from '@/lib/date-au'
import type { OwnShift } from './portal'
import { cantWords } from './availability-rules'
import { availabilityCounts, unavailableOn, type AvailabilityRow } from './roster-shape'
import type { LeaveSpan } from './rostered'

export type DayKind = 'work' | 'leave' | 'asked' | 'cant' | 'off' | 'not_out'
export interface MyDay { date: string; kind: DayKind; /** What the day says. For work, the times are on the shifts. */ word: string; shift_ids: string[]; /** What else is true of the day, in sentences: leave beside a shift, hours they can't work. */ also: string[] }
export interface MyWeek { monday: string; out: boolean; /** Paid hours on the published roster, less any shift they were marked off. */ hours: number; days: MyDay[] }

const WORD: Record<DayKind, string> = { work: 'Work', leave: 'Leave', asked: 'Asked', cant: 'Can’t', off: 'Off', not_out: 'Not out' }
export function myWeeks(i: { from: string; weeks: number; me: string; shifts: OwnShift[]; leave: LeaveSpan[]; unavailable: AvailabilityRow[]; out: ReadonlySet<string> }): MyWeek[] {
  const leave = i.leave.filter(l => l.staff_id === i.me && (l.status === 'approved' || l.status === 'pending')), cant = i.unavailable.filter(r => r.staff_member_id === i.me && availabilityCounts(r))
  return Array.from({ length: i.weeks }, (_, w): MyWeek => {
    const monday = addDaysYmd(i.from, w * 7), end = addDaysYmd(monday, 6), mine = i.shifts.filter(s => s.start_time.slice(0, 10) >= monday && s.start_time.slice(0, 10) <= end), out = i.out.has(monday) || mine.length > 0
    return { monday, out, hours: +mine.filter(s => !s.marked_off).reduce((t, s) => t + s.hours, 0).toFixed(2), days: Array.from({ length: 7 }, (_, d): MyDay => {
      const date = addDaysYmd(monday, d), on = mine.filter(s => s.start_time.slice(0, 10) === date), away = leave.filter(l => date >= l.start_date && date <= l.end_date).sort((a, b) => Number(a.status !== 'approved') - Number(b.status !== 'approved'))
      const whole = away.find(l => !l.part), no = cant.filter(r => unavailableOn(r, date)), all = no.find(r => cantWords(r) === 'All day')
      const kind: DayKind = on.some(s => !s.marked_off) ? 'work' : whole ? (whole.status === 'approved' ? 'leave' : 'asked') : on.length ? 'work' : no.length ? 'cant' : out ? 'off' : 'not_out'
      const also = [
        ...away.map(l => `${l.status === 'approved' ? 'Leave' : 'Leave asked for, waiting for your manager'}${l.part ? `, ${l.part.from} to ${l.part.to}` : ''}.`),
        ...(all ? ['You said you can’t work this day.'] : no.map(r => `You said you can’t work ${cantWords(r).replace(/^[FU]/, c => c.toLowerCase())}.`)),
      ]
      return { date, kind, word: WORD[kind], shift_ids: on.map(s => s.shift_id), also }
    }) }
  })
}

const words = (h: number) => { const n = +h.toFixed(2); if (Number.isInteger(n)) return `${n} hour${n === 1 ? '' : 's'}`; const m = Math.round(n * 60); return `${Math.floor(m / 60)}h ${m % 60}m` }
/** "This week", "Next week", "Last week", or how far off it is. Every week used to be called "this week". */
export function weekName(monday: string, thisMonday: string): string {
  const n = Math.round((Date.parse(monday + 'T12:00:00Z') - Date.parse(thisMonday + 'T12:00:00Z')) / (7 * 86_400_000))
  return n === 0 ? 'This week' : n === 1 ? 'Next week' : n === -1 ? 'Last week' : n > 0 ? `In ${n} weeks` : `${-n} weeks ago`
}
export { words as weekHours }
