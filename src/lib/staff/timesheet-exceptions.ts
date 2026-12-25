/**
 * TEAM-7 (bar 21) — exceptions: ONE ROW PER PERSON for a week, each row a list of plain-word flags with the amount.
 * Pure and client-safe. Every flag comes from a fact the timesheet check already worked out (timesheet-check.ts) or from a
 * published shift nobody clocked in for (timesheet-check-load.ts); nothing is judged twice.
 *
 * `kind` uses the names in scripts/team-bars/CONTRACT.md. Anything the check raises that has no name there (how it was
 * clocked, a question asked, a short shift…) is kept as a `note` on the same row, in the check's own words.
 */
import type { Checked, IssueKind } from './timesheet-check'
import { DRIFT_MIN, span } from './timesheet-check'

export type FlagKind = 'missed-clock-out' | 'late-in' | 'early-out' | 'long-break' | 'extra-time' | 'never-clocked-in' | 'no-roster' | 'short-break' | 'missed-break' | 'overlap' | 'no-rate'
/** A published shift that finished with no clock-in against it. */
export interface Absent { staff_member_id: string; name: string; date: string; planned: string; shift_id?: string; area?: string | null }

export interface Flag {
  kind: FlagKind; date: string
  /** The amount in minutes: how late, how early, how long past the finish, how long the break was. null = this kind has no amount. */
  minutes: number | null
  /** A long break only: how many minutes over the rostered break. */
  over_minutes?: number
  text: string
  /** The timesheet it is about; null for "never clocked in" (there is none). */
  sheet_id: string | null
  /** A missed clock-out only: the rostered finish to offer, HH:MM. null = no published shift, so nothing to suggest. */
  suggested_finish?: string | null
}
export interface Note { kind: IssueKind; date: string; text: string; sheet_id: string }
export interface PersonRow { key: string; staff_member_id: string | null; name: string; area: string | null; flags: Flag[]; notes: Note[]; sheets: Checked[]; absent: Absent[] }

/** TEAM-7 — one line of the laptop table: one person, one day's problem (a timesheet with what is wrong on it, or a shift nobody clocked in for). */
export interface ProblemLine { key: string; date: string; rostered: string | null; clocked: string | null; pay_cents: number | null; flags: Flag[]; notes: Note[]; sheet: Checked | null; absent: Absent | null }
export type SortKey = 'name' | 'area' | 'day' | 'rostered' | 'clocked' | 'wrong' | 'dollars'

/** A person's problems as table lines, oldest first. */
export function linesOf(r: PersonRow): ProblemLine[] {
  const a: ProblemLine[] = r.absent.map(x => ({ key: 'absent:' + x.staff_member_id + x.date, date: x.date, rostered: x.planned, clocked: null, pay_cents: null, flags: r.flags.filter(f => f.kind === 'never-clocked-in' && f.date === x.date), notes: [], sheet: null, absent: x }))
  const s: ProblemLine[] = r.sheets.map(k => ({ key: k.id, date: k.date, rostered: k.planned, clocked: `${k.from}–${k.to ?? '?'}`, pay_cents: k.pay_cents, flags: r.flags.filter(f => f.sheet_id === k.id), notes: r.notes.filter(n => n.sheet_id === k.id), sheet: k, absent: null }))
  return [...a, ...s].sort((x, y) => x.date.localeCompare(y.date) || (x.clocked ?? '').localeCompare(y.clocked ?? ''))
}

const sortValue = (r: PersonRow, l: ProblemLine, key: SortKey): string | number => key === 'name' ? r.name.toLowerCase() : key === 'area' ? (r.area ?? '\uffff').toLowerCase() : key === 'day' ? l.date : key === 'rostered' ? l.rostered ?? '\uffff' : key === 'clocked' ? l.clocked ?? '\uffff' : key === 'wrong' ? (l.flags[0]?.kind ?? l.notes[0]?.kind ?? '\uffff') : l.pay_cents ?? -1
/**
 * Sort by any heading. A person stays one row: their lines are put in order, and people are ordered by their first line
 * (their last, when the order is reversed). Ties keep the order by name.
 */
