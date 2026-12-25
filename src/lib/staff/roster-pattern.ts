/**
 * TEAM-5 — one person's repeating weeks: one to four weeks of shifts that go round, from a date, maybe to a date. It fills weeks nobody has been
 * shown yet. A published week is never touched, and a shift someone changed by hand is theirs, not the pattern's. Pure and client-safe.
 */
import { addDays } from './dayline'
import type { ShiftEntry } from './roster'
import { whyNotFree, type FreeCheck } from './who-is-free'

/** `day` 0 = Monday … 6 = Sunday, `week` 0 to 3. A finish at or before the start runs into the next day. */
export interface PatternShift { week: number; day: number; start: string; end: string; break_minutes: number; area_id: string | null; area_name: string | null; role: string | null }
export interface Pattern { weeks: number; start: string; end: string | null; outlet_id: string | null; shifts: PatternShift[]; /** The Monday of the last week it has filled. Later nights only add weeks after it, so a shift you took off stays off. */ filled_to: string | null }

const YMD = /^\d{4}-\d{2}-\d{2}$/, HM = /^([01]\d|2[0-3]):[0-5]\d$/
const noon = (d: string) => Date.parse(d + 'T12:00:00Z')
export const mondayBefore = (d: string) => addDays(d, -((new Date(noon(d)).getUTCDay() + 6) % 7))
const long = (s: Pick<PatternShift, 'start' | 'end'>) => { const m = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5)); return (m(s.end) - m(s.start) + 1440) % 1440 || 1440 }

/** What was typed, checked. A sentence when it cannot be right. */
export function checkPattern(raw: unknown): { pattern: Pattern } | { error: string } {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>, weeks = Number(r.weeks), start = String(r.start ?? ''), end = r.end ? String(r.end) : null
  if (!Number.isInteger(weeks) || weeks < 1 || weeks > 4) return { error: 'A pattern goes over 1 to 4 weeks.' }
  if (!YMD.test(start)) return { error: 'Pick the day it starts.' }
  if (end && (!YMD.test(end) || end < start)) return { error: 'The end has to be after the start.' }
  const shifts: PatternShift[] = []
  for (const x of (Array.isArray(r.shifts) ? r.shifts : []) as Array<Record<string, unknown>>) {
    const s = { week: Number(x?.week), day: Number(x?.day), start: String(x?.start ?? ''), end: String(x?.end ?? ''), break_minutes: Math.round(Number(x?.break_minutes) || 0), area_id: x?.area_id ? String(x.area_id) : null, area_name: x?.area_name ? String(x.area_name).slice(0, 80) : null, role: x?.role ? String(x.role).slice(0, 80) : null }
    if (!(s.week >= 0 && s.week < 4 && s.day >= 0 && s.day < 7) || !HM.test(s.start) || !HM.test(s.end) || s.start === s.end) return { error: 'Every shift needs a start and a different finish.' }
    if (s.break_minutes < 0 || s.break_minutes >= long(s)) return { error: 'A break has to be shorter than its shift.' }
    if (s.week < weeks) shifts.push(s)
  }
  if (!shifts.length) return { error: 'Add at least one shift to the pattern.' }
  if (shifts.length > 28) return { error: 'That is more than one shift a day.' }
  return { pattern: { weeks, start, end, outlet_id: r.outlet_id ? String(r.outlet_id) : null, shifts, filled_to: r.filled_to && YMD.test(String(r.filled_to)) ? String(r.filled_to) : null } }
}
export function readPattern(customFields: unknown): Pattern | null { const p = checkPattern((customFields as { pattern?: unknown } | null)?.pattern); return 'pattern' in p ? p.pattern : null }

export const patternKey = (s: Pick<ShiftEntry, 'staff_member_id' | 'start_time' | 'end_time'>) => `${s.staff_member_id}|${s.start_time.slice(0, 16)}|${s.end_time.slice(0, 16)}`
/** Still exactly as the pattern put it there. */
export const untouched = (s: ShiftEntry, staffId: string) => !!s.pattern && s.staff_member_id === staffId && !s.locked && !s.absent && s.pattern === patternKey(s)

/** A draft holding only shifts that stay put (a pattern, a lock, an absence) can still be built around. */
export const onlyFixed = (shifts: ShiftEntry[]) => shifts.length > 0 && shifts.every(s => s.locked || s.absent || untouched(s, s.staff_member_id))

export function shiftsIn(p: Pattern, monday: string, who: { id: string; name: string; color: string | null; position: string | null }, newId: () => string): ShiftEntry[] {
  const n = Math.round((noon(monday) - noon(mondayBefore(p.start))) / (7 * 86_400_000))
  if (n < 0) return []
  return p.shifts.filter(s => s.week === n % p.weeks).flatMap(s => {
    const day = addDays(monday, s.day)
    if (day < p.start || (p.end && day > p.end)) return []
    const start_time = `${day}T${s.start}:00`, end_time = `${s.end <= s.start ? addDays(day, 1) : day}T${s.end}:00`, base = { staff_member_id: who.id, start_time, end_time }
    return [{ ...base, id: newId(), staff_name: who.name, staff_color: who.color || '#7FB897', outlet_id: p.outlet_id, area_id: s.area_id, area_name: s.area_name, role: s.role ?? who.position, break_minutes: s.break_minutes, break_at: null, hours: +Math.max(0, (long(s) - s.break_minutes) / 60).toFixed(2), cost_cents: 0, notes: null, ai_generated: false, confirmed_by_staff: false, status: 'scheduled' as const, pattern: patternKey(base) }]
  })
}

export interface Filled { shifts: ShiftEntry[]; added: ShiftEntry[]; taken_off: number; skipped: Array<{ day: string; why: string }> }
/** The week with this person's pattern in it. Earlier pattern shifts nobody touched make way; everything else on the week stays. */
export function fillWeek(week: ShiftEntry[], wanted: ShiftEntry[], staffId: string, from: string, check: FreeCheck): Filled {
  const same = (a: ShiftEntry, b: ShiftEntry) => patternKey(a) === patternKey(b) && a.break_minutes === b.break_minutes && (a.area_id ?? null) === (b.area_id ?? null)
  const old = week.filter(s => untouched(s, staffId) && s.start_time.slice(0, 10) >= from), stay = old.filter(s => wanted.some(w => same(w, s))), gone = new Set(old.filter(s => !stay.includes(s)).map(s => s.id))
  const rest = week.filter(s => !gone.has(s.id)), out: Filled = { shifts: rest, added: [], taken_off: gone.size, skipped: [] }
  const others: FreeCheck = { ...check, shifts: check.shifts.filter(s => !gone.has(s.id)) }
  for (const w of wanted) {
    const day = w.start_time.slice(0, 10)
    if (day < from || stay.some(s => same(w, s))) continue
    const why = rest.some(s => s.staff_member_id === staffId && s.start_time.slice(0, 10) === day && !stay.includes(s)) ? 'already has a shift that day' : whyNotFree(staffId, w.start_time, w.end_time, { ...others, shifts: [...others.shifts, ...out.added] }, [], w.break_minutes)
    if (why) out.skipped.push({ day, why }); else out.added.push(w)
  }
  if (out.added.length) out.shifts = [...rest, ...out.added]
  return !out.added.length && !gone.size ? { ...out, shifts: week } : out
}
