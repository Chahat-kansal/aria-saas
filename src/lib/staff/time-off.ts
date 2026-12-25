/**
 * TEAM-5 — time off for part of a day, and what time off does to the roster. Pure and client-safe.
 *
 * staff_leave is the one leave table and it holds dates only. A part day is written at the front of the row's own note, in words anyone can
 * read ("Part day 12:00 to 15:00"), and read back from there, so there is no second place to look. A row without those words is whole days.
 */
import type { ShiftEntry } from './roster'
import { lengthOf, partsOf, SMALLEST, withParts, type ShiftPart } from './shift-parts'

export interface Window { from: string; to: string }
const HM = /^([01]\d|2[0-3]):[0-5]\d$/, WORDS = /^Part day (([01]\d|2[0-3]):[0-5]\d) to (([01]\d|2[0-3]):[0-5]\d)(?:\. |$)/
export const goodWindow = (w: Partial<Window> | null | undefined): w is Window => !!w && HM.test(w.from ?? '') && HM.test(w.to ?? '') && w.from! < w.to!
export const partNote = (w: Window | null, note: string | null): string | null => [w ? `Part day ${w.from} to ${w.to}` : '', (note ?? '').trim()].filter(Boolean).join('. ').slice(0, 500) || null
/** The hours of a part day, or null for whole days. Only a one-day row can be part of a day. */
export function partOf(l: { start_date: string; end_date: string; notes?: string | null }): Window | null {
  const m = l.start_date === l.end_date ? WORDS.exec(l.notes ?? '') : null
  return m && m[1] < m[3] ? { from: m[1], to: m[3] } : null
}
export const noteOnly = (notes: string | null | undefined) => (notes ?? '').replace(WORDS, '').trim() || null
/** Does this time off touch this stretch? Dates for whole days, the clock for part of one. */
export const offDuring = (l: { start_date: string; end_date: string; part?: Window | null }, start: string, end: string): boolean =>
  l.start_date <= end.slice(0, 10) && l.end_date >= start.slice(0, 10) && (!l.part || (`${l.start_date}T${l.part.from}` < end.slice(0, 16) && `${l.start_date}T${l.part.to}` > start.slice(0, 16)))

const ms = (t: string) => Date.parse(t.slice(0, 16) + ':00Z'), naive = (t: number) => new Date(t).toISOString().slice(0, 16) + ':00'
/** The stretch of a shift between two moments, with the parts that fall inside it. null = too short to be a shift. */
export function cutShift(s: ShiftEntry, from: number, to: number): ShiftEntry | null {
  let at = ms(s.start_time)
  const { parts, untimed } = partsOf(s), kept: ShiftPart[] = []
  for (const p of parts) { const a = Math.max(at, from), b = Math.min(at + p.min * 60_000, to); if (b > a) kept.push({ ...p, min: (b - a) / 60_000 }); at += p.min * 60_000 }
  const start = kept[0]?.kind === 'break' ? Math.max(from, ms(s.start_time)) + kept.shift()!.min * 60_000 : Math.max(from, ms(s.start_time))
  if (kept[kept.length - 1]?.kind === 'break') kept.pop()
  const work = kept.filter(p => p.kind === 'work').reduce((t, p) => t + p.min, 0)
  if (work < SMALLEST) return null
  // A break with no time set stays only while the shift is still most of its old length.
  return withParts({ ...s, start_time: naive(start) }, kept, untimed && work >= lengthOf(s) / 2 ? untimed : 0)
}

export interface TimeOff { staff_id: string; from: string; to: string; part: Window | null; leave_id: string; at: string; by: string }
export interface OffResult { shifts: ShiftEntry[]; /** Shifts now standing empty. */ empty: ShiftEntry[]; /** Shifts made shorter or cut in two. */ changed: ShiftEntry[] }
/**
 * Whole shift covered: it stays on the roster marked absent, so the gap can be seen and filled. Part of it: the shift is cut back to the hours
 * still worked, in two when the time off is in the middle. The word on the roster is always "On leave", never the kind.
 */