export function sortRows(rows: PersonRow[], key: SortKey, dir: 'up' | 'down'): Array<{ row: PersonRow; lines: ProblemLine[] }> {
  const sign = dir === 'up' ? 1 : -1, cmp = (a: string | number, b: string | number) => (a < b ? -1 : a > b ? 1 : 0) * sign
  return rows.map(row => ({ row, lines: linesOf(row).sort((a, b) => cmp(sortValue(row, a, key), sortValue(row, b, key))) }))
    .sort((a, b) => (a.lines[0] && b.lines[0] ? cmp(sortValue(a.row, a.lines[0], key), sortValue(b.row, b.lines[0], key)) : 0) || a.row.name.localeCompare(b.row.name))
}

const KIND: Partial<Record<IssueKind, FlagKind>> = { no_clock_out: 'missed-clock-out', late: 'late-in', left_early: 'early-out', longer: 'extra-time', long_break: 'long-break', short_break: 'short-break', missed_break: 'missed-break', not_rostered: 'no-roster', overlap: 'overlap', no_rate: 'no-rate' }
export const dayWords = (ymd: string) => new Date(ymd + 'T12:00:00Z').toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })

function flagFor(s: Checked, kind: FlagKind, text: string): Flag {
  const late = s.late_min ?? null, over = s.over_min ?? null
  const minutes = kind === 'late-in' ? late
    : kind === 'early-out' ? (over == null ? null : -over)
    // "longer" is said for staying past the finish, or for starting well before the start.
    : kind === 'extra-time' ? (over != null && over > DRIFT_MIN ? over : late != null && late < 0 ? -late : null)
    : kind === 'long-break' || kind === 'short-break' ? s.break_min ?? null
    : null
  return {
    kind, date: s.date, minutes: minutes == null ? null : Math.round(minutes), text, sheet_id: s.id,
    ...(kind === 'long-break' && s.break_min != null && s.planned_break_min != null ? { over_minutes: s.break_min - s.planned_break_min } : {}),
    ...(kind === 'missed-clock-out' ? { suggested_finish: s.planned ? s.planned.slice(-5) : null } : {}),
  }
}

/** `look` = the timesheets waiting with something wrong; `absent` = rostered and never clocked in. One row per person, by name. */
export function exceptionRows(look: Checked[], absent: Absent[]): PersonRow[] {
  const rows = new Map<string, PersonRow>()
  const rowOf = (id: string | null, name: string, area?: string | null) => {
    const key = id ?? 'name:' + name
    let r = rows.get(key)
    if (!r) { r = { key, staff_member_id: id, name, area: area ?? null, flags: [], notes: [], sheets: [], absent: [] }; rows.set(key, r) }
    if (!r.area && area) r.area = area
    return r
  }
  for (const s of look) {
    const r = rowOf(s.staff_member_id, s.name, s.area)
    r.sheets.push(s)
    for (const i of s.issues) {
      const kind = KIND[i.kind]
      if (kind) r.flags.push(flagFor(s, kind, i.text)); else r.notes.push({ kind: i.kind, date: s.date, text: i.text, sheet_id: s.id })
    }
  }
  for (const a of absent) {
    const r = rowOf(a.staff_member_id, a.name, a.area)
    r.absent.push(a)
    r.flags.push({ kind: 'never-clocked-in', date: a.date, minutes: null, sheet_id: null, text: `Rostered ${a.planned} and never clocked in.` })
  }
  for (const r of rows.values()) { r.flags.sort((a, b) => a.date.localeCompare(b.date)); r.sheets.sort((a, b) => a.date.localeCompare(b.date) || a.from.localeCompare(b.from)) }
  return [...rows.values()].sort((a, b) => a.name.localeCompare(b.name))
}

/** Search by name at the top: every word typed must be somewhere in the name. */
export function matchesName(name: string, q: string): boolean {
  const n = name.toLowerCase()
  return q.toLowerCase().split(/\s+/).filter(Boolean).every(w => n.includes(w))
}

/** The amount as a person reads it, or '' when the flag has none. */
export const amountWords = (f: Flag): string => (f.minutes == null ? '' : span(f.minutes))
