/**
 * M33 — the food safety record: what is written down, whether it is in range, and what is missing. Pure; the same on the phone and the server.
 *
 * Read for this, 1 Jan 2027: Food Standards Code 3.2.2A section 12 (a category one business keeps a record of receipt, storage, display and
 * transport temperatures, pathogen reduction, processing time, cooling, reheating, cleaning and sanitising, for at least 3 months) and 3.2.2
 * (cold at 5°C or below, hot at 60°C or above; cooling from 60 to 21°C within 2 hours and to 5°C within a further 4; reheating for hot holding
 * to 60°C or above). Nothing here says a food is safe. It is a record, and no model reads or answers it.
 */
import { addDaysYmd } from '@/lib/date-au'
import { venueTime, venueYmd } from '@/lib/ui/venue-time'

export const NOT_A_GUARANTEE = 'This is a record of what was written down. It is not a guarantee that the food was safe or that every rule was met.'
export type Side = 'cold' | 'hot' | 'frozen'
export interface Place { id: string; name: string; side: Side; limit: number; times: 1 | 2 }
export interface Task { id: string; name: string; every: 'day' | 'week' }
/** The list is never changed in place: each save is a new one from that moment, so an old day is measured against the list it had. */
export interface ListVersion { /** The shop it is for, when the business has more than one. null = the main one. */ site?: string | null; from: string; at: string; by: string; places: Place[]; tasks: Task[] }

export const KINDS = ['temp', 'cooling', 'reheat', 'delivery', 'clean', 'note'] as const
export type Kind = (typeof KINDS)[number]
export type Step = 'start' | 'to21' | 'to5'
export interface Check {
  id: string; kind: Kind
  /** Which shop. null = the main one. */
  site?: string | null
  /** When it was done, and when it was written down on the device. Both are kept. */
  at: string; made_at: string
  /** A place or a task on the list, and its name that day. */
  on?: string | null; name: string
  side?: Side | null; limit?: number | null; reading?: number | null; minutes?: number | null
  step?: Step | null; batch?: string | null; supplier?: string | null
  /** What was done about a reading out of range. */
  done?: string | null; note?: string | null
  /** This one replaces that one, and why. The first stays on the record. */
  fixes?: string | null; why?: string | null
  /** A note added later to that one. */
  about?: string | null
}
export interface Entry extends Check { by: string; /** When it reached Aria. null = still on this device. */ got_at: string | null; source: 'record' | 'stock' }

/** With more than one shop, each has its own list and its own record. What has no shop on it is the main one's. */
export const atSite = <T extends { site?: string | null }>(all: T[], site: string | null, main: string | null): T[] => (site ? all.filter(x => (x.site ?? main) === site) : all)

export const LIMITS: Record<Side, number | null> = { cold: 5, hot: 60, frozen: null }
export const limitWords = (side: Side, limit: number) => (side === 'hot' ? `${limit}°C or hotter` : `${limit}°C or colder`)
export const inRange = (side: Side, limit: number, reading: number) => (side === 'hot' ? reading >= limit : reading <= limit)
const H = 3600_000
const clock = (iso: string, tz: string | null) => venueTime(iso, tz)

/** When the next cooling reading is due, counted from what was really written: 2 hours from 60°C, then 4 more from reaching 21°C. */
export const coolingDue = (step: 'to21' | 'to5', batch: Entry[] | Check[]): string | null => {
  const from = live(batch as Entry[]).find(e => e.step === (step === 'to21' ? 'start' : 'to21')) ?? (step === 'to5' ? live(batch as Entry[]).find(e => e.step === 'start') : undefined)
  return from ? new Date(Date.parse(from.at) + (step === 'to21' ? 2 : from.step === 'start' ? 6 : 4) * H).toISOString() : null
}
/** Entries that were not replaced by a correction. */
export const live = <T extends Check>(all: T[]): T[] => { const gone = new Set(all.flatMap(e => (e.fixes ? [e.fixes] : []))); return all.filter(e => !gone.has(e.id)) }

