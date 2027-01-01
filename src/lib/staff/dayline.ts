/**
 * TEAM-2 — DAY LINE: the roster as one row per person along the hours of the day. The sums and words behind it: what each hour has against what
 * it needs, moving a shift, what is wrong with where it lands and what would put it right. Pure and client-safe: it draws nothing and saves
 * nothing. Whether someone can work a time is who-is-free.ts; award rules are roster-check.ts. Neither is repeated here.
 */
import { isOver, type Wants } from './hours-wanted'
import type { ShiftEntry } from './roster'
import type { AvailabilityRow } from './roster-shape'
import { unavailableOn } from './roster-shape'
import { fitParts, withParts, type ShiftPart } from './shift-parts'
import { whyNotFree, type FreeCheck } from './who-is-free'

export const STEP = 15
export type LineShift = Pick<ShiftEntry, 'id' | 'staff_member_id' | 'start_time' | 'end_time' | 'break_minutes'> & { break_at?: string | null; parts?: ShiftPart[] | null; absent?: unknown }
const ms = (naive: string) => Date.parse(naive.slice(0, 16) + ':00Z')
const naive = (t: number) => new Date(t).toISOString().slice(0, 16) + ':00'
export const addDays = (ymd: string, d: number) => new Date(Date.parse(ymd + 'T12:00:00Z') + d * 86_400_000).toISOString().slice(0, 10)
/** Minutes from midnight of `day`; past 1440 when it runs into the next day. */
export const minuteOf = (day: string, t: string) => (ms(t) - ms(day + 'T00:00')) / 60_000
export const at = (day: string, minute: number) => naive(ms(day + 'T00:00') + minute * 60_000)
export const paidHours = (s: Pick<LineShift, 'start_time' | 'end_time' | 'break_minutes'>) => +Math.max(0, (ms(s.end_time) - ms(s.start_time)) / 3600_000 - (Number(s.break_minutes) || 0) / 60).toFixed(2)

// ── Words ──
const DAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'], MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
export const dayName = (ymd: string) => DAY[new Date(ymd + 'T12:00:00Z').getUTCDay()]
export const dayShort = (ymd: string) => `${dayName(ymd).slice(0, 3)} ${Number(ymd.slice(8, 10))} ${MON[Number(ymd.slice(5, 7)) - 1]}`
/** 9 am, 1:30 pm, noon, midnight. */
export function clock(minute: number, ampm = true): string {
  const m = ((minute % 1440) + 1440) % 1440, h = Math.floor(m / 60), r = m % 60
  if (ampm && r === 0 && h === 0) return 'midnight'
  return `${h % 12 || 12}${r ? ':' + String(r).padStart(2, '0') : ''}${ampm ? (h < 12 ? ' am' : ' pm') : ''}`
}
/** "12 to 2 pm", "11 am to 2 pm": the half of the day is said once when it is the same. */
export const between = (from: number, to: number) => `${clock(from, Math.floor((from % 1440) / 720) !== Math.floor((to % 1440) / 720) || to % 1440 === 0)} to ${clock(to)}`
export const timesOf = (s: Pick<LineShift, 'start_time' | 'end_time'>) => { const d = s.start_time.slice(0, 10); return between(minuteOf(d, s.start_time), minuteOf(d, s.end_time)) }

/**
 * What an absence is called on the roster. The roster is looked at by more than one person, so it never carries the kind of leave: only that they
 * are away. The owner alone sees "Away sick", because sick leave is theirs to approve. Every other kind, workers compensation and family violence
 * leave among them, reads "On leave" to everyone.
 */
export const awayWord = (leaveType: string | null | undefined, owner: boolean): 'Away sick' | 'On leave' => (owner && /^(sick|personal)([ _]leave)?$/.test(leaveType ?? '') ? 'Away sick' : 'On leave')

