/**
 * TEAM-2 — the rules for a "can't work" entry a staff member makes on their phone, and what it runs into.
 *
 * Saying you can't work does NOT take you off a shift you already have: only the owner changes the roster. So the person
 * is told, at the moment they save, which of their published shifts it lands on and what to do about each.
 * Pure and client-safe.
 */
import { clashesWithAvailability, type AvailabilityRow } from './roster-shape'

const HM = /^([01]\d|2[0-3]):[0-5]\d/
export interface OneOff { specific_date: string; unavailable_from: string | null; unavailable_until: string | null; reason: string | null }

/** A one-off entry as it may be saved, or the sentence saying why not. */
export function checkOneOff(raw: { specific_date?: unknown; unavailable_from?: unknown; unavailable_until?: unknown; reason?: unknown }, today: string): { ok: true; row: OneOff } | { ok: false; error: string } {
  const date = String(raw.specific_date ?? '')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date + 'T12:00:00Z'))) return { ok: false, error: 'Pick the date you can\'t work.' }
  if (date < today) return { ok: false, error: 'That date has already passed.' }
  const from = raw.unavailable_from ? String(raw.unavailable_from) : null, until = raw.unavailable_until ? String(raw.unavailable_until) : null
  if ((from && !HM.test(from)) || (until && !HM.test(until))) return { ok: false, error: 'Those times could not be read. Use the time picker.' }
  if (from && until && from.slice(0, 5) >= until.slice(0, 5)) return { ok: false, error: 'The finish time has to be after the start time. Leave both empty for the whole day.' }
  return { ok: true, row: { specific_date: date, unavailable_from: from ? from.slice(0, 5) : null, unavailable_until: until ? until.slice(0, 5) : null, reason: raw.reason ? String(raw.reason).trim().slice(0, 200) || null : null } }
}

/** A repeating day as it may be saved. 0 = Sunday. */
export function checkRecurring(raw: Array<Record<string, unknown>>): { ok: true; rows: Array<{ day_of_week: number; unavailable_from: string | null; unavailable_until: string | null; reason: string | null }> } | { ok: false; error: string } {
  const rows = []
  for (const r of raw.slice(0, 7)) {
    const dow = Number(r.day_of_week), from = r.unavailable_from ? String(r.unavailable_from) : null, until = r.unavailable_until ? String(r.unavailable_until) : null
    if (!Number.isInteger(dow) || dow < 0 || dow > 6) return { ok: false, error: 'One of the days could not be read.' }
    if ((from && !HM.test(from)) || (until && !HM.test(until))) return { ok: false, error: 'Those times could not be read. Use the time picker.' }
    if (from && until && from.slice(0, 5) >= until.slice(0, 5)) return { ok: false, error: 'On each day the finish time has to be after the start time.' }
    rows.push({ day_of_week: dow, unavailable_from: from ? from.slice(0, 5) : null, unavailable_until: until ? until.slice(0, 5) : null, reason: r.reason ? String(r.reason).trim().slice(0, 200) || null : null })
  }
  if (new Set(rows.map(r => r.day_of_week)).size !== rows.length) return { ok: false, error: 'A day is listed twice.' }
  return { ok: true, rows }
}

/** A "can't work" exactly as it is stored: "All day", "From 17:00", "Until 12:00", "09:00 to 12:00". An entry with a start and no finish used to read "All day". */
export function cantWords(r: Pick<AvailabilityRow, 'unavailable_from' | 'unavailable_until'>): string {
  const from = r.unavailable_from && !r.unavailable_from.startsWith('00:00') ? r.unavailable_from.slice(0, 5) : null, until = r.unavailable_until && !/^(23:59|24:00)/.test(r.unavailable_until) ? r.unavailable_until.slice(0, 5) : null
  return from && until ? `${from} to ${until}` : from ? `From ${from}` : until ? `Until ${until}` : 'All day'
}

type WeekRow = Pick<AvailabilityRow, 'day_of_week' | 'unavailable_from' | 'unavailable_until'>
/** One day of a usual week in words. null = they can work it. */
export const usualWords = (rows: WeekRow[], dow: number): string | null => { const r = rows.find(x => Number(x.day_of_week) === dow); return r ? cantWords(r) : null }
/** Do two usual weeks say the same? A day stored as 00:00 to 23:59 and one stored with no times are both all day. */
export const sameWeek = (a: WeekRow[], b: WeekRow[]): boolean => a.length === b.length && [0, 1, 2, 3, 4, 5, 6].every(d => usualWords(a, d) === usualWords(b, d))
export interface UsualDay { dow: number; /** null = can work. */ words: string | null; status: 'waiting' | 'approved' | 'declined' | null; /** What stands until the manager answers, or what was turned down. */ note: string | null }
/** The usual week, Monday first like the roster, each day with where it stands. `asks` false = nothing needs a yes, so there is no status to show. */
export function usualWeek(i: { standing: WeekRow[]; asked: WeekRow[] | null; declined: WeekRow[]; asks: boolean }): UsualDay[] {
  const say = (w: string | null) => (w === null ? 'you can work' : w === 'All day' ? 'can’t work all day' : `can’t work ${w.replace(/^[FU]/, c => c.toLowerCase())}`)
  return [1, 2, 3, 4, 5, 6, 0].map((dow): UsualDay => {
    const now = usualWords(i.standing, dow), want = i.asked ? usualWords(i.asked, dow) : now, no = usualWords(i.declined, dow)
    if (!i.asks) return { dow, words: want, status: null, note: null }
    if (want !== now) return { dow, words: want, status: 'waiting', note: `Until your manager says yes: ${say(now)}.` }
    if (!i.asked && i.declined.length && no !== now) return { dow, words: now, status: 'declined', note: `You asked: ${say(no)}. Your manager said no.` }
    return { dow, words: now, status: now === null ? null : 'approved', note: null }
  })
}

const day = (naive: string) => new Date(naive.slice(0, 10) + 'T12:00:00Z').toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
/** The person's own published shifts still ahead that the new entries land on, in words. */
export function shiftsHit(rows: AvailabilityRow[], mine: Array<{ start_time: string; end_time: string; declined_at?: string | null }>, nowWall: string): string[] {
  return mine.filter(s => !s.declined_at && s.start_time.slice(0, 16) > nowWall.slice(0, 16) && rows.some(r => clashesWithAvailability(r, s.start_time, s.end_time))).map(s => `${day(s.start_time)} ${s.start_time.slice(11, 16)}–${s.end_time.slice(11, 16)}`)
}
