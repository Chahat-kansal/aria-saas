/**
 * TEAM-3 — the staff report builder: pick what to look at, the columns, a filter and a grouping. The ready-made reports are
 * the same thing with the choices already made, so there is one engine and one set of figures. Pure and client-safe.
 *
 * A figure that is not on record is null, all the way through. A total adds what is known and says how many rows were not.
 */
import { addDaysYmd } from '@/lib/date-au'
import { mondayOf } from './schedule-week'

export type FieldType = 'text' | 'date' | 'number' | 'hours' | 'money' | 'percent'
/** `sum` and `avg` say what happens to the column when rows are grouped. A `derived` column is worked out after adding up. */
export interface Field { id: string; label: string; type: FieldType; agg?: 'sum' | 'avg'; /** What an empty cell means, when it does not mean a missing record. */ none?: string; derived?: [top: string, bottom: string] | ['minus', string, string] }
export type DatasetId = 'roster' | 'week' | 'day' | 'agreed' | 'rules' | 'short' | 'away' | 'edits' | 'shifts' | 'attendance' | 'weeks' | 'hours' | 'leave' | 'papers' | 'people' | 'jobs' | 'contacts'
export interface Dataset { id: DatasetId; label: string; what: string; dated: boolean; fields: Field[] }
const who: Field[] = [{ id: 'person', label: 'Person', type: 'text' }, { id: 'position', label: 'Job', type: 'text' }, { id: 'kind', label: 'Employment', type: 'text' }]
const when: Field[] = [{ id: 'date', label: 'Date', type: 'date' }, { id: 'weekday', label: 'Day', type: 'text' }]

