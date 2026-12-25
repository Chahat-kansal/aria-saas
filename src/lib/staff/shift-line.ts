/**
 * TEAM-6 — the geometry of the shift line: a shift as minutes along a day, and what dragging each piece of it does. The parts, their smallest
 * sizes and what is written back are shift-parts.ts, so there is one answer to what a shift is. Every drag gives an exact minute to land on and is
 * snapped here; parts can touch and never overlap. Minutes run from midnight of the day it starts and pass 1440 when it finishes the next morning.
 * Pure and client-safe.
 */
import { at, cantWork, minuteOf, paidHours, STEP, type LineCheck, type LineShift } from './dayline'
import type { ShiftEntry } from './roster'
import { addBreak, moveLine, partsOf, slideBreak, SMALLEST, withParts, type ShiftPart } from './shift-parts'

export interface Line { day: string; start: number; parts: ShiftPart[] }
export const LAST_START = 1440 - STEP, LONGEST = 1440 - STEP
const sum = (p: ShiftPart[]) => p.reduce((t, x) => t + x.min, 0)
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n))
export const snapTo = (minute: number, step = STEP) => Math.round(minute / step) * step
export const endOf = (l: Line) => l.start + sum(l.parts)
/** Where each part begins, and the finish: one more than there are parts. */
export const edgesOf = (l: Line): number[] => l.parts.reduce((out, p) => [...out, out[out.length - 1] + p.min], [l.start])

/** A break nobody has timed is drawn in the middle of the longest stretch, which is where it goes when the shift is next changed. */
export function lineOf(s: ShiftEntry): Line {
  const day = s.start_time.slice(0, 10), { parts, untimed } = partsOf(s)
  return { day, start: minuteOf(day, s.start_time), parts: (untimed ? addBreak(parts, untimed) : null) ?? parts }
}
/** Did the shift have a break the line had no room to draw? Its minutes must not be lost. */
export const spareBreak = (s: ShiftEntry): number => { const { parts, untimed } = partsOf(s); return untimed && !addBreak(parts, untimed) ? untimed : 0 }
export const toShift = (l: Line, s: ShiftEntry, untimed = 0): ShiftEntry => { const next = withParts({ ...s, start_time: at(l.day, l.start), parts: null }, l.parts, untimed); return { ...next, hours: paidHours(next) } }

/** Drag a line of the bar to `to`. 0 = the start, the last = the finish, any other = between two parts, where one gives what the other takes. */
export function dragEdge(l: Line, i: number, to: number): Line {
  const e = edgesOf(l), n = l.parts.length, p = l.parts.map(x => ({ ...x }))
  if (i <= 0) { const start = clamp(snapTo(to), Math.max(0, e[n] - LONGEST), Math.min(LAST_START, e[1] - SMALLEST)); p[0].min += l.start - start; return { ...l, start, parts: p } }
  if (i >= n) { const end = clamp(snapTo(to), e[n - 1] + SMALLEST, l.start + LONGEST); p[n - 1].min += end - e[n]; return { ...l, parts: p } }
  // The line itself lands on the quarter hour, even when a break of 20 minutes had put it off one.
  // A break is dragged down to 15 minutes and no further; a shorter one already there is left at its size.
  const least = (x: ShiftPart) => Math.min(x.min, SMALLEST), edge = clamp(snapTo(to), e[i - 1] + least(p[i - 1]), e[i + 1] - least(p[i]))
  return { ...l, parts: moveLine(l.parts, i - 1, edge - e[i]) }
}
/** The whole shift, by its start. It keeps its length and may run past midnight, but it starts on its own day. */
export const dragAll = (l: Line, start: number): Line => ({ ...l, start: clamp(snapTo(start), 0, LAST_START) })
/** A break as a whole, by its start. The work either side gives and takes. */
export const dragBreak = (l: Line, i: number, to: number): Line => ({ ...l, parts: slideBreak(l.parts, i, snapTo(to) - edgesOf(l)[i]) })

