/**
 * TEAM-7 — WHO IS IN NOW: every active person once, from the clock and the published roster. In, on a break, in but late, due and not turned up,
 * due later, finished, or not on today. Nothing is guessed: "in" is an open clock record, "not in" is a published shift with no clock record.
 * Whose shift a clock-in belongs to is shiftForClockIn's answer, the same one timesheets and "late" use. Pure and client-safe.
 */
import { areasOf, partTimes, type ShiftPart } from './shift-parts'
import { GRACE_MIN } from './timesheet-check'

/** The states the bar checks know. Someone due later today is 'not-in' with no minutes late and `due` set. */
export type InState = 'in' | 'on-break' | 'late' | 'not-in' | 'done' | 'not-today'
export type Group = 'missing' | 'break' | 'late' | 'in' | 'next' | 'never' | 'done' | 'off'
export interface InShift { id: string; staff_member_id: string; week_start: string; start_time: string; end_time: string; break_minutes: number; break_at?: string | null; area_id: string | null; area_name: string | null; parts?: ShiftPart[] | null; role: string | null; source: string; absent?: { reason: string } | null; declined_at?: string | null }
export interface InSheet { staff_member_id: string | null; /** Venue wall clock. */ in: string; out: string | null; state: 'out' | 'working' | 'on_break' | 'missed_out'; break_since: string | null }
export interface InPerson { id: string; name: string; first: string; department: string | null }
export interface InRow {
  id: string; name: string; first: string; state: InState; group: Group; words: string
  /** Clocked in this many minutes after the start, or not in yet this many after it. null = not late, or no shift to be late for. */
  late_minutes: number | null
  area: string | null
  shift: { id: string; week_start: string; start: string; end: string; /** On the saved roster, so it can be covered or marked. */ roster: boolean; started: boolean } | null
  /** Clocked in at, and minutes since. null = not on the clock. */ on: { since: string; minutes: number } | null
  /** Every shift they have today, with their own "can't". */ today: Array<{ start: string; end: string; cant: boolean }>
}

const ms = (wall: string) => Date.parse(wall.slice(0, 16) + ':00Z'), gap = (a: string, b: string) => Math.round((ms(b) - ms(a)) / 60_000)
/** 9 am, 1:30 pm. */
export const clock12 = (wall: string) => { const h = Number(wall.slice(11, 13)), m = wall.slice(14, 16); return `${h % 12 || 12}${m === '00' ? '' : ':' + m} ${h < 12 ? 'am' : 'pm'}` }
export const forWords = (n: number) => (n < 60 ? `${n} min` : `${Math.floor(n / 60)} h${n % 60 ? ` ${n % 60} min` : ''}`)
export const lateWords = (n: number) => (n < 60 ? `${n} min late` : `${Math.floor(n / 60)} h${n % 60 ? ` ${n % 60} min` : ''} late`)
/** Where someone on this shift is meant to be at this minute: a shift can change area part-way. */
export function areaAt(s: InShift, now: string): string | null {
  const parts = partTimes(s).filter(p => p.kind === 'work' && p.area_name), from = gap(s.start_time, now)
  const at = parts.filter(p => (p.from - partTimes(s)[0].from) <= from).pop() ?? parts[0]
  return at?.area_name ?? s.area_name ?? areasOf(s)[0]?.name ?? null
}

