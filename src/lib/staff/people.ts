/**
 * TEAM-3 — people: the owner's private notes on each person, check-ins and reviews, goals, dates to remember, who reports to
 * whom, and leaving. Pure and client-safe.
 *
 * Private by default. A note is never sent to anyone. A check-in or goal reaches the person only when the owner shares it.
 * Nothing here scores or rates a person, and health details are refused (AGENT-BRIEF: store no health information).
 *
 * Read on fairwork.gov.au on 24 Dec 2026: an unfair dismissal claim needs 6 months' service, 12 in a business under 15
 * employees (that page says nothing about probation); records must say how employment ended and who ended it.
 */
import { addMonths } from './onboarding'
import { protectedTopic } from './hiring'

export interface Note { id: string; at: string; text: string }
export interface CheckIn { id: string; on: string; kind: 'checkin' | 'review'; went_well: string; work_on: string; next_on: string | null; shared_at: string | null; reply: string | null; replied_at: string | null }
export interface Goal { id: string; text: string; by: string | null; done_on: string | null; shared: boolean }
export interface KeyDate { id: string; what: string; on: string; done: boolean }
export interface Leaving { last_day: string; how: string; ended_by: string; list: Array<{ text: string; done_on: string | null }>; finished_at: string | null }
export interface PersonFile { notes: Note[]; checkins: CheckIn[]; goals: Goal[]; dates: KeyDate[]; probation: { ends: string; outcome: 'staying' | 'longer' | null } | null; leaving: Leaving | null }
export interface PeopleSettings { exit_list: string[]; checkin_weeks: number | null }
export interface PeopleDoc { settings: PeopleSettings; people: Record<string, PersonFile> }

export const EXIT_LIST = ['Keys and access cards back', 'Uniform and equipment back', 'Alarm and safe codes changed', 'Taken out of group chats and shared logins', 'Final pay worked out, with unused annual leave', 'Handover done']
/** Fair Work asks for how it ended. */
export const HOW_ENDED = ['They resigned', 'By agreement', 'We gave notice', 'End of a fixed term', 'Redundancy', 'Dismissed without notice', 'Another way'] as const
export const EMPTY_FILE: PersonFile = { notes: [], checkins: [], goals: [], dates: [], probation: null, leaving: null }

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {})
export function normalisePeople(raw: unknown): PeopleDoc {
  const r = obj(raw), s = obj(r.settings), w = Number(s.checkin_weeks), people: Record<string, PersonFile> = {}
  for (const [id, f] of Object.entries(obj(r.people))) people[id] = { ...EMPTY_FILE, ...(obj(f) as Partial<PersonFile>) }
  return { settings: { exit_list: (Array.isArray(s.exit_list) ? s.exit_list : EXIT_LIST).map(x => String(x).trim().slice(0, 120)).filter(Boolean).slice(0, 20), checkin_weeks: w >= 1 && w <= 52 ? Math.round(w) : null }, people }
}
/** A sentence to refuse, or null. "Called in sick" is a health detail; "was away on Friday" says what the owner needs. */
export const healthWords = (...texts: string[]): string | null =>
  texts.some(t => protectedTopic(t) === 'health or disability') ? 'This mentions someone’s health. Aria does not keep health details about staff. Say what happened at work instead, for example “was away on Friday”.' : null

export interface DatePerson { id: string; name: string; start_date: string | null; date_of_birth: string | null; employment_type: string | null; /** The end date on their visa record. No other visa detail is read here. */ visa_ends?: string | null }
export interface DueDate { staff_id: string; name: string; on: string; kind: 'probation' | 'checkin' | 'goal' | 'date' | 'birthday' | 'service' | 'leaving' | 'visa'; words: string }
const addDays = (ymd: string, n: number) => new Date(Date.parse(ymd + 'T12:00:00Z') + n * 86_400_000).toISOString().slice(0, 10)