/** null = nothing to measure. Otherwise whether it met the number, and the number in words. */
export function judge(e: Check, batch: Check[] = []): { ok: boolean; rule: string } | null {
  if (e.kind === 'temp' || e.kind === 'delivery') return e.side && e.limit != null && e.reading != null ? { ok: inRange(e.side, e.limit, e.reading), rule: limitWords(e.side, e.limit) } : null
  if (e.kind === 'reheat') return e.reading == null ? null : { ok: e.reading >= 60 && (e.minutes == null || e.minutes <= 120), rule: '60°C or hotter, within 2 hours' }
  if (e.kind === 'cooling' && (e.step === 'to21' || e.step === 'to5')) {
    const top = e.step === 'to21' ? 21 : 5, due = coolingDue(e.step, batch.filter(b => b.batch === e.batch && b.id !== e.id))
    return { ok: (e.reading ?? Infinity) <= top && (!due || Date.parse(e.at) <= Date.parse(due)), rule: e.step === 'to21' ? '21°C or colder within 2 hours' : '5°C or colder within 4 more hours' }
  }
  return null
}

export function openCooling(all: Entry[]): Array<{ batch: string; food: string; started: string; next: 'to21' | 'to5'; due: string | null }> {
  const now = live(all).filter(e => e.kind === 'cooling')
  return now.filter(e => e.step === 'start').flatMap(s => {
    const mine = now.filter(e => e.batch === s.batch)
    if (mine.some(e => e.step === 'to5')) return []
    const next = mine.some(e => e.step === 'to21') ? 'to5' as const : 'to21' as const
    return [{ batch: s.batch!, food: s.name, started: s.at, next, due: coolingDue(next, mine) }]
  })
}

const LATE = 30 * 60_000
const long = (ms: number) => { const m = Math.round(ms / 60_000); return m < 60 ? `${m} min` : m < 48 * 60 ? `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}` : `${Math.floor(m / 1440)} days` }
/** Late is said, never hidden and never refused. */
export function lateWords(e: Entry): string[] {
  const made = Date.parse(e.made_at) - Date.parse(e.at), got = e.got_at ? Date.parse(e.got_at) - Date.parse(e.made_at) : 0
  return [made > LATE ? `Written down late, ${long(made)} after` : '', got > LATE ? `Reached Aria ${long(got)} after it was written` : ''].filter(Boolean)
}

const KIND_WORDS: Record<Kind, string> = { temp: 'Temperature', cooling: 'Cooling', reheat: 'Reheating', delivery: 'Delivery', clean: 'Cleaning', note: 'Note' }
const STEP_WORDS: Record<Step, string> = { start: 'started, at 60°C', to21: 'first check', to5: 'last check' }
export interface RecordRow { id: string; kind: Kind; time: string; what: string; result: string; ok: boolean | null; rule: string | null; done: string | null; by: string; late: string[]; /** Words when a later entry replaced it. */ replaced: string | null; notes: string[]; waiting: boolean; source: Entry['source'] }
export interface RecordDay { date: string; /** false = no list was in use on that day, so nothing can be called missing. */ listed: boolean; rows: RecordRow[]; gaps: string[] }

export const listOn = (versions: ListVersion[], date: string): ListVersion | null => [...versions].sort((a, b) => a.from.localeCompare(b.from) || a.at.localeCompare(b.at)).filter(v => v.from <= date).pop() ?? null
/** An entry from the stock app or Close the day has a name, not an id. */
const isOn = (e: Entry, x: { id: string; name: string }) => e.on === x.id || (!e.on && e.name.trim().toLowerCase() === x.name.trim().toLowerCase())

