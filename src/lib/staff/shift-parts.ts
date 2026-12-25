/**
 * TEAM-5 — the parts of one shift: work, a break, work again, and maybe another area for one of them.
 *
 * Kept on the shift itself as lengths in minutes, in order, so a shift that moves takes its parts with it. Everything that already reads a
 * shift (pay, the award check, the staff app) reads `break_minutes`, `break_at` and `area_id`; those are worked out here from the parts and
 * written with them, so there is never a second answer. Parts that no longer add up to the shift are dropped, not guessed.
 * Pure and client-safe; imports nothing.
 */
export interface ShiftPart { kind: 'work' | 'break'; min: number; area_id?: string | null; area_name?: string | null }
export interface PartedShift { start_time: string; end_time: string; break_minutes: number; break_at?: string | null; area_id?: string | null; area_name?: string | null; parts?: ShiftPart[] | null }

export const SMALLEST = 15
const ms = (t: string) => Date.parse(t.slice(0, 16) + ':00Z')
const naive = (t: number) => new Date(t).toISOString().slice(0, 16) + ':00'
const sum = (p: ShiftPart[]) => p.reduce((t, x) => t + x.min, 0)
const breaks = (p: ShiftPart[]) => sum(p.filter(x => x.kind === 'break'))
export const lengthOf = (s: Pick<PartedShift, 'start_time' | 'end_time'>) => (ms(s.end_time) - ms(s.start_time)) / 60_000

const sound = (p: ShiftPart[]) => p.length > 0 && p.length <= 12 && p[0].kind === 'work' && p[p.length - 1].kind === 'work' && p.every(x => x.min >= (x.kind === 'work' ? SMALLEST : 5))

/** What was stored, checked. null = not usable, so the shift is read from its own break and area instead. */
export function readParts(raw: unknown, total: number, breakMinutes: number): ShiftPart[] | null {
  if (!Array.isArray(raw)) return null
  const p: ShiftPart[] = []
  for (const r of raw as Array<Record<string, unknown> | null>) {
    const min = Number(r?.min)
    if (!r || (r.kind !== 'work' && r.kind !== 'break') || !Number.isInteger(min)) return null
    p.push(r.kind === 'break' ? { kind: 'break', min } : { kind: 'work', min, area_id: r.area_id ? String(r.area_id) : null, area_name: r.area_name ? String(r.area_name).slice(0, 80) : null })
  }
  return sound(p) && sum(p) === total && breaks(p) === breakMinutes ? p : null
}

/** The parts to draw and edit. `untimed` = minutes of break nobody has given a time to yet. */
export function partsOf(s: PartedShift): { parts: ShiftPart[]; untimed: number } {
  const total = lengthOf(s), brk = Number(s.break_minutes) || 0, stored = readParts(s.parts, total, brk), area = { area_id: s.area_id ?? null, area_name: s.area_name ?? null }
  if (stored) return { parts: stored, untimed: 0 }
  if (brk > 0 && s.break_at) {
    const day = s.start_time.slice(0, 10), same = ms(day + 'T' + s.break_at), at = (same < ms(s.start_time) ? same + 86_400_000 : same) - ms(s.start_time), before = at / 60_000, after = total - before - brk
    if (before >= SMALLEST && after >= SMALLEST) return { parts: [{ kind: 'work', min: before, ...area }, { kind: 'break', min: brk }, { kind: 'work', min: after, ...area }], untimed: 0 }
  }
  return { parts: [{ kind: 'work', min: total, ...area }], untimed: brk }
}

/** The shift with these parts, and everything else on it that follows from them. The start stays; the finish is wherever the parts end. */
export function withParts<T extends PartedShift>(s: T, parts: ShiftPart[], untimed = 0): T {
  const joined: ShiftPart[] = []
  for (const p of parts) { const last = joined[joined.length - 1]; if (last && last.kind === p.kind && (last.area_id ?? null) === (p.area_id ?? null)) last.min += p.min; else joined.push({ ...p }) }
  const start = ms(s.start_time), firstBreak = joined.findIndex(p => p.kind === 'break'), work = joined.filter(p => p.kind === 'work'), brk = breaks(joined) + untimed
  const areas = new Set(work.map(p => p.area_id ?? '')), plain = joined.filter(p => p.kind === 'break').length <= 1 && areas.size <= 1
  const end = naive(start + sum(joined) * 60_000)
  return {
    ...s, end_time: end, break_minutes: brk, break_at: firstBreak < 0 ? null : naive(start + sum(joined.slice(0, firstBreak)) * 60_000).slice(11, 16),
    area_id: work[0]?.area_id ?? null, area_name: work[0]?.area_name ?? null, parts: plain ? null : joined,
    ...('hours' in s ? { hours: +Math.max(0, (sum(joined) - brk) / 60).toFixed(2) } : {}),
  }
}

