/**
 * TEAM-5 — the roster by person: which rows are drawn, in what order, under what heading, and what each column says. One answer for the day, the
 * week and the 4-week view. Pure and client-safe.
 */
import { addDays, paidHours, type LineShift } from './dayline'
import type { LinePerson } from './dayline-load'
import { isUnder, wantsWords } from './hours-wanted'
import { areasOf, type PartedShift } from './shift-parts'

export type Col = 'hours' | 'agreed' | 'diff' | 'job' | 'area' | 'type' | 'shifts' | 'cost' | 'phone'
/** `say` is the word a sort heading is read out with; `slim` is the width in the compact week (TEAM-7). */
export const COLS: Record<Col, { label: string; wide: number; help: string; say?: string; slim: number; short?: string }> = {
  hours: { label: 'Hours', wide: 62, help: 'Hours rostered this week', slim: 40 }, agreed: { label: 'Agreed or wanted', wide: 104, help: 'Agreed hours a week, or the hours they want', slim: 46, short: 'Agreed' },
  // TEAM-7 — rostered against agreed, as a figure of its own: a manager of 35 reads this column first.
  diff: { label: 'Diff', wide: 62, help: 'Rostered hours against agreed hours: + is over, - is under', say: 'difference', slim: 44 }, job: { label: 'Job', wide: 112, help: 'Their job', slim: 92 },
  area: { label: 'Area', wide: 100, help: 'Areas they are on this week', slim: 70 }, type: { label: 'Type', wide: 88, help: 'Full-time, part-time or casual', slim: 70 }, shifts: { label: 'Shifts', wide: 60, help: 'How many shifts this week', slim: 42 }, cost: { label: 'Wages', wide: 88, help: 'Wages this week at award rates', slim: 58 }, phone: { label: 'Phone', wide: 122, help: 'Phone number, seen by the owner only', slim: 104 },
}
export type SortBy = 'start' | 'name' | 'under' | Col
export interface View { group: 'none' | 'job' | 'area'; sort: SortBy; down: boolean; cols: Col[]; /** Wide hours in the week view, scrolled sideways. */ close: boolean }
// TEAM-7 — was hours and agreed only. The week now opens with the difference and the area beside each name, as the founder's bar 3 asks.
export const VIEW: View = { group: 'none', sort: 'start', down: false, cols: ['hours', 'agreed', 'diff', 'area'], close: false }
export interface Pick3 { area: string; job: string; person: string }
export const EVERYONE: Pick3 = { area: '', job: '', person: '' }

export function readView(raw: unknown): View {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<View>, cols = (Array.isArray(r.cols) ? r.cols : VIEW.cols).filter((c): c is Col => c in COLS)
  return { group: r.group === 'job' || r.group === 'area' ? r.group : 'none', sort: r.sort && (['start', 'name', 'under'].includes(r.sort) || r.sort in COLS) ? r.sort : 'start', down: r.down === true, cols, close: r.close === true }
}
const TYPES: Record<string, string> = { full_time: 'Full-time', part_time: 'Part-time', casual: 'Casual', contractor: 'Contractor', volunteer: 'Volunteer' }

export type RowShift = LineShift & PartedShift & { cost_cents?: number; pay_flags?: unknown[] }
export interface Row { key: string; p: LinePerson; /** Set when grouped by area: this row draws only that area's shifts. '' = no area picked. */ area: string | null; heading: string | null; hours: number; count: number; areas: string; bad: number; /** Rostered less agreed (or outside the hours they want). null = nothing to compare with. */ diff: number | null; cells: Record<Col, string> }
export interface RowsIn { people: LinePerson[]; /** The week on screen, for hours and counts. */ week: string; shifts: RowShift[]; near?: Array<Pick<LineShift, 'staff_member_id' | 'start_time' | 'end_time'> & { break_minutes?: number }>; /** The days drawn, for "who starts first" and the area filter. */ shown: string[]; view: View; pick: Pick3; areas: Array<{ id: string; name: string }>; phones?: Record<string, string>; /** May this person see wages? */ pay?: boolean; bad?: (id: string) => number }
const h1 = (n: number) => String(+n.toFixed(1))
/** Rostered hours against what was agreed; with no agreed hours, against the hours they want (0 inside that range). null = neither is on file. */
export function diffOf(hours: number, agreed: number | null, wants: { min: number | null; max: number | null } | null | undefined): number | null {
  if (agreed !== null) return +(hours - agreed).toFixed(2)
  if (!wants || (wants.min === null && wants.max === null)) return null
  return wants.min !== null && hours < wants.min ? +(hours - wants.min).toFixed(2) : wants.max !== null && hours > wants.max ? +(hours - wants.max).toFixed(2) : 0
}
/** "+2.5", "-3", "0". Blank when there is nothing to compare with. */
export const diffWords = (d: number | null) => (d === null ? '' : d > 0 ? `+${h1(d)}` : d < 0 ? `-${h1(-d)}` : '0')
export const inArea = (s: PartedShift, area: string) => (area ? areasOf(s).some(a => a.id === area) : !areasOf(s).length)

