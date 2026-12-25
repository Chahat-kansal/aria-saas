/** TEAM-7 — a shift put somewhere else on the week: dragged, pasted, or copied onto several days. Pure: the page keeps the list and the undo. */
import { at, minuteOf, retime, type LineShift } from './dayline'
import type { ShiftEntry } from './roster'
import { copyShift, giveTo, type Who } from './shift-edits'
import { partTimes } from './shift-parts'

type Area = { id: string; name: string }
/** `area`: null = leave it as it is; '' = no area; an id = that area (dropped in its band), which also makes it one job again. */
const inArea = (x: ShiftEntry, area: string | null, areas: Area[]): ShiftEntry => (area === null ? x : { ...x, area_id: area || null, area_name: areas.find(a => a.id === area)?.name ?? null, parts: null })
/** Same times, another day or person. Moved within one person's row it stays the shift they were told about; given to someone else, or copied, it starts clean. */
export function moved(s: ShiftEntry, to: Who, day: string, o: { copy: boolean; area: string | null; areas: Area[]; newId: () => string }): ShiftEntry {
  if (o.copy) return inArea(copyShift(s, day, to, o.newId()), o.area, o.areas)
  const own = s.start_time.slice(0, 10), x = retime(s, at(day, minuteOf(own, s.start_time)), at(day, minuteOf(own, s.end_time)))
  return inArea(to.id === s.staff_member_id ? { ...x, confirmed_by_staff: false } : giveTo(x, to), o.area, o.areas)
}
/** Copies on each of these days, or, when it was cut, the shift itself on the first of them. The copied shift's own place is skipped. */
export function stamped(clip: { s: ShiftEntry; cut: boolean }, to: Who, days: string[], o: { area: string | null; areas: Area[]; newId: () => string }): ShiftEntry[] {
  if (clip.cut) return days.slice(0, 1).map(d => moved(clip.s, to, d, { ...o, copy: false }))
  return days.filter(d => !(to.id === clip.s.staff_member_id && d === clip.s.start_time.slice(0, 10))).map(d => moved(clip.s, to, d, { ...o, copy: true }))
}

/** The stretches of each shift that are in one area, as shifts of their own, so the same counting works for an area as for the shop. */
export function inOneArea(shifts: ShiftEntry[], area: string): LineShift[] {
  return shifts.flatMap(s => { if (!s.parts?.length) return s.area_id === area ? [s] : []; const day = s.start_time.slice(0, 10); return partTimes(s).filter((p, i, all) => (p.kind === 'work' ? p.area_id === area : all[i - 1]?.area_id === area && all[i + 1]?.area_id === area)).map(p => ({ ...s, start_time: at(day, p.from), end_time: at(day, p.to) })) })
}

/** The week read back after a save says the same thing as the week on screen. Cost, colour and the order things come in are not edits, so they never count. */
export function sameWeek(a: ShiftEntry[], b: ShiftEntry[]): boolean {
  const say = (l: ShiftEntry[]) => l.map(s => JSON.stringify([s.id, s.staff_member_id, s.start_time.slice(0, 16), s.end_time.slice(0, 16), Number(s.break_minutes) || 0, s.break_at ?? null, s.area_id || null, s.role || null, s.notes || null, (s.tasks ?? []).map(t => t.title), s.parts?.length ? s.parts : null, !!s.locked, !!s.absent])).sort().join()
  return a.length === b.length && say(a) === say(b)
}

/** Someone else's shift arrived, or went, with this save. The steps kept for Undo have to know, or undoing would take their change out. */
export const othersChanged = (sent: ShiftEntry[], saved: ShiftEntry[]): boolean => { const ids = (l: ShiftEntry[]) => l.map(s => s.id).sort().join(); return ids(sent) !== ids(saved) }

/** A save came back, and the week was edited while it was on its way. What was edited since stays as edited; everything else is as it was saved. */
export function carryOver(sent: ShiftEntry[], now: ShiftEntry[], saved: ShiftEntry[]): ShiftEntry[] {
  const was = new Map(sent.map(s => [s.id, s])), got = new Map(saved.map(s => [s.id, s])), here = new Set(now.map(s => s.id))
  return [...now.flatMap(s => (was.get(s.id) === s ? (got.has(s.id) ? [got.get(s.id)!] : []) : [s])), ...saved.filter(s => !was.has(s.id) && !here.has(s.id))]
}