export function buildRecord(entries: Entry[], versions: ListVersion[], from: string, to: string, today: string, tz: string | null): RecordDay[] {
  const all = [...entries].sort((a, b) => a.at.localeCompare(b.at) || a.made_at.localeCompare(b.made_at)), now = live(all), day = (e: Entry) => venueYmd(e.at, tz), out: RecordDay[] = []
  const row = (e: Entry): RecordRow => {
    const j = judge(e, now), by = all.find(x => x.fixes === e.id), was = e.fixes ? all.find(x => x.id === e.fixes) : null
    return {
      id: e.id, kind: e.kind, time: clock(e.at, tz), what: [KIND_WORDS[e.kind], e.supplier ? `${e.supplier}, ${e.name}` : e.name].filter(Boolean).join(': ') + (e.step ? `, ${STEP_WORDS[e.step]}` : ''),
      result: e.kind === 'clean' ? 'Done' : [e.reading != null ? `${e.reading}°C` : '', e.minutes != null ? `${e.minutes} min` : ''].filter(Boolean).join(', '), ok: j ? j.ok : null, rule: j?.rule ?? null,
      done: e.done || null, by: e.by, late: lateWords(e), waiting: !e.got_at, source: e.source,
      replaced: by ? `Replaced by the entry of ${clock(by.at, tz)} written by ${by.by}${by.why ? `: ${by.why}` : ''}` : null,
      notes: [e.note ?? '', was ? `Replaces ${was.reading != null ? `${was.reading}°C` : was.name} written by ${was.by}${e.why ? `: ${e.why}` : ''}` : '', ...all.filter(x => x.kind === 'note' && x.about === e.id).map(x => `Added ${venueYmd(x.at, tz) === day(e) ? '' : venueYmd(x.at, tz) + ' '}${clock(x.at, tz)} by ${x.by}: ${x.note}`)].filter(Boolean),
    }
  }
  for (let d = from; d <= to && d <= today; d = addDaysYmd(d, 1)) {
    const mine = now.filter(e => day(e) === d), list = listOn(versions, d), gaps: string[] = []
    if (list && d < today) {
      for (const p of list.places) { const n = mine.filter(e => e.kind === 'temp' && isOn(e, p)).length; if (n < p.times) gaps.push(n === 0 ? `${p.name}: no temperature written down` : `${p.name}: 1 temperature written down, the list says 2`) }
      for (const t of list.tasks) {
        if (t.every === 'day' && !mine.some(e => e.kind === 'clean' && isOn(e, t))) gaps.push(`${t.name}: not written down as done`)
        // Once a week is looked at when the week ends, on Sunday.
        if (t.every === 'week' && new Date(d + 'T12:00:00Z').getUTCDay() === 0 && !now.some(e => e.kind === 'clean' && isOn(e, t) && day(e) <= d && day(e) > addDaysYmd(d, -7))) gaps.push(`${t.name}: not written down as done this week`)
      }
    }
    if (d < today) for (const b of openCooling(mine.concat(now.filter(e => e.kind === 'cooling' && e.step !== 'start' && mine.some(s => s.batch === e.batch && s.id !== e.id && s.step === 'start') && day(e) !== d)))) gaps.push(`Cooling ${b.food}: no ${b.next === 'to21' ? 'check after 2 hours' : 'last check'} written down`)
    for (const e of mine) if (judge(e, now)?.ok === false && !e.done && !all.some(x => x.about === e.id)) gaps.push(`${e.name} at ${clock(e.at, tz)}: out of range, and nothing written about what was done`)
    out.push({ date: d, listed: !!list, rows: all.filter(e => e.kind !== 'note' && day(e) === d).map(row), gaps })
  }
  return out
}

export function normaliseList(raw: unknown): { versions: ListVersion[] } {
  const v = (raw as { versions?: unknown } | null)?.versions
  return { versions: (Array.isArray(v) ? v : []).filter((x): x is ListVersion => !!x && typeof x === 'object' && /^\d{4}-\d\d-\d\d$/.test(String((x as ListVersion).from)) && Array.isArray((x as ListVersion).places) && Array.isArray((x as ListVersion).tasks)) }
}
/** What every daily screen asks of a check before it is kept. Words = not yet. */
export function missing(c: Check, batch: Check[] = []): string | null {
  if (Number.isNaN(Date.parse(c.at))) return 'The time is missing.'
  if (c.kind === 'note') return c.note?.trim() ? null : 'Write what was done.'
  if (!c.name.trim()) return c.kind === 'delivery' || c.kind === 'cooling' || c.kind === 'reheat' ? 'Which food?' : 'Which place?'
  if (c.kind === 'delivery' && !c.supplier?.trim()) return 'Who delivered it?'
  if (c.kind !== 'clean' && c.step !== 'start' && !(c.kind === 'delivery' && (!c.side || c.side === 'frozen')) && (c.reading == null || !Number.isFinite(c.reading))) return 'Type the temperature.'
  if (c.reading != null && (c.reading < -60 || c.reading > 300)) return 'Check the temperature: that is not a likely number.'
  if (c.fixes && !c.why?.trim()) return 'Say why it is being changed.'
  if (judge(c, batch)?.ok === false && !c.done?.trim()) return 'That is out of range. Write what was done.'
  return null
}