const text = (id: string, label: string, none?: string): Field => ({ id, label, type: 'text', ...(none ? { none } : {}) })
export const DATASETS: Dataset[] = [
  // TEAM-7 (bar 30) — the roster as it is saved, the rules it breaks, who is away, and what was changed on a timecard.
  { id: 'week', label: 'The week’s roster', what: 'One row for each person and week, a column for each day.', dated: true, fields: [{ id: 'week', label: 'Week of', type: 'date' }, ...who, ...['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(d => text(d.toLowerCase(), d, 'off')), { id: 'hours', label: 'Hours', type: 'hours', agg: 'sum' }] },
  { id: 'day', label: 'The day’s team', what: 'One row for each person on the team, for each day, working or not.', dated: true, fields: [...when, ...who, text('shift', 'Shift', 'not on'), text('break', 'Break', 'none'), text('area', 'Area', 'not said'), text('state', 'Note'), text('phone', 'Phone'), { id: 'hours', label: 'Hours', type: 'hours', agg: 'sum' }] },
  { id: 'roster', label: 'Rostered shifts', what: 'One row for each shift on the roster, drafts too.', dated: true, fields: [...when, ...who, text('start', 'Start'), text('finish', 'Finish'), { id: 'break_min', label: 'Break, min', type: 'number', agg: 'sum' }, { id: 'hours', label: 'Hours', type: 'hours', agg: 'sum' }, text('area', 'Area', 'not said'), text('state', 'Staff can see it'), { id: 'count', label: 'Shifts', type: 'number', agg: 'sum' }] },
  { id: 'agreed', label: 'Agreed against rostered hours', what: 'One row for each person and week.', dated: true, fields: [{ id: 'week', label: 'Week of', type: 'date' }, ...who, { id: 'agreed', label: 'Agreed hours', type: 'hours', agg: 'sum' }, { id: 'rostered', label: 'Rostered hours', type: 'hours', agg: 'sum' }, { id: 'difference', label: 'Difference', type: 'hours', derived: ['minus', 'rostered', 'agreed'] }, { id: 'shifts', label: 'Shifts', type: 'number', agg: 'sum' }] },
  { id: 'rules', label: 'Roster rules broken', what: 'One row for each thing the roster check finds, in its own words.', dated: true, fields: [...when, text('person', 'Person', 'the whole team'), text('rule', 'Rule'), text('level', 'How sure'), text('words', 'What is wrong'), { id: 'count', label: 'Found', type: 'number', agg: 'sum' }] },
  { id: 'short', label: 'Shifts under the award’s shortest', what: 'One row for each rostered shift shorter than the award lets that person be called in for.', dated: true, fields: [...when, ...who, text('start', 'Start'), text('finish', 'Finish'), { id: 'hours', label: 'Hours', type: 'hours', agg: 'sum' }, text('words', 'What the award says'), { id: 'count', label: 'Shifts', type: 'number', agg: 'sum' }] },
  { id: 'away', label: 'Who is away, day by day', what: 'One row for each day someone is on leave or has asked for it.', dated: true, fields: [...when, text('off', 'On leave', 'nobody'), text('asked', 'Asked, not answered', 'nobody'), { id: 'people', label: 'People', type: 'number' }] },
  { id: 'edits', label: 'Changes to timecards', what: 'One row for each change made after the clock, in the words kept with it.', dated: true, fields: [...when, ...who, text('words', 'What was changed, by whom and why'), { id: 'count', label: 'Changes', type: 'number', agg: 'sum' }] },
  { id: 'shifts', label: 'Shifts worked', what: 'One row for each time someone clocked on.', dated: true, fields: [...when, ...who, { id: 'outlet', label: 'Site', type: 'text' }, { id: 'outlet_how', label: 'How the site is known', type: 'text' }, { id: 'start', label: 'Start', type: 'text' }, { id: 'finish', label: 'Finish', type: 'text' }, { id: 'planned', label: 'Rostered', type: 'text' }, { id: 'hours', label: 'Hours', type: 'hours', agg: 'sum' }, { id: 'wages', label: 'Wages', type: 'money', agg: 'sum' }, { id: 'late_min', label: 'Minutes late', type: 'number', agg: 'avg' }, { id: 'approved', label: 'Approved', type: 'text' }, { id: 'look', label: 'To look at', type: 'text' }, { id: 'count', label: 'Shifts', type: 'number', agg: 'sum' }] },
  { id: 'attendance', label: 'Rostered shifts and what happened', what: 'One row for each published shift that has finished.', dated: true, fields: [...when, ...who, { id: 'planned', label: 'Rostered', type: 'text' }, { id: 'outcome', label: 'What happened', type: 'text' }, { id: 'late_min', label: 'Minutes late', type: 'number', agg: 'avg' }, { id: 'rostered', label: 'Rostered shifts', type: 'number', agg: 'sum' }, { id: 'worked', label: 'Worked', type: 'number', agg: 'sum' }, { id: 'late', label: 'Late by more than 5 min', type: 'number', agg: 'sum' }, { id: 'no_clock', label: 'No clock-in', type: 'number', agg: 'sum' }, { id: 'worked_pct', label: 'Worked, %', type: 'percent', derived: ['worked', 'rostered'] }] },
  { id: 'weeks', label: 'Weeks: roster against worked', what: 'One row for each person and week.', dated: true, fields: [{ id: 'week', label: 'Week of', type: 'date' }, ...who, { id: 'rostered_hours', label: 'Rostered hours', type: 'hours', agg: 'sum' }, { id: 'worked_hours', label: 'Worked hours', type: 'hours', agg: 'sum' }, { id: 'difference', label: 'Difference', type: 'hours', derived: ['minus', 'worked_hours', 'rostered_hours'] }, { id: 'over_38', label: 'Hours past 38', type: 'hours', agg: 'sum' }, { id: 'days', label: 'Days worked', type: 'number', agg: 'sum' }, { id: 'wages', label: 'Wages', type: 'money', agg: 'sum' }] },
  { id: 'hours', label: 'Wages against sales by hour', what: 'One row for each hour with sales or someone on.', dated: true, fields: [...when, { id: 'hour', label: 'Hour', type: 'text' }, { id: 'sales', label: 'Sales', type: 'money', agg: 'sum' }, { id: 'wages', label: 'Wages', type: 'money', agg: 'sum' }, { id: 'staff_hours', label: 'Staff hours', type: 'hours', agg: 'sum' }, { id: 'wage_pct', label: 'Wages, % of sales', type: 'percent', derived: ['wages', 'sales'] }] },
  { id: 'leave', label: 'Leave owed', what: 'One row for each person and kind of leave, as it stands today.', dated: false, fields: [...who, { id: 'leave', label: 'Leave', type: 'text' }, { id: 'days', label: 'Days left', type: 'number', agg: 'sum' }, { id: 'hours', label: 'Hours left', type: 'hours', agg: 'sum' }, { id: 'value', label: 'Cost to pay out', type: 'money', agg: 'sum' }] },
  { id: 'papers', label: 'Certificates', what: 'One row for each current certificate.', dated: false, fields: [...who, { id: 'what', label: 'Certificate', type: 'text' }, { id: 'expiry', label: 'Runs out', type: 'date' }, { id: 'state', label: 'State', type: 'text' }, { id: 'days_left', label: 'Days left', type: 'number' }, { id: 'checked', label: 'Checked by you', type: 'text' }, { id: 'count', label: 'Certificates', type: 'number', agg: 'sum' }] },
  { id: 'people', label: 'People: who joined and who left', what: 'One row for each person who worked here in the period.', dated: true, fields: [...who, { id: 'start', label: 'Started', type: 'date' }, { id: 'end', label: 'Left', type: 'date', none: 'still here' }, { id: 'months', label: 'Months here', type: 'number', agg: 'avg' }, { id: 'how', label: 'How it ended', type: 'text' }, { id: 'joined', label: 'Joined', type: 'number', agg: 'sum' }, { id: 'left', label: 'Left in period', type: 'number', agg: 'sum' }, { id: 'count', label: 'People', type: 'number', agg: 'sum' }] },
  { id: 'jobs', label: 'Jobs on shifts', what: 'One row for each job on a published shift that has started.', dated: true, fields: [...when, ...who, { id: 'job', label: 'The task', type: 'text' }, { id: 'state', label: 'Ticked off', type: 'text' }, { id: 'at', label: 'Ticked at', type: 'text', none: 'not ticked' }, { id: 'jobs', label: 'Tasks', type: 'number', agg: 'sum' }, { id: 'done', label: 'Done', type: 'number', agg: 'sum' }, { id: 'done_pct', label: 'Done, %', type: 'percent', derived: ['done', 'jobs'] }] },
  { id: 'contacts', label: 'Emergency contacts', what: 'One row for each person working here now. Keep any copy you download somewhere private.', dated: false, fields: [...who, { id: 'mobile', label: 'Their mobile', type: 'text' }, { id: 'contact', label: 'Emergency contact', type: 'text' }, { id: 'relation', label: 'Who they are', type: 'text' }, { id: 'phone', label: 'Their phone', type: 'text' }] },
]
export const datasetOf = (id: string): Dataset | undefined => DATASETS.find(d => d.id === id)

export type PeriodKind = 'today' | 'tomorrow' | 'full_week' | 'next_week' | 'next_8_weeks' | 'this_week' | 'last_week' | 'last_4_weeks' | 'last_month' | 'last_90_days' | 'custom'
export const PERIODS: Record<PeriodKind, string> = { today: 'Today', tomorrow: 'Tomorrow', full_week: 'This week, Monday to Sunday', next_week: 'Next week', next_8_weeks: 'The next 8 weeks', this_week: 'This week so far', last_week: 'Last week', last_4_weeks: 'Last 4 full weeks', last_month: 'Last month', last_90_days: 'Last 90 days', custom: 'Dates I pick' }
export const MAX_DAYS = 92
export const OPS = { is: 'is', not: 'is not', has: 'contains', more: 'is more than', less: 'is less than', known: 'is on record', unknown: 'is not on record' } as const
export type Op = keyof typeof OPS
export interface Filter { field: string; op: Op; value: string }
export interface ReportDef { dataset: DatasetId; fields: string[]; filters: Filter[]; group_by: string | null; sort: { field: string; desc: boolean } | null; period: { kind: PeriodKind; from?: string | null; to?: string | null } }
export interface SavedReport { id: string; name: string; def: ReportDef }

const YMD = /^\d{4}-\d{2}-\d{2}$/
/** The dates a report covers, or a sentence to refuse. */
export function periodDates(p: ReportDef['period'], today: string): { from: string; to: string } | string {
  const monday = mondayOf(today)
  if (p.kind === 'today') return { from: today, to: today }
  if (p.kind === 'tomorrow') return { from: addDaysYmd(today, 1), to: addDaysYmd(today, 1) }
  if (p.kind === 'full_week') return { from: monday, to: addDaysYmd(monday, 6) }
  if (p.kind === 'next_week') return { from: addDaysYmd(monday, 7), to: addDaysYmd(monday, 13) }
  if (p.kind === 'next_8_weeks') return { from: today, to: addDaysYmd(today, 55) }
  if (p.kind === 'this_week') return { from: monday, to: today }
  if (p.kind === 'last_week') return { from: addDaysYmd(monday, -7), to: addDaysYmd(monday, -1) }
  if (p.kind === 'last_4_weeks') return { from: addDaysYmd(monday, -28), to: addDaysYmd(monday, -1) }
  if (p.kind === 'last_90_days') return { from: addDaysYmd(today, -90), to: addDaysYmd(today, -1) }
  if (p.kind === 'last_month') { const end = addDaysYmd(today.slice(0, 8) + '01', -1); return { from: end.slice(0, 8) + '01', to: end } }
  if (!p.from || !p.to || !YMD.test(p.from) || !YMD.test(p.to)) return 'Pick both dates.'
  if (p.to < p.from) return 'The last date is before the first.'
  if ((Date.parse(p.to) - Date.parse(p.from)) / 86_400_000 + 1 > MAX_DAYS) return `Pick ${MAX_DAYS} days or fewer.`
  return { from: p.from, to: p.to }
}
/** Refuses a report that asks for a column that does not exist, before anything is read. */
export function checkDef(d: ReportDef): string | null {
  const s = datasetOf(d.dataset)
  if (!s) return 'Pick what to look at.'
  const has = (id: string) => s.fields.some(f => f.id === id)
  if (!d.fields.length) return 'Pick at least one column.'
  if (![...d.fields, ...d.filters.map(f => f.field), ...(d.group_by ? [d.group_by] : []), ...(d.sort ? [d.sort.field] : [])].every(has)) return 'One of those columns is not in this report. Pick again.'
  if (d.group_by && s.fields.find(f => f.id === d.group_by)!.agg) return 'Group by a name, a day or a kind, not by a total.'
  return null
}

export type Value = string | number | null
export type Row = Record<string, Value>
export interface Cell { v: Value; /** Rows whose figure is not on record and so is not in `v`. */ unknown: number }
export interface Result { columns: Field[]; rows: Cell[][]; totals: Cell[] | null; count: number }

const r2 = (n: number) => Math.round(n * 100) / 100
/** Money is compared in dollars, the way the owner types it. A rule with nothing typed in it is not a rule yet. */
function matches(raw: Row, f: Filter, type: FieldType): boolean {
  const v0 = raw[f.field] ?? null, v = type === 'money' && typeof v0 === 'number' ? v0 / 100 : v0
  if (f.op === 'known') return v !== null
  if (f.op === 'unknown') return v === null
  if (!f.value.trim()) return true
  if (v === null) return false   // not on record is neither equal nor unequal to anything
  if (f.op === 'more' || f.op === 'less') { const a = typeof v === 'number' ? v : NaN, b = Number(f.value); return typeof v === 'number' ? (f.op === 'more' ? a > b : a < b) : (f.op === 'more' ? v > f.value : v < f.value) }
  const a = String(v).toLowerCase(), b = f.value.trim().toLowerCase()
  return f.op === 'is' ? a === b : f.op === 'not' ? a !== b : a.includes(b)
}
/** Adds a set of rows into one: sums and averages of what is known, then the worked-out columns. */
function fold(rows: Row[], fields: Field[]): Map<string, Cell> {
  const out = new Map<string, Cell>()
  for (const f of fields) {
    if (!f.agg) continue
    const known = rows.map(r => r[f.id]).filter((v): v is number => typeof v === 'number'), unknown = rows.length - known.length, total = known.reduce((s, v) => s + v, 0)
    out.set(f.id, { v: known.length ? r2(f.agg === 'avg' ? total / known.length : total) : null, unknown: f.agg === 'avg' ? 0 : unknown })
  }
  for (const f of fields) {
    if (!f.derived) continue
    const [a, b] = f.derived.length === 3 ? [out.get(f.derived[1]), out.get(f.derived[2])] : [out.get(f.derived[0]), out.get(f.derived[1])]
    // A share of a total that has gaps in it would be a guess.
    const ok = a && b && !a.unknown && !b.unknown && typeof a.v === 'number' && typeof b.v === 'number'
    out.set(f.id, { v: !ok ? null : f.derived.length === 3 ? r2((a.v as number) - (b.v as number)) : (b.v as number) > 0 ? r2((a.v as number) / (b.v as number) * 100) : null, unknown: 0 })
  }
  return out
}
export const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
const order = (v: Value, field: string): Value => (field === 'weekday' && v !== null ? WEEKDAYS.indexOf(String(v)) : v)
const cmp = (a: Value, b: Value) => (a === null ? (b === null ? 0 : 1) : b === null ? -1 : typeof a === 'number' && typeof b === 'number' ? a - b : String(a).localeCompare(String(b), 'en-AU', { numeric: true }))

export function runReport(def: ReportDef, data: Row[]): Result {
  const set = datasetOf(def.dataset)!, rows = data.filter(r => def.filters.every(f => matches(r, f, set.fields.find(x => x.id === f.field)!.type)))
  const picked = def.fields.map(id => set.fields.find(f => f.id === id)!)
  const group = def.group_by ? set.fields.find(f => f.id === def.group_by)! : null
  // Grouped: the group's name, then only columns that can be added up.
  const columns = group ? [group, ...picked.filter(f => f.agg || f.derived)] : picked
  let lines: Array<Map<string, Cell>>
  if (group) {
    const groups = new Map<string, Row[]>()
    for (const r of rows) { const k = r[group.id] === null || r[group.id] === undefined ? '' : String(r[group.id]); groups.set(k, [...(groups.get(k) ?? []), r]) }
    lines = [...groups].map(([k, rs]) => fold(rs, set.fields).set(group.id, { v: k || null, unknown: 0 }))
  } else lines = rows.map(r => { const one = fold([r], set.fields); return new Map(set.fields.map(f => [f.id, f.derived ? one.get(f.id)! : { v: r[f.id] ?? null, unknown: 0 }])) })
  const by = def.sort && (columns.some(c => c.id === def.sort!.field) || !group) ? def.sort : group ? { field: group.id, desc: false } : null
  if (by) lines.sort((a, b) => { const x = order(a.get(by.field)?.v ?? null, by.field), y = order(b.get(by.field)?.v ?? null, by.field); return x === null || y === null ? cmp(x, y) : by.desc ? cmp(y, x) : cmp(x, y) })
  const all = fold(rows, set.fields)
  return { columns, rows: lines.map(l => columns.map(c => l.get(c.id) ?? { v: null, unknown: 0 })), totals: rows.length > 1 && columns.some(c => c.agg || c.derived) ? columns.map(c => (c.agg || c.derived ? all.get(c.id)! : { v: null, unknown: 0 })) : null, count: rows.length }
}

const plain = (v: Value, t: FieldType): string => v === null ? 'not on record' : t === 'money' ? '$' + (Number(v) / 100).toFixed(2) : t === 'percent' ? Number(v).toFixed(1) + '%' : t === 'hours' ? Number(v).toFixed(2).replace(/\.?0+$/, '') : t === 'date' ? String(v).slice(0, 10).split('-').reverse().join('/') : String(v)
export const cellWords = (c: Cell, f: Pick<Field, 'type' | 'none'>): string => (c.v === null && f.none ? f.none : c.unknown && c.v !== null ? `${plain(c.v, f.type)} (${c.unknown} not on record)` : plain(c.v, f.type))
/** Spreadsheet file. A cell that starts like a formula is made plain text, so opening the file cannot run anything. */
export function toCsv(r: Result): string {
  const q = (s: string) => { const x = /^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s) ? "'" + s : s; return /[",\n]/.test(x) ? '"' + x.replace(/"/g, '""') + '"' : x }
  const cell = (c: Cell, t: FieldType) => (c.v === null ? '' : t === 'money' ? (Number(c.v) / 100).toFixed(2) : String(c.v))
  const gaps = r.columns.map((_, i) => r.rows.some(x => x[i].unknown > 0))
  const head = r.columns.flatMap((c, i) => [c.label + (c.type === 'money' ? ' ($)' : ''), ...(gaps[i] ? [c.label + ', rows not on record'] : [])])
  return [head, ...r.rows.map(x => x.flatMap((c, i) => [cell(c, r.columns[i].type), ...(gaps[i] ? [String(c.unknown)] : [])]))].map(l => l.map(q).join(',')).join('\n')
}

const ready = (id: string, name: string, dataset: DatasetId, fields: string[], x: Partial<ReportDef> = {}): SavedReport => ({ id, name, def: { dataset, fields, filters: [], group_by: null, sort: null, period: { kind: 'last_4_weeks' }, ...x } })
export const READY: SavedReport[] = [
  // TEAM-7 (bar 30) — the eight a manager prints or files every week. `EVERY_WEEK` keeps them together at the top of the page.
  ready('weekly-roster', 'Weekly roster', 'week', ['person', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun', 'hours'], { period: { kind: 'full_week' }, sort: { field: 'person', desc: false } }),
  ready('daily-team-sheet', 'Daily team sheet', 'day', ['person', 'position', 'shift', 'break', 'area', 'state', 'hours'], { period: { kind: 'today' }, sort: { field: 'shift', desc: false } }),
  ready('agreed-vs-rostered', 'Agreed against rostered hours', 'agreed', ['person', 'kind', 'agreed', 'rostered', 'difference', 'shifts'], { period: { kind: 'full_week' }, sort: { field: 'person', desc: false } }),
  ready('rule-breaches', 'Rule breaches', 'rules', ['date', 'person', 'rule', 'level', 'words'], { period: { kind: 'full_week' }, sort: { field: 'date', desc: false } }),
  ready('short-shifts', 'Short shifts', 'short', ['date', 'person', 'start', 'finish', 'hours', 'words'], { period: { kind: 'full_week' }, sort: { field: 'date', desc: false } }),
  ready('leave-calendar', 'Leave calendar', 'away', ['date', 'weekday', 'off', 'asked', 'people'], { period: { kind: 'next_8_weeks' }, sort: { field: 'date', desc: false } }),
  ready('unapproved-hours', 'Hours not approved yet', 'shifts', ['date', 'person', 'start', 'finish', 'planned', 'hours', 'wages', 'look'], { filters: [{ field: 'approved', op: 'is', value: 'No' }], sort: { field: 'date', desc: false } }),
  ready('timecard-edits', 'Timecard changes', 'edits', ['date', 'person', 'words'], { sort: { field: 'date', desc: true } }),
  ready('attendance', 'Attendance and lateness', 'attendance', ['rostered', 'worked', 'no_clock', 'late', 'late_min', 'worked_pct'], { group_by: 'person' }),
  ready('labour-hour', 'Wages against sales by hour', 'hours', ['sales', 'wages', 'staff_hours', 'wage_pct'], { group_by: 'hour' }),
  ready('overtime', 'Weeks past 38 hours', 'weeks', ['week', 'person', 'worked_hours', 'over_38', 'days'], { filters: [{ field: 'over_38', op: 'more', value: '0' }], sort: { field: 'week', desc: true } }),
  ready('leave', 'Leave owed and what it would cost', 'leave', ['person', 'leave', 'days', 'hours', 'value'], { sort: { field: 'person', desc: false } }),
  ready('papers', 'Certificates running out', 'papers', ['person', 'what', 'expiry', 'state'], { sort: { field: 'expiry', desc: false } }),
  ready('turnover', 'Who joined, who left, how long they stay', 'people', ['person', 'position', 'start', 'end', 'months', 'how'], { period: { kind: 'last_90_days' }, sort: { field: 'end', desc: true } }),
  ready('sites', 'Hours and wages by site', 'shifts', ['count', 'hours', 'wages'], { group_by: 'outlet' }),
  ready('jobs', 'Jobs done and not done', 'jobs', ['date', 'person', 'job', 'state', 'at'], { period: { kind: 'this_week' }, sort: { field: 'date', desc: true } }),
  ready('contacts', 'Emergency contacts', 'contacts', ['person', 'mobile', 'contact', 'relation', 'phone'], { sort: { field: 'person', desc: false } }),
  ready('actual', 'Roster against hours worked', 'weeks', ['rostered_hours', 'worked_hours', 'difference', 'wages'], { group_by: 'person' }),
]
export const EVERY_WEEK = READY.slice(0, 8).map(r => r.id)