/** Everything with a date on it, overdue first. Only recorded facts: a person with no start date or birth date simply has no such line. */
export function dueDates(people: DatePerson[], doc: PeopleDoc, small: boolean | null, today: string, ahead: number): DueDate[] {
  const out: DueDate[] = [], to = addDays(today, ahead)
  for (const p of people) {
    const f = doc.people[p.id] ?? EMPTY_FILE, add = (on: string, kind: DueDate['kind'], words: string, open = false) => { if (on <= to && (on >= today || open)) out.push({ staff_id: p.id, name: p.name, on, kind, words }) }
    if (f.probation && !f.probation.outcome) add(f.probation.ends, 'probation', 'Probation ends. Decide, and tell them', true)
    const last = [...f.checkins].sort((a, b) => a.on.localeCompare(b.on)).pop()
    const next = last?.next_on ?? (doc.settings.checkin_weeks ? addDays(last?.on ?? p.start_date ?? today, doc.settings.checkin_weeks * 7) : null)
    if (next && !f.leaving && (!last || next > last.on)) add(next, 'checkin', last ? 'Next check-in' : 'First check-in', true)
    for (const g of f.goals) if (g.by && !g.done_on) add(g.by, 'goal', `Goal: ${g.text}`, true)
    for (const d of f.dates) if (!d.done) add(d.on, 'date', d.what, true)
    if (f.leaving && !f.leaving.finished_at) add(f.leaving.last_day, 'leaving', 'Last day', true)
    if (p.visa_ends && p.visa_ends <= addDays(today, Math.max(ahead, 30)) && !f.leaving) out.push({ staff_id: p.id, name: p.name, on: p.visa_ends, kind: 'visa', words: 'The visa on file ends. Check their right to work, then update their record' })
    if (p.date_of_birth) for (const age of [16, 17, 18, 19, 20, 21]) { const on = addMonths(p.date_of_birth, age * 12); if (on >= today) add(on, 'birthday', `Turns ${age}. A junior rate may change`) }
    if (p.start_date) {
      if (small !== null) { const on = addMonths(p.start_date, small ? 12 : 6); if (on >= today) add(on, 'service', `${small ? '12' : '6'} months here. From now they can make an unfair dismissal claim`) }
      for (let y = 1; y <= 40; y++) { const on = addMonths(p.start_date, y * 12); if (on >= today) { add(on, 'service', `${y} ${y === 1 ? 'year' : 'years'} here`); break } }
    }
  }
  return out.sort((a, b) => a.on.localeCompare(b.on) || a.name.localeCompare(b.name))
}

export interface OrgNode { id: string; name: string; position: string | null; outlets: string[]; reports: OrgNode[] }
/** Who reports to whom. A loop (A to B to A) is cut and shown at the top, never hidden. */
export function orgTree(people: Array<{ id: string; name: string; position: string | null; outlets: string[]; reports_to: string | null }>): OrgNode[] {
  const byId = new Map(people.map(p => [p.id, p])), seen = new Set<string>()
  const node = (id: string): OrgNode => { seen.add(id); const p = byId.get(id)!; return { id, name: p.name, position: p.position, outlets: p.outlets, reports: people.filter(x => x.reports_to === id && !seen.has(x.id)).map(x => node(x.id)) } }
  const top = people.filter(p => !p.reports_to || !byId.has(p.reports_to)).map(p => node(p.id))
  return [...top, ...people.filter(p => !seen.has(p.id)).flatMap(p => (seen.has(p.id) ? [] : [node(p.id)]))]
}
/** Would making `boss` the manager of `id` put someone above themselves? */
export function makesLoop(people: Array<{ id: string; reports_to: string | null }>, id: string, boss: string | null): boolean {
  const up = new Map(people.map(p => [p.id, p.reports_to])); let at = boss
  for (let i = 0; at && i <= people.length; i++) { if (at === id) return true; at = up.get(at) ?? null }
  return false
}
/** What the person themselves may see: shared check-ins and goals only. */
export function sharedWith(f: PersonFile) {
  return {
    checkins: f.checkins.filter(c => c.shared_at).sort((a, b) => b.on.localeCompare(a.on)).map(c => ({ id: c.id, on: c.on, kind: c.kind, went_well: c.went_well, work_on: c.work_on, next_on: c.next_on, reply: c.reply })),
    goals: f.goals.filter(g => g.shared).map(g => ({ id: g.id, text: g.text, by: g.by, done_on: g.done_on })),
  }
}