export function applyTimeOff(shifts: ShiftEntry[], off: TimeOff, published: boolean, newId: () => string): OffResult {
  const out: OffResult = { shifts: [], empty: [], changed: [] }
  for (const s of shifts) {
    if (s.staff_member_id !== off.staff_id || s.absent || !offDuring({ start_date: off.from, end_date: off.to, part: off.part }, s.start_time, s.end_time) || (!off.part && s.start_time.slice(0, 10) < off.from)) { out.shifts.push(s); continue }
    const a = off.part ? ms(`${off.from}T${off.part.from}`) : -Infinity, b = off.part ? ms(`${off.from}T${off.part.to}`) : Infinity
    const before = a > ms(s.start_time) ? cutShift(s, ms(s.start_time), a) : null, after = b < ms(s.end_time) ? cutShift(s, b, ms(s.end_time)) : null
    if (!before && !after) { const gone = { ...s, absent: { reason: 'On leave', at: off.at, by: off.by, leave_id: off.leave_id }, declined_at: off.at, decline_reason: 'On leave', confirmed_by_staff: false }; out.shifts.push(gone); out.empty.push(gone); continue }
    const told = { confirmed_by_staff: false, answered_at: null, moved_from: published ? { start: s.start_time, end: s.end_time, at: off.at } : s.moved_from ?? null }
    const kept: ShiftEntry[] = [before && { ...before, ...told }, after && { ...after, ...told, ...(before ? { id: newId(), told: null, moved_from: null, tasks: [] } : {}) }].flatMap(x => (x ? [x as ShiftEntry] : []))
    out.shifts.push(...kept); out.changed.push(...kept)
  }
  return out
}

/** The hours left standing by time off, as open shifts would ask for them: the whole shift, or only the part of it. */
export function gapsOf(shifts: ShiftEntry[], off: Pick<TimeOff, 'staff_id' | 'from' | 'to' | 'part'>): Array<{ date: string; start: string; end: string; break_minutes: number; role: string | null; outlet_id: string | null }> {
  return applyTimeOff(shifts, { ...off, leave_id: '', at: '', by: '' }, false, () => 'x').empty.map(s => ({ s, a: ms(s.start_time), b: ms(s.end_time) }))
    .concat(!off.part ? [] : shifts.filter(s => s.staff_member_id === off.staff_id && !s.absent).flatMap(s => {
      const a = Math.max(ms(s.start_time), ms(`${off.from}T${off.part!.from}`)), b = Math.min(ms(s.end_time), ms(`${off.from}T${off.part!.to}`)), cutUp = b - a >= SMALLEST * 60_000
      return cutUp && (a > ms(s.start_time) || b < ms(s.end_time)) && !applyTimeOff([s], { ...off, leave_id: '', at: '', by: '' }, false, () => 'x').empty.length ? [{ s, a, b }] : []
    })).map(({ s, a, b }) => { const whole = a === ms(s.start_time) && b === ms(s.end_time), from = naive(a), to = naive(b); return { date: from.slice(0, 10), start: from.slice(11, 16), end: to.slice(11, 16), break_minutes: whole ? Number(s.break_minutes) || 0 : 0, role: s.role ?? null, outlet_id: s.outlet_id ?? null } })
}

/** Days off the balance: the days they were rostered in that time, or every day of it when nothing is rostered. Part of a day needs their usual day. */
export function daysOff(shifts: Array<Pick<ShiftEntry, 'staff_member_id' | 'start_time' | 'end_time' | 'absent'>>, staffId: string, from: string, to: string, part: Window | null, dayHours: number | null): number | null {
  if (part) {
    if (!dayHours) return null
    const a = ms(`${from}T${part.from}`), b = ms(`${from}T${part.to}`), mine = shifts.filter(s => s.staff_member_id === staffId && ms(s.start_time) < b && ms(s.end_time) > a)
    const hours = mine.length ? mine.reduce((t, s) => t + (Math.min(b, ms(s.end_time)) - Math.max(a, ms(s.start_time))) / 3600_000, 0) : (b - a) / 3600_000
    return +Math.min(1, hours / dayHours).toFixed(2)
  }
  const on = new Set(shifts.filter(s => s.staff_member_id === staffId && s.start_time.slice(0, 10) >= from && s.start_time.slice(0, 10) <= to).map(s => s.start_time.slice(0, 10)))
  return on.size || Math.round((Date.parse(to + 'T12:00:00Z') - Date.parse(from + 'T12:00:00Z')) / 86_400_000) + 1
}