// ── Hours needed against hours covered ──
export interface HourNeed { hour: number; people: number; role: string | null }
export interface DayNeed { date: string; /** null = not known (no opening hours saved, or a week Aria could not work out). */ hours: HourNeed[] | null; closed: string | null; why: string | null; /** TEAM-7 — what each area needs, for areas with rules of their own. An area that is not here has said nothing. */ areas?: Array<{ area_id: string; hour: number; people: number }> }
export interface HourCell { hour: number; on: number; need: number | null; short: number }
/** Fewest people on at any quarter of the hour: someone who leaves at half past does not cover the hour. A break does not count as leaving, as in the cover rules. */
export function onIn(date: string, hour: number, shifts: LineShift[]): number { return onAt(ms(date + 'T00:00') + hour * 3600_000, spansOf(shifts)) }
interface Span { id: string; a: number; z: number }
/** Each time is read once, not once for every quarter of every hour: a week of 150 shifts read them two hundred thousand times to draw one strip. */
const spansOf = (shifts: LineShift[]): Span[] => shifts.filter(s => !s.absent).map(s => ({ id: s.staff_member_id, a: ms(s.start_time), z: ms(s.end_time) }))
const onAt = (t0: number, spans: Span[]): number => { let least = Infinity; for (let t = t0; t < t0 + 3600_000; t += 900_000) { const on = new Set<string>(); for (const s of spans) if (s.a <= t && s.z > t) on.add(s.id); least = Math.min(least, on.size) } return least }
export function hourCells(date: string, from: number, to: number, shifts: LineShift[], need: DayNeed | undefined): HourCell[] {
  const day = ms(date + 'T00:00'), spans = spansOf(shifts).filter(s => s.a < day + to * 3600_000 && s.z > day + from * 3600_000)
  return Array.from({ length: Math.max(0, to - from) }, (_, i) => from + i).map(hour => {
    const on = onAt(day + hour * 3600_000, spans), n = need?.hours ? need.hours.find(h => h.hour === hour)?.people ?? 0 : null
    return { hour, on, need: n, short: n === null ? 0 : Math.max(0, n - on) }
  })
}
/** People one area needs in an hour. null = it has no rules of its own, so nobody has said. */
export const areaNeed = (n: DayNeed | undefined, area: string, hour: number): number | null => { const mine = n?.areas?.filter(a => a.area_id === area); return mine?.length ? mine.find(a => a.hour === hour)?.people ?? 0 : null }
export interface Stretch { from: number; to: number; short: number; words: string }
/** Hours next to each other that are short by the same number, as one thing to fix. */
export function shortStretches(cells: HourCell[]): Stretch[] {
  const out: Stretch[] = []
  for (const c of cells) {
    if (!c.short) continue
    const last = out[out.length - 1]
    if (last && last.to === c.hour * 60 && last.short === c.short) last.to += 60; else out.push({ from: c.hour * 60, to: c.hour * 60 + 60, short: c.short, words: '' })
  }
  return out.map(s => ({ ...s, words: `${s.short} short, ${between(s.from, s.to)}` }))
}
/** The hours drawn: opening hours and every shift, with an hour either side. */
export function hoursShown(days: string[], shifts: LineShift[], needs: DayNeed[]): { from: number; to: number } {
  const lo: number[] = [], hi: number[] = []
  // A shop that closes after midnight is drawn to its closing time.
  const late = Math.max(0, ...needs.filter(n => days.includes(n.date)).map(n => ((n.hours?.[n.hours.length - 1]?.hour ?? 0) + 1) * 60))
  for (const n of needs) if (n.hours?.length && days.includes(n.date)) { lo.push(n.hours[0].hour * 60); hi.push(n.hours[n.hours.length - 1].hour * 60 + 60) }
  for (const s of shifts) { const d = s.start_time.slice(0, 10); if (days.includes(d)) { lo.push(minuteOf(d, s.start_time)); hi.push(Math.min(1440, minuteOf(d, s.end_time))) } }
  if (!lo.length) return { from: 7, to: 19 }
  return { from: Math.max(0, Math.floor(Math.min(...lo) / 60) - 1), to: Math.min(Math.max(24, Math.ceil(late / 60)), Math.ceil(Math.max(...hi) / 60) + 1) }
}
/** A shift for a short stretch: at least the shortest the award pays for, kept inside opening hours, later first. */
export function shiftFor(from: number, to: number, shortestHours: number | null, open: number, close: number): { from: number; to: number } {
  const need = Math.max(to - from, Math.round((shortestHours ?? 0) * 60)), end = Math.min(Math.max(close, to), from + need)
  return { from: Math.max(Math.min(open, from), end - need), to: end }
}