export function whosIn(i: { now: string; people: InPerson[]; shifts: InShift[]; sheets: InSheet[]; leave: Array<{ staff_id: string; start_date: string; end_date: string; status: string; part?: unknown }>; match: (shifts: InShift[], staffId: string, wall: string) => InShift | null }): InRow[] {
  const { now } = i, today = now.slice(0, 10)
  return i.people.map((p): InRow => {
    const near = i.shifts.filter(s => s.staff_member_id === p.id).sort((a, b) => a.start_time.localeCompare(b.start_time)), sheets = i.sheets.filter(s => s.staff_member_id === p.id).sort((a, b) => a.in.localeCompare(b.in))
    // Today's shifts, and last night's while it is still running.
    const mine = near.filter(s => s.start_time.slice(0, 10) === today || (s.start_time.slice(0, 10) < today && ms(s.end_time) > ms(now)))
    const row = (state: InState, group: Group, words: string, s: InShift | null, late: number | null = null): InRow => ({
      id: p.id, name: p.name, first: p.first, state, group, words, late_minutes: late, area: (s && areaAt(s, now)) || p.department,
      shift: s && { id: s.id, week_start: s.week_start, start: s.start_time, end: s.end_time, roster: s.source === 'roster', started: ms(s.start_time) <= ms(now) },
      on: on ? { since: on.in, minutes: gap(on.in, now) } : null, today: mine.map(x => ({ start: x.start_time, end: x.end_time, cant: !!x.declined_at && !x.absent })),
    })
    const on = sheets.filter(s => s.state === 'working' || s.state === 'on_break').pop()
    if (on) {
      const s = i.match(near, p.id, on.in), late = s ? gap(s.start_time, on.in) : 0, tail = late > 0 ? `, ${lateWords(late)}` : ''
      if (on.state === 'on_break') return row('on-break', 'break', `Break since ${clock12(on.break_since ?? on.in)}${tail}`, s, late > 0 ? late : null)
      return late > GRACE_MIN ? row('late', 'late', `In ${clock12(on.in)}${tail}`, s, late) : row('in', 'in', `In ${clock12(on.in)}${tail}${s ? '' : ', no shift'}`, s, late > 0 ? late : null)
    }
    const clocked = new Set(sheets.map(c => i.match(near, p.id, c.in)?.id)), open = mine.filter(s => !s.absent && !s.declined_at && !clocked.has(s.id))
      // "Finished" is only ever a real clock-out. A shift that is over with no clock record is its own state: nothing says it was worked or missed.
    const due = open.find(s => ms(s.start_time) <= ms(now) && ms(s.end_time) > ms(now))
    if (due) { const n = gap(due.start_time, now); return row('not-in', 'missing', n > 0 ? `Not in, ${lateWords(n)}` : 'Due now', due, n > 0 ? n : null) }
    const next = open.find(s => ms(s.start_time) > ms(now)); if (next) return row('not-in', 'next', `Due ${clock12(next.start_time)}`, next)
    const last = sheets.filter(s => s.out && s.out.slice(0, 10) === today).pop(); if (last) return row('done', 'done', `Left ${clock12(last.out!)}`, i.match(near, p.id, last.in))
    const never = open[open.length - 1]; if (never) return row('not-in', 'never', `No clock-in, due ${clock12(never.start_time)}`, never)
    const gone = mine.find(s => s.absent || s.declined_at); if (gone) return row('not-today', 'off', gone.absent ? (/^on leave$/i.test(gone.absent.reason) ? 'On leave' : `Not coming: ${gone.absent.reason.toLowerCase()}`) : 'Said they can’t', gone)
    const away = i.leave.some(l => l.staff_id === p.id && l.status === 'approved' && !l.part && l.start_date <= today && l.end_date >= today)
    return row('not-today', 'off', away ? 'On leave' : 'Not on today', null)
  })
}

export const GROUPS: Array<[Group, string]> = [['missing', 'Not in yet'], ['late', 'In, late'], ['in', 'In'], ['break', 'On break'], ['next', 'Due later'], ['never', 'No clock-in'], ['done', 'Finished'], ['off', 'Not on today']]
/** People on today under their area, an area with someone missing first and the ones to act on first inside it; everyone not on today in one list at the end. */
export function byArea(rows: InRow[], order: string[]): { areas: Array<{ name: string; rows: InRow[] }>; off: InRow[] } {
  const rank = (r: InRow) => GROUPS.findIndex(g => g[0] === r.group), on = rows.filter(r => r.group !== 'off'), names = [...new Set(on.map(r => r.area ?? 'No area set'))]
  const gone = (n: string) => (on.some(r => r.group === 'missing' && (r.area ?? 'No area set') === n) ? 0 : 1), at = (n: string) => (order.indexOf(n) < 0 ? 999 : order.indexOf(n))
  return { areas: names.sort((a, b) => gone(a) - gone(b) || at(a) - at(b) || a.localeCompare(b)).map(name => ({ name, rows: on.filter(r => (r.area ?? 'No area set') === name).sort((a, b) => rank(a) - rank(b) || (a.shift?.start ?? '').localeCompare(b.shift?.start ?? '') || a.name.localeCompare(b.name)) })), off: rows.filter(r => r.group === 'off').sort((a, b) => a.name.localeCompare(b.name)) }
}
/** The words an owner might send. They open in the phone's own messages; Aria sends nothing. */
export function draftFor(r: InRow, venue: string): string {
  const s = r.shift, sign = venue ? ` ${venue}` : ''
  if (r.group === 'missing' && s) return `Hi ${r.first}, you were due at ${clock12(s.start)} today. Is everything ok, and are you on your way?${sign}`
  if (r.group === 'next' && s) return `Hi ${r.first}, just checking you are right for ${clock12(s.start)} today.${sign}`
  return `Hi ${r.first}, `
}
