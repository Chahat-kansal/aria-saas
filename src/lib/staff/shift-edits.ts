/**
 * TEAM-5 — what the owner can do to one shift on the roster, as plain changes to the list on screen. Pure and client-safe: nothing here saves
 * or sends. Copies and shifts given to someone else start clean: nobody has confirmed them, nobody is marked absent and they are not locked.
 */
import { addDays, freeCheck, type LineCheck } from './dayline'
import type { ShiftEntry } from './roster'
import { whyNotFree } from './who-is-free'

const CLEAN = { confirmed_by_staff: false, answered_at: null, declined_at: null, decline_reason: null, moved_from: null, told: null, absent: null, locked: false, ai_generated: false, status: 'scheduled' as const }
export interface Who { id: string; name: string; color?: string | null }

/** An absent or locked shift is not dragged, given away or edited by mistake. */
export const heldFast = (s: Pick<ShiftEntry, 'locked' | 'absent'>): string | null => (s.locked ? 'This shift is locked. Unlock it to change it.' : s.absent ? 'They are marked absent. Find cover, or undo that first.' : null)

export const giveTo = (s: ShiftEntry, to: Who): ShiftEntry => ({ ...s, ...CLEAN, staff_member_id: to.id, staff_name: to.name, staff_color: to.color || '#7FB897', cost_cents: 0 })
export function copyShift(s: ShiftEntry, day: string, to: Who | null, id: string): ShiftEntry {
  const by = Math.round((Date.parse(day + 'T12:00:00Z') - Date.parse(s.start_time.slice(0, 10) + 'T12:00:00Z')) / 86_400_000)
  const move = (t: string) => addDays(t.slice(0, 10), by) + t.slice(10)
  const next: ShiftEntry = { ...s, ...CLEAN, id, start_time: move(s.start_time), end_time: move(s.end_time), pattern: null, ...(s.tasks ? { tasks: s.tasks.filter(t => !t.list).map(t => ({ id: `${id}-${t.id}`.slice(0, 80), title: t.title, done_at: null })) } : {}) }
  return to && to.id !== s.staff_member_id ? giveTo(next, to) : next
}
/** Two people exchange shifts. The times stay; the people change places. */
export function exchange(shifts: ShiftEntry[], a: string, b: string): ShiftEntry[] {
  const x = shifts.find(s => s.id === a), y = shifts.find(s => s.id === b)
  if (!x || !y || x.staff_member_id === y.staff_member_id) return shifts
  const who = (s: ShiftEntry): Who => ({ id: s.staff_member_id, name: s.staff_name, color: s.staff_color })
  return shifts.map(s => (s === x ? giveTo(x, who(y)) : s === y ? giveTo(y, who(x)) : s))
}
/** Why each half of an exchange would not work, checked with both shifts already out of the way. */
export function exchangeProblems(shifts: ShiftEntry[], a: string, b: string, c: LineCheck, first: (id: string) => string): string[] {
  const x = shifts.find(s => s.id === a), y = shifts.find(s => s.id === b)
  if (!x || !y) return ['One of those shifts is no longer here.']
  const check = freeCheck(shifts.filter(s => s !== x && s !== y), c), out: string[] = []
  for (const [who, s] of [[x.staff_member_id, y], [y.staff_member_id, x]] as const) { const why = whyNotFree(who, s.start_time, s.end_time, check, [], s.break_minutes); if (why) out.push(`${first(who)} ${/^(can't|isn't|has|would)/.test(why) ? why : 'is ' + why}.`) }
  return out
}
/** The next `n` days after a shift, each with the reason it cannot be copied there. null = it can. */
export function repeatPlan(s: ShiftEntry, n: number, shifts: ShiftEntry[], c: LineCheck): Array<{ day: string; why: string | null }> {
  const day = s.start_time.slice(0, 10), days = Array.from({ length: Math.max(0, Math.min(28, Math.floor(n))) }, (_, i) => addDays(day, i + 1)), check = freeCheck(shifts, c)
  return days.map(d => { const x = copyShift(s, d, null, 'x'); return { day: d, why: whyNotFree(s.staff_member_id, x.start_time, x.end_time, check, [], x.break_minutes) } })
}