// ── Moving a shift ──
export type Move = 'earlier' | 'later' | 'longer' | 'shorter' | 'day_before' | 'day_after'
/** The same shift at new times. A planned break moves with it, or loses its time when it would fall outside. */
export function retime<T extends LineShift>(s: T, start: string, end: string): T {
  // TEAM-5 — a shift in parts keeps them: the first and last part take up the change. When they cannot, it goes back to one break.
  const d = ms(start) - ms(s.start_time), fitted = s.parts ? fitParts(s.parts, d / 60_000, (ms(end) - ms(s.end_time)) / 60_000) : null
  if (fitted) return withParts({ ...s, start_time: start, end_time: end }, fitted)
  let break_at = s.break_at ?? null
  if (break_at) {
    const day = s.start_time.slice(0, 10), b = ms(day + 'T' + break_at) + (ms(day + 'T' + break_at) < ms(s.start_time) ? 86_400_000 : 0) + d
    break_at = b > ms(start) && b + (Number(s.break_minutes) || 0) * 60_000 < ms(end) ? naive(b).slice(11, 16) : null
  }
  const next = { ...s, start_time: start, end_time: end, break_at, ...(s.parts ? { parts: null } : {}) }
  return 'hours' in s ? { ...next, hours: paidHours(next) } : next
}
export function move<T extends LineShift>(s: T, how: Move, by = STEP): T {
  const a = ms(s.start_time), b = ms(s.end_time), m = by * 60_000, day = 86_400_000
  if (how === 'earlier') return retime(s, naive(a - m), naive(b - m))
  if (how === 'later') return retime(s, naive(a + m), naive(b + m))
  if (how === 'longer') return retime(s, s.start_time, naive(Math.min(a + day - m, b + m)))
  if (how === 'shorter') return b - m - a < 60 * 60_000 ? s : retime(s, s.start_time, naive(b - m))
  return retime(s, naive(a + (how === 'day_after' ? day : -day)), naive(b + (how === 'day_after' ? day : -day)))
}
export const snap = (minute: number) => Math.round(minute / STEP) * STEP

