/**
 * TEAM-2 — how many hours a week someone wants: a range and a rough number of shifts. Said by the person in their app, by the owner, or by
 * both; kept in staff_members.custom_fields.wants. A wish, never a rule: nothing is refused because of it. Not said stays "not said".
 * Pure and client-safe.
 */
export interface Wants { min: number | null; max: number | null; shifts: number | null; at: string }
export interface WantsPair { person: Wants | null; owner: Wants | null }

const num = (v: unknown, top: number, step: number): number | null => { const n = Number(v); return v != null && v !== '' && Number.isFinite(n) && n > 0 && n <= top ? Math.round(n / step) * step : null }
function one(raw: unknown): Wants | null {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>, min = num(r.min, 60, 0.5), max = num(r.max, 60, 0.5), shifts = num(r.shifts, 7, 1)
  return min === null && max === null && shifts === null ? null : { min, max, shifts, at: typeof r.at === 'string' ? r.at : '' }
}
export function readWants(customFields: unknown): WantsPair {
  const w = ((customFields as { wants?: unknown } | null)?.wants ?? {}) as { person?: unknown; owner?: unknown }
  return { person: one(w.person), owner: one(w.owner) }
}
/** The one the roster works to: what the owner settled on, else what the person said. Both are shown when they differ. */
export const settled = (p: WantsPair): Wants | null => p.owner ?? p.person
export const sameWants = (a: Wants | null, b: Wants | null) => a?.min === b?.min && a?.max === b?.max && a?.shifts === b?.shifts

/** A typed answer checked. All empty = take it back. A sentence when it cannot be right. */
export function checkWants(raw: { min?: unknown; max?: unknown; shifts?: unknown }, at: string): { wants: Wants | null } | { error: string } {
  for (const [k, top, what] of [['min', 60, 'Hours'], ['max', 60, 'Hours'], ['shifts', 7, 'Shifts']] as const) { const v = raw[k]; if (v != null && v !== '' && !(Number(v) > 0 && Number(v) <= top)) return { error: `${what} a week go from 1 to ${top}.` } }
  const w = one({ ...raw, at })
  if (w && w.min !== null && w.max !== null && w.min > w.max) return { error: 'The most has to be more than the least.' }
  return { wants: w }
}
const n = (x: number) => String(+x.toFixed(1))
export function wantsWords(w: Wants | null): string {
  if (!w) return 'not said'
  const h = w.min !== null && w.max !== null ? (w.min === w.max ? `${n(w.min)} h` : `${n(w.min)} to ${n(w.max)} h`) : w.min !== null ? `${n(w.min)} h or more` : w.max !== null ? `up to ${n(w.max)} h` : ''
  const s = w.shifts !== null ? `about ${w.shifts} ${w.shifts === 1 ? 'shift' : 'shifts'}` : ''
  return [h, s].filter(Boolean).join(', ')
}
/** "14 of 21 to 29 h". */
export function hoursAgainst(hours: number, w: Wants | null): string {
  if (!w || (w.min === null && w.max === null)) return `${n(hours)} h, wanted: ${w ? wantsWords(w) : 'not said'}`
  return `${n(hours)} of ${wantsWords({ ...w, shifts: null })}`
}
export const isUnder = (hours: number, w: Wants | null) => w?.min != null && hours < w.min - 1e-9
export const isOver = (hours: number, w: Wants | null) => w?.max != null && hours > w.max + 1e-9