export function scheduleRows(i: RowsIn): { rows: Row[]; /** Areas nobody is on in the days shown, when grouped by area. */ nobody: string[]; hidden: number } {
  const end = addDays(i.week, 6), weekOf = (d: string) => d >= i.week && d <= end, shownSet = new Set(i.shown)
  const by = new Map<string, RowShift[]>()
  for (const s of i.shifts) by.set(s.staff_member_id, [...(by.get(s.staff_member_id) ?? []), s])
  const base = i.people.map(p => {
    const mine = (by.get(p.id) ?? []).filter(s => weekOf(s.start_time.slice(0, 10))), on = mine.filter(s => !s.absent)
    const hours = +(on.reduce((t, s) => t + paidHours(s), 0) + (i.near ?? []).filter(s => s.staff_member_id === p.id && weekOf(s.start_time.slice(0, 10))).reduce((t, s) => t + paidHours({ ...s, break_minutes: s.break_minutes ?? 0 }), 0)).toFixed(2)
    const areas = [...new Set(mine.flatMap(s => areasOf(s).map(a => a.name)))].sort().join(', '), wanted = p.wants && (p.wants.min !== null || p.wants.max !== null) ? wantsWords({ ...p.wants, shifts: null }) : null
    const diff = diffOf(hours, p.agreed, p.wants)
    const cells: Record<Col, string> = { hours: `${h1(hours)} h`, diff: diffWords(diff), agreed: p.agreed !== null ? `${h1(p.agreed)} h agreed` : wanted ? `wants ${wanted}` : 'not recorded', job: p.job, area: areas || 'none', type: p.type ? TYPES[p.type] ?? p.type : 'not recorded', shifts: String(on.length), cost: !i.pay ? '' : on.some(s => !((s.cost_cents ?? 0) > 0) || s.pay_flags?.includes('rate_unknown')) ? 'unknown' : `$${(on.reduce((t, s) => t + (s.cost_cents ?? 0), 0) / 100).toFixed(0)}`, phone: i.phones?.[p.id] ?? (i.phones ? 'none on file' : '') }
    const first = (by.get(p.id) ?? []).filter(s => shownSet.has(s.start_time.slice(0, 10))).map(s => s.start_time).sort()[0] ?? '9999'
    const owed = p.agreed !== null && hours < p.agreed ? hours - p.agreed : isUnder(hours, p.wants) ? hours - (p.wants?.min ?? 0) : 1
    return { p, hours, count: on.length, areas, cells, first, owed, diff, bad: i.bad?.(p.id) ?? 0 }
  })
  const kept = base.filter(r => (!i.pick.person || r.p.id === i.pick.person) && (!i.pick.job || r.p.job === i.pick.job) && (!i.pick.area || (by.get(r.p.id) ?? []).some(s => shownSet.has(s.start_time.slice(0, 10)) && inArea(s, i.pick.area))))
  const { sort, down } = i.view
  const cmp = (a: typeof base[number], b: typeof base[number]) => {
    const x = sort === 'start' ? a.first.localeCompare(b.first) : sort === 'name' ? a.p.name.localeCompare(b.p.name) : sort === 'under' ? a.owed - b.owed : sort === 'hours' ? a.hours - b.hours : sort === 'diff' ? (a.diff ?? 999) - (b.diff ?? 999) : sort === 'shifts' ? a.count - b.count : sort === 'cost' ? (parseFloat(a.cells.cost.slice(1)) || -1) - (parseFloat(b.cells.cost.slice(1)) || -1)
      : sort === 'agreed' ? (a.p.agreed ?? a.p.wants?.min ?? a.p.wants?.max ?? -1) - (b.p.agreed ?? b.p.wants?.min ?? b.p.wants?.max ?? -1) : a.cells[sort].localeCompare(b.cells[sort])
    return (down ? -x : x) || a.p.name.localeCompare(b.p.name)
  }
  const sorted = [...kept].sort(cmp), row = (r: typeof base[number], area: string | null, heading: string | null): Row => ({ key: (area ?? '') + '|' + r.p.id, p: r.p, area, heading, hours: r.hours, count: r.count, areas: r.areas, bad: r.bad, diff: r.diff, cells: r.cells })
  const hidden = base.length - kept.length
  if (i.view.group === 'job') { const g = [...sorted].sort((a, b) => a.p.job.localeCompare(b.p.job) || cmp(a, b)); return { rows: g.map((r, n) => row(r, null, n === 0 || g[n - 1].p.job !== r.p.job ? r.p.job : null)), nobody: [], hidden } }
  if (i.view.group === 'area') {
    const known = new Map(i.areas.map(a => [a.id, a.name])); for (const s of i.shifts) for (const a of areasOf(s)) if (!known.has(a.id)) known.set(a.id, a.name)
    const out: Row[] = [], nobody: string[] = [], seen = new Set<string>()
    for (const [id, name] of [...known].filter(([id]) => !i.pick.area || id === i.pick.area)) {
      const on = sorted.filter(r => (by.get(r.p.id) ?? []).some(s => shownSet.has(s.start_time.slice(0, 10)) && inArea(s, id)))
      if (!on.length) nobody.push(name)
      on.forEach((r, n) => { seen.add(r.p.id); out.push(row(r, id, n ? null : name)) })
    }
    // Everyone else, so nobody drops off the page: shifts with no area picked, and people with no shift in view.
    if (!i.pick.area) { const rest = sorted.filter(r => !seen.has(r.p.id) || (by.get(r.p.id) ?? []).some(s => shownSet.has(s.start_time.slice(0, 10)) && inArea(s, ''))); rest.forEach((r, n) => out.push(row(r, '', n ? null : known.size ? 'No area picked' : 'You have no areas yet'))) }
    return { rows: out, nobody, hidden }
  }
  return { rows: sorted.map(r => row(r, null, null)), nobody: [], hidden }
}