export const partAt = (l: Line, minute: number): number => { const e = edgesOf(l); return l.parts.findIndex((_, i) => minute >= e[i] && minute < e[i + 1]) }
/** Cut the work under `minute` in two there. null = no room for both. */
export function splitAt(l: Line, minute: number): Line | null {
  const i = partAt(l, minute), p = l.parts[i], e = edgesOf(l)
  if (!p || p.kind !== 'work' || p.min < 2 * SMALLEST) return null
  const first = clamp(snapTo(minute), e[i] + SMALLEST, e[i + 1] - SMALLEST) - e[i]
  return { ...l, parts: [...l.parts.slice(0, i), { ...p, min: first }, { ...p, min: p.min - first }, ...l.parts.slice(i + 1)] }
}
/** A break of `min` in the work under `minute`, centred there as near as it fits. */
export function breakAt(l: Line, minute: number, min = 30): Line | null {
  const i = partAt(l, minute), p = l.parts[i], e = edgesOf(l)
  if (!p || p.kind !== 'work' || p.min < min + 2 * SMALLEST) return null
  const first = clamp(snapTo(minute - min / 2), e[i] + SMALLEST, e[i + 1] - SMALLEST - min) - e[i]
  return { ...l, parts: [...l.parts.slice(0, i), { ...p, min: first }, { kind: 'break', min }, { ...p, min: p.min - first - min }, ...l.parts.slice(i + 1)] }
}
/** An hour more of work before the start or after the finish, as its own part, so it can have its own area. */
export function addPart(l: Line, side: 'before' | 'after', min = 60): Line | null {
  const long = sum(l.parts), n = Math.min(min, LONGEST - long, side === 'before' ? l.start : LONGEST)
  if (n < SMALLEST) return null
  const part: ShiftPart = { kind: 'work', min: n, area_id: null, area_name: null }
  return side === 'before' ? { ...l, start: l.start - n, parts: [part, ...l.parts] } : { ...l, parts: [...l.parts, part] }
}
/** A finish typed as a clock time: before the start means the next morning. */
export const typedEnd = (l: Line, hm: string): Line => { const m = Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5)); return exactEnd(l, m <= l.start ? m + 1440 : m) }
/** Typed times are kept to the minute. They are the only ones that are. */
function exactEnd(l: Line, end: number): Line { const e = edgesOf(l), n = l.parts.length, p = l.parts.map(x => ({ ...x })); p[n - 1].min += Math.max(e[n - 1] + SMALLEST, Math.min(l.start + LONGEST, end)) - e[n]; return { ...l, parts: p } }
export function typedStart(l: Line, hm: string): Line { const m = Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5)), e = edgesOf(l), p = l.parts.map(x => ({ ...x })), start = Math.max(0, e[l.parts.length] - LONGEST, Math.min(e[1] - SMALLEST, m)); p[0].min += l.start - start; return { ...l, start, parts: p } }

// ── The hours along the top ──
export interface Hours { from: number; to: number }
/** The shop's hours, wide enough for the shift with half an hour to take hold of at each end. */
export const hoursFor = (l: Line, shop: Hours): Hours => ({ from: Math.max(0, Math.min(shop.from, Math.floor((l.start - 30) / 60))), to: Math.min(36, Math.max(shop.to, Math.ceil((endOf(l) + 30) / 60))) })
/** Dragged against an end of the line: one more hour there. */
export const stretch = (h: Hours, side: -1 | 1): Hours => (side < 0 ? { ...h, from: Math.max(0, h.from - 1) } : { ...h, to: Math.min(36, h.to + 1) })

// ── Putting a new one down ──
/** Free time around a minute of someone's day: between what they cannot do, their leave and their other shifts. null = they are not free then. */
export function freeAround(staffId: string, day: string, minute: number, shifts: LineShift[], c: LineCheck): { from: number; to: number } | null {
  const busy = [
    ...cantWork(c.unavailable, staffId, day),
    ...[...shifts, ...c.near].filter(s => s.staff_member_id === staffId && !(s as LineShift).absent).map(s => ({ from: minuteOf(day, s.start_time), to: minuteOf(day, s.end_time) })),
    ...c.leave.filter(l => l.staff_id === staffId && l.start_date <= day && l.end_date >= day).map(l => (l.part ? { from: minuteOf(day, `${day}T${l.part.from}`), to: minuteOf(day, `${day}T${l.part.to}`) } : { from: 0, to: 1440 })),
  ]
  if (busy.some(b => minute >= b.from && minute < b.to)) return null
  return { from: Math.max(0, ...busy.filter(b => b.to <= minute).map(b => b.to)), to: Math.min(2880, ...busy.filter(b => b.from > minute).map(b => b.from)) }
}