// ── What is wrong with where it lands ──
export interface LineCheck extends Omit<FreeCheck, 'shifts' | 'lapsed' | 'untrained'> { near: FreeCheck['shifts']; lapsed?: Array<[string, string]>; untrained?: string[] }
/** The one who-is-free check, over the shifts on screen and everything next to them. */
export function freeCheck(shifts: LineShift[], c: LineCheck): FreeCheck {
  return { shifts: [...shifts, ...c.near], leave: c.leave, unavailable: c.unavailable, rest_hours: c.rest_hours, max_week_hours: c.max_week_hours, ...(c.lapsed ? { lapsed: new Map(c.lapsed) } : {}), ...(c.untrained ? { untrained: new Map(c.untrained.map(id => [id, []])) } : {}) }
}
const mondayOf = (ymd: string) => addDays(ymd, -((new Date(ymd + 'T12:00:00Z').getUTCDay() + 6) % 7))
export function weekHours(staffId: string, day: string, shifts: Array<Pick<LineShift, 'staff_member_id' | 'start_time' | 'end_time'> & { break_minutes?: number }>): number {
  const m = mondayOf(day), end = addDays(m, 6)
  return +shifts.filter(s => !(s as { absent?: unknown }).absent && s.staff_member_id === staffId && s.start_time.slice(0, 10) >= m && s.start_time.slice(0, 10) <= end).reduce((t, s) => t + paidHours({ ...s, break_minutes: s.break_minutes ?? 0 }), 0).toFixed(2)
}
/** Sentences about one shift, checked as it moves. Empty = nothing in the way. The award check still runs over the whole week afterwards. */
export function landing(s: LineShift, shifts: LineShift[], c: LineCheck, who: { first: string; wants: Wants | null }): string[] {
  const all = freeCheck(shifts.filter(x => x.id !== s.id), c), out: string[] = [], why = whyNotFree(s.staff_member_id, s.start_time, s.end_time, all, [], s.break_minutes)
  if (why) out.push(`${who.first} ${/^(can't|isn't|has|would)/.test(why) ? why : 'is ' + why}.`)
  const before = weekHours(s.staff_member_id, s.start_time.slice(0, 10), all.shifts), after = +(before + paidHours(s)).toFixed(2)
  if (after > 38 && !c.max_week_hours) out.push(`${who.first} would be on ${after} hours that week. Over 38 is overtime.`)
  else if (isOver(after, who.wants)) out.push(`${who.first} would be on ${after} hours, more than the ${who.wants!.max} they want.`)
  return out
}

// ── What would put it right ──
export type Fix = { label: string; to: 'retime'; start: string; end: string } | { label: string; to: 'break'; minutes: number } | { label: string; to: 'give' }
/** One tap that answers a problem the award check found. The check runs again afterwards, so a fix that is not enough says so. */
export function fixesFor(kind: string, s: LineShift, shifts: LineShift[], c: { rest_hours?: number | null; shortest_hours: number | null }, near: FreeCheck['shifts'] = []): Fix[] {
  const give: Fix = { label: 'Give it to someone else', to: 'give' }
  if (kind === 'rest' && c.rest_hours) {
    const before = [...shifts, ...near].filter(x => x.staff_member_id === s.staff_member_id && x.id !== s.id && ms(x.end_time) <= ms(s.start_time)).map(x => ms(x.end_time)).sort((a, b) => b - a)[0]
    const start = before === undefined ? null : Math.ceil((before + c.rest_hours * 3600_000) / (STEP * 60_000)) * STEP * 60_000
    return start !== null && start > ms(s.start_time) && start < ms(s.end_time) - 3600_000 ? [{ label: `Start at ${clock(minuteOf(s.start_time.slice(0, 10), naive(start)))} instead`, to: 'retime', start: naive(start), end: s.end_time }, give] : [give]
  }
  if (kind === 'meal_break') return [{ label: `Make the break ${Math.max(30, (Number(s.break_minutes) || 0) + 15)} minutes`, to: 'break', minutes: Math.max(30, (Number(s.break_minutes) || 0) + 15) }]
  if (kind === 'min_shift' && c.shortest_hours) return [{ label: `Make it ${c.shortest_hours} hours`, to: 'retime', start: s.start_time, end: naive(ms(s.start_time) + c.shortest_hours * 3600_000 + (Number(s.break_minutes) || 0) * 60_000) }]
  return ['week_hours', 'day_hours', 'on_leave', 'certificate', 'training', 'two_places', 'under_18'].includes(kind) ? [give] : []
}

/** The parts of a day someone has said they can't work, in minutes. */
export function cantWork(rows: AvailabilityRow[], staffId: string, day: string): Array<{ from: number; to: number }> {
  const m = (t: string | null | undefined, d: number) => (t ? Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5)) : d)
  return rows.filter(r => r.staff_member_id === staffId && unavailableOn(r, day)).map(r => ({ from: m(r.unavailable_from, 0), to: r.unavailable_until?.startsWith('23:59') ? 1440 : m(r.unavailable_until, 1440) }))
}