/** For the area view: each area, and the days drawn that have nobody in it. */
export function emptyAreaDays(areas: Array<{ id: string; name: string }>, shown: string[], shifts: RowShift[]): Array<{ name: string; days: string[] }> {
  return areas.map(a => ({ name: a.name, days: shown.filter(d => !shifts.some(s => !s.absent && s.start_time.slice(0, 10) === d && inArea(s, a.id))) })).filter(a => a.days.length)
}

export type Zoom = 'day' | 'week' | 'weeks'
/** "35 people". In bands by area somebody who works in two has two rows, and is still one person. */
export function peopleWords(rows: Array<{ p: { id: string } }>): string { const n = new Set(rows.map(r => r.p.id)).size; return `${n} ${n === 1 ? 'person' : 'people'}` }
/** People with a shift here who are not on the active list (they left, or were paused): their shifts must not vanish from the page. */
export function offTheList(people: LinePerson[], shifts: Array<{ staff_member_id: string; staff_name: string }>): LinePerson[] {
  const known = new Set(people.map(p => p.id)), out = new Map<string, LinePerson>()
  for (const s of shifts) if (!known.has(s.staff_member_id) && !out.has(s.staff_member_id)) out.set(s.staff_member_id, { id: s.staff_member_id, name: s.staff_name, first: s.staff_name.split(' ')[0], job: 'Not on your team list now', color: null, agreed: null, type: null, gone: true, wants: null, they_said: null, elsewhere_hours: 0 })
  return [...out.values()]
}