/** The same parts when the shift's own ends move: the first part takes a new start, the last a new finish. null = it no longer fits. */
export function fitParts(parts: ShiftPart[], startMoved: number, endMoved: number): ShiftPart[] | null {
  if (startMoved === endMoved) return parts
  const p = parts.map(x => ({ ...x }))
  p[0].min -= startMoved; p[p.length - 1].min += endMoved
  return sound(p) ? p : null
}

/** Slide the line between part i and part i+1. What one loses the other gains; neither goes below its smallest. */
export function moveLine(parts: ShiftPart[], i: number, by: number): ShiftPart[] {
  const p = parts.map(x => ({ ...x })), a = p[i], b = p[i + 1]
  if (!a || !b) return parts
  const least = (x: ShiftPart) => (x.kind === 'work' ? SMALLEST : 5), d = Math.max(least(a) - a.min, Math.min(b.min - least(b), by))
  a.min += d; b.min -= d
  return p
}
/** A break slides as a whole: the work before it grows, the work after it shrinks. */
export function slideBreak(parts: ShiftPart[], i: number, by: number): ShiftPart[] {
  const p = parts.map(x => ({ ...x })), a = p[i - 1], b = p[i + 1]
  if (!a || !b || p[i].kind !== 'break') return parts
  const d = Math.max(SMALLEST - a.min, Math.min(b.min - SMALLEST, by))
  a.min += d; b.min -= d
  return p
}
/** Put a break in the middle of the longest stretch of work. null = there is no room. */
export function addBreak(parts: ShiftPart[], min = 30): ShiftPart[] | null {
  const i = parts.reduce((best, p, j) => (p.kind === 'work' && (best < 0 || p.min > parts[best].min) ? j : best), -1), w = parts[i]
  if (!w || w.min < min + 2 * SMALLEST) return null
  const before = Math.round((w.min - min) / 2 / SMALLEST) * SMALLEST
  return [...parts.slice(0, i), { ...w, min: before }, { kind: 'break', min }, { ...w, min: w.min - before - min }, ...parts.slice(i + 1)]
}
/** Cut one stretch of work in half, so each half can be in its own area. */
export function splitWork(parts: ShiftPart[], i: number): ShiftPart[] | null {
  const w = parts[i]
  if (w?.kind !== 'work' || w.min < 2 * SMALLEST) return null
  const first = Math.round(w.min / 2 / SMALLEST) * SMALLEST
  return [...parts.slice(0, i), { ...w, min: first }, { ...w, min: w.min - first }, ...parts.slice(i + 1)]
}
/** Take a part out; its time goes to the work before it (or after it, for the first), so the shift keeps its length. */
export function dropPart(parts: ShiftPart[], i: number): ShiftPart[] {
  if (parts.length < 2) return parts
  const p = parts.map(x => ({ ...x })), to = i > 0 ? i - 1 : 1, gone = p[i]
  if (p[to].kind === 'break') return parts
  p[to].min += gone.min; p.splice(i, 1)
  return sound(p) ? p : parts
}
/** Each part with its clock times, in minutes from midnight of the day the shift starts. */
export function partTimes(s: PartedShift): Array<ShiftPart & { from: number; to: number }> {
  let at = (ms(s.start_time) - ms(s.start_time.slice(0, 10) + 'T00:00')) / 60_000
  return partsOf(s).parts.map(p => { const from = at; at += p.min; return { ...p, from, to: at } })
}
/** Every area a shift touches, in order, once each. */
export function areasOf(s: PartedShift): Array<{ id: string; name: string }> {
  const out = new Map<string, string>()
  for (const p of partsOf(s).parts) if (p.kind === 'work' && p.area_id) out.set(p.area_id, p.area_name ?? 'Another area')
  return [...out].map(([id, name]) => ({ id, name }))
}