export interface Usual { start: string; end: string; break_minutes: number; times: number }
/** The shifts this shop really uses, the most used first: from the weeks and templates on hand, never made up. */
export function usualShifts(from: Array<Pick<ShiftEntry, 'start_time' | 'end_time' | 'break_minutes'>>, most = 4): Usual[] {
  const n = new Map<string, Usual>()
  for (const s of from) { const start = s.start_time.slice(11, 16), end = s.end_time.slice(11, 16), k = start + end + (Number(s.break_minutes) || 0), u = n.get(k); if (!start || !end || start === end) continue; if (u) u.times++; else n.set(k, { start, end, break_minutes: Number(s.break_minutes) || 0, times: 1 }) }
  // The same times with a different break are one chip: the break used most.
  const best = new Map<string, Usual>(); for (const u of [...n.values()].sort((a, b) => b.times - a.times)) { const k = u.start + u.end, b = best.get(k); if (b) b.times += u.times; else best.set(k, { ...u }) }
  // Once is not usual. With nothing used twice, what there is.
  const twice = [...best.values()].filter(u => u.times > 1)
  return (twice.length ? twice : [...best.values()]).sort((a, b) => b.times - a.times || a.start.localeCompare(b.start) || a.end.localeCompare(b.end)).slice(0, most)
}
const long = (u: { start: string; end: string }) => { const m = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5)); return (m(u.end) - m(u.start) + 1440) % 1440 }
/** How long a shift usually is here: the middle one, to the quarter hour. null = there are none to go by. */
export function usualLength(from: Array<Pick<ShiftEntry, 'start_time' | 'end_time'>>): number | null {
  const all = from.map(s => long({ start: s.start_time.slice(11, 16), end: s.end_time.slice(11, 16) })).filter(m => m > 0).sort((a, b) => a - b)
  return all.length ? snapTo(all[Math.floor(all.length / 2)]) : null
}
/** The break this shop gives a shift about this long, or what the award asks for when there is none to go by. */
export function usualBreak(min: number, from: Array<Pick<ShiftEntry, 'start_time' | 'end_time' | 'break_minutes'>>, award: (hours: number) => number): number {
  const like = from.filter(s => Math.abs(long({ start: s.start_time.slice(11, 16), end: s.end_time.slice(11, 16) }) - min) <= 45).map(s => Number(s.break_minutes) || 0), n = new Map<number, number>()
  for (const b of like) n.set(b, (n.get(b) ?? 0) + 1)
  const found = [...n].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0]?.[0] ?? award(min / 60)
  return found && min < found + 2 * SMALLEST ? 0 : found
}

/** A new shift from one minute to another, with its break in the middle. */
export function newLine(day: string, from: number, to: number, brk: number): Line {
  const start = clamp(Math.min(from, to), 0, LAST_START), min = clamp(Math.abs(to - from), SMALLEST, LONGEST), one: ShiftPart[] = [{ kind: 'work', min, area_id: null, area_name: null }]
  return { day, start, parts: (brk ? addBreak(one, brk) : null) ?? one }
}
/** A click: the usual length from that hour, kept inside the time they are free. Moved earlier when it would run into something, shorter only when it must be. */
export function clickSpan(minute: number, length: number, free: { from: number; to: number }, step = 30): { from: number; to: number } | null {
  const up = Math.ceil(free.from / STEP) * STEP, down = Math.floor(free.to / STEP) * STEP, room = down - up
  if (room < 60) return null
  const min = Math.min(length, room), from = clamp(Math.floor(minute / step) * step, up, down - min)
  return { from: Math.min(from, LAST_START), to: Math.min(from, LAST_START) + min }
}
