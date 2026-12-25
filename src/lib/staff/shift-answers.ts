/**
 * TEAM-1 — a staff member's answer to a shift, and what happens to it when the owner edits the week.
 *
 * Before this, the roster page saved the browser's copy of the week over the stored one, so a confirmation made after the
 * page was opened was wiped, and "copy last week" carried last week's confirmations into shifts nobody had seen.
 *
 * THE RULE: an answer belongs to one person at one time. Same shift, same person, same times: the stored answer stays.
 * Times moved: ask again, and remember the old times. New person or new shift: no answer.
 *
 * Pure and client-safe.
 */
import type { ShiftEntry, ShiftTask } from './roster'
import { jobsOn, type JobList } from './job-lists'
import type { RemovedShift } from './roster-shape'

type When = { wasPublished: boolean; at: string }
export const toldKey = (s: Pick<ShiftEntry, 'start_time' | 'end_time'>) => `${s.start_time}|${s.end_time}`
const NO_ANSWER = { confirmed_by_staff: false, answered_at: null, declined_at: null, decline_reason: null } as const
/** TEAM-5 — who is absent is the server's to say, like an answer: a browser's copy of it is never believed. */
const absentOf = (stored: ShiftEntry | null, raw: ShiftEntry): Partial<ShiftEntry> => (stored?.absent ? { absent: stored.absent } : raw.absent !== undefined ? { absent: null } : {})
const mins = (iso: string) => iso.slice(0, 16)

function mergeTasks(stored: ShiftTask[] | undefined, incoming: ShiftTask[] | undefined, keepDone: boolean): ShiftTask[] | undefined {
  const list = incoming ?? stored
  if (!list) return undefined
  const done = new Map((stored ?? []).map(t => [t.id, t.done_at]))
  // A tick on a job list is saved while the owner's roster page is open, so their copy of the shift may not have it: it stays with the person.
  const sent = new Set(list.map(t => t.id)), ticked = keepDone ? (stored ?? []).filter(t => t.list && !sent.has(t.id)) : []
  return [...list.filter(t => keepDone || !t.list), ...ticked].map(t => ({ id: String(t.id), title: String(t.title).slice(0, 120), done_at: keepDone ? done.get(t.id) ?? null : null, ...(t.list ? { list: String(t.list) } : {}) }))
}

export function carryAnswers(stored: ShiftEntry[], incoming: ShiftEntry[], when: When): ShiftEntry[] {
  const before = new Map(stored.map(s => [s.id, s]))
  return incoming.map(raw => {
    const prev = before.get(raw.id)
    const samePerson = !!prev && prev.staff_member_id === raw.staff_member_id
    const sameTimes = !!prev && mins(prev.start_time) === mins(raw.start_time) && mins(prev.end_time) === mins(raw.end_time)
    const tasks = mergeTasks(prev?.tasks, raw.tasks, samePerson)
    const next: ShiftEntry = { ...raw, ...absentOf(null, raw), ...NO_ANSWER, moved_from: null, told: samePerson ? prev!.told ?? null : null, ...(tasks ? { tasks } : {}) }
    if (!prev || !samePerson) return next
    if (sameTimes) return { ...next, ...absentOf(prev, raw), confirmed_by_staff: prev.confirmed_by_staff, answered_at: prev.answered_at ?? null, declined_at: prev.declined_at ?? null, decline_reason: prev.decline_reason ?? null, moved_from: prev.moved_from ?? null }
    return { ...next, moved_from: when.wasPublished ? { start: prev.start_time, end: prev.end_time, at: when.at } : prev.moved_from ?? null }
  })
}

/** Published shifts that are gone, or went to someone else, plus the ones already remembered for this week. */
export function tombstones(stored: ShiftEntry[], next: ShiftEntry[], when: When, already: RemovedShift[] = []): RemovedShift[] {
  if (!when.wasPublished) return already
  const now = new Map(next.map(s => [s.id, s.staff_member_id]))
  const gone = stored.filter(s => now.get(s.id) !== s.staff_member_id).map(s => ({ removed_at: when.at, removed_shift: { id: s.id, staff: s.staff_member_id, name: s.staff_name, from: s.start_time, to: s.end_time } }))
  return [...already, ...gone].slice(-60)
}

export type Answer = { kind: 'confirm' } | { kind: 'decline'; reason: string } | { kind: 'task'; task_id: string; done: boolean }

export function applyAnswer(shifts: ShiftEntry[], shiftId: string, staffId: string, answer: Answer, at: string, lists: JobList[] = []): ShiftEntry[] | { error: string } {
  const mine = shifts.find(s => s.id === shiftId && s.staff_member_id === staffId)
  if (!mine) return { error: 'That shift is no longer yours. Refresh to see your roster.' }
  if (mine.absent && answer.kind !== 'task') return { error: 'Your manager has marked you off this shift. Talk to them if that is wrong.' }
  // The first tick on a job list puts that list on the shift.
  const tasks = answer.kind === 'task' ? jobsOn(mine, shifts.filter(s => s.start_time.slice(0, 10) === mine.start_time.slice(0, 10)), lists) : []
  if (answer.kind === 'task' && !tasks.some(t => t.id === answer.task_id)) return { error: 'That job is no longer on your shift.' }
  return shifts.map(s => {
    if (s !== mine) return s
    if (answer.kind === 'confirm') return { ...s, confirmed_by_staff: true, answered_at: at, declined_at: null, decline_reason: null, moved_from: null }
    if (answer.kind === 'decline') return { ...s, confirmed_by_staff: false, answered_at: at, declined_at: at, decline_reason: answer.reason.trim().slice(0, 200) || null, moved_from: null }
    return { ...s, tasks: tasks.map(t => (t.id === answer.task_id ? { ...t, done_at: answer.done ? at : null } : t)) }
  })
}

/** Who has something new to hear: a shift they have not been told at these times. */
export function peopleToTell(shifts: ShiftEntry[]): Set<string> {
  return new Set(shifts.filter(s => s.told !== toldKey(s)).map(s => s.staff_member_id))
}
