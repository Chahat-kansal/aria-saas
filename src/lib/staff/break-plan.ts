/**
 * TEAM-3 — planned break times: when each person's break falls inside their shift, so breaks do not land on top of each other and
 * the floor is never emptier than it has to be. A plan, not a record: what was taken comes from the clock. Pure and client-safe.
 *
 * `break_at` is the start, 'HH:MM' on the venue's clock. A time earlier than the shift's start is after midnight.
 */
import type { HourRule } from './cover-rules-words'

export interface BreakShift { id: string; staff_member_id: string; start_time: string; end_time: string; break_minutes: number; break_at?: string | null }
const MIN = 60_000, ms = (naive: string) => Date.parse(naive.slice(0, 16) + ':00Z')
export const isBreakTime = (v: unknown): v is string => typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v)
/** The shortest of the awards' longest stretches without a meal break. null = none was read, so no limit is applied. */
export const mealLimitHours = (limits: Array<number | null>): number | null => { const known = limits.filter((h): h is number => h != null); return known.length ? Math.min(...known) : null }
export interface Window { from: number; to: number }
/** The planned break as clock instants, or null when there is none or it does not fit inside the shift. */
export function breakWindow(s: Pick<BreakShift, 'start_time' | 'end_time' | 'break_minutes' | 'break_at'>): Window | null {
  if (!isBreakTime(s.break_at) || !(Number(s.break_minutes) > 0)) return null
  let from = ms(`${s.start_time.slice(0, 10)}T${s.break_at}`)
  if (from < ms(s.start_time)) from += 86_400_000
  const to = from + Number(s.break_minutes) * MIN
  return to <= ms(s.end_time) ? { from, to } : null
}
const hhmm = (t: number) => new Date(t).toISOString().slice(11, 16)
const atWork = (s: BreakShift, t: number) => ms(s.start_time) <= t && ms(s.end_time) > t

/**
 * A time for every shift that has a break and no time yet; times already chosen stay. Each break goes as near the middle of the
 * shift as it can, not in the first or last hour, and starts before the award's longest stretch without a meal break is up.
 */
export function planBreaks<T extends BreakShift>(shifts: T[], rules: Array<Pick<HourRule, 'day_of_week' | 'hour_of_day' | 'min_staff'>>, maxHours: number | null): T[] {
  const chosen = new Map<string, string>(), set = shifts.map(s => ({ s, w: breakWindow(s) }))
  const need = (t: number) => { const d = new Date(t); return Math.max(1, ...rules.filter(r => r.day_of_week === d.getUTCDay() && r.hour_of_day === d.getUTCHours()).map(r => Number(r.min_staff) || 0)) }
  const todo = shifts.filter(s => Number(s.break_minutes) > 0 && !isBreakTime(s.break_at)).sort((a, b) => a.start_time.localeCompare(b.start_time) || a.id.localeCompare(b.id))
  for (const s of todo) {
    const start = ms(s.start_time), end = ms(s.end_time), len = Number(s.break_minutes) * MIN, middle = (start + end - len) / 2
    const last = Math.min(end - len, maxHours ? start + maxHours * 60 * MIN : Infinity), soft = Math.min(60 * MIN, Math.max(0, (end - start - len) / 2))
    let best: { at: number; key: number[] } | null = null
    for (let at = Math.ceil(start / (15 * MIN)) * 15 * MIN; at <= last; at += 15 * MIN) {
      let short = 0, clash = 0
      for (let t = at; t < at + len; t += 15 * MIN) {
        const on = set.filter(x => x.s.id !== s.id && atWork(x.s, t)), away = on.filter(x => x.w && x.w.from <= t && x.w.to > t).length
        short += Math.max(0, need(t) - (on.length - away)); clash += away
      }
      const key = [short, clash, at < start + soft || at + len > end - soft ? 1 : 0, Math.abs(at - middle)]
      if (!best || key.some((v, i) => v !== best!.key[i]) && key.find((v, i) => v !== best!.key[i])! < best.key[key.findIndex((v, i) => v !== best!.key[i])]) best = { at, key }
    }
    if (!best) continue
    chosen.set(s.id, hhmm(best.at)); set.find(x => x.s.id === s.id)!.w = { from: best.at, to: best.at + len }
  }
  return shifts.map(s => (chosen.has(s.id) ? { ...s, break_at: chosen.get(s.id)! } : s))
}

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const dayWord = (naive: string) => { const d = new Date(naive.slice(0, 10) + 'T12:00:00Z'); return `${DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}` }
export const clockWord = (hm: string) => { const h = Number(hm.slice(0, 2)), m = hm.slice(3, 5); return `${h % 12 || 12}${m === '00' ? '' : ':' + m} ${h < 12 ? 'am' : 'pm'}` }

/** What is wrong with the planned times. A shift with a break and no time is not wrong: the time is simply not planned. */
export function breakProblems(shifts: BreakShift[], rules: HourRule[], maxHours: number | null, name: (id: string) => string): Array<{ shift_id: string; staff_member_id: string; date: string; text: string }> {
  const out: Array<{ shift_id: string; staff_member_id: string; date: string; text: string }> = [], windows = new Map(shifts.map(s => [s.id, breakWindow(s)])), spans = shifts.map(s => ({ id: s.id, a: ms(s.start_time), z: ms(s.end_time) }))
  for (const s of shifts) {
    if (!isBreakTime(s.break_at) || !(Number(s.break_minutes) > 0)) continue
    const add = (text: string) => out.push({ shift_id: s.id, staff_member_id: s.staff_member_id, date: s.start_time.slice(0, 10), text }), w = windows.get(s.id), who = name(s.staff_member_id), when = `${clockWord(s.break_at)} on ${dayWord(s.start_time)}`
    if (!w) { add(`${who}’s break at ${when} is not inside the shift.`); continue }
    if (maxHours && w.from > ms(s.start_time) + maxHours * 3600_000) add(`${who}’s break at ${when} comes more than ${maxHours} hours after they start. A meal break is due before then.`)
    let gap: { left: number; need: number } | null = null
    for (let t = w.from; t < w.to; t += 5 * MIN) {
      const on = spans.filter(x => x.a <= t && x.z > t), left = on.filter(x => { const b = windows.get(x.id); return !b || !(b.from <= t && b.to > t) }).length, d = new Date(t)
      const asked = Math.max(0, ...rules.filter(r => r.day_of_week === d.getUTCDay() && r.hour_of_day === d.getUTCHours()).map(r => Number(r.min_staff) || 0)), need = asked || (on.length > 1 ? 1 : 0)
      // Already short with everyone on the floor is said by the cover check. This is only what the break itself takes away.
      if (left < need && on.length >= need && (!gap || left < gap.left)) gap = { left, need }
    }
    if (gap) add(`${who}’s break at ${when} leaves ${gap.left ? `${gap.left} on` : 'nobody on the floor'}${gap.need > 1 ? `, and you asked for ${gap.need}` : ''}.`)
  }
  return out
}
