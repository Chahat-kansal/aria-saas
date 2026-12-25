/**
 * TEAM-7 — the week by person as a grid of cells: what a chip says in the room it has, what a cell is (free, can't work, leave), the counts on the
 * strip under it, and the short words of the tool row. Pure and client-safe: it draws nothing.
 */
import { addDays, cantWork, minuteOf, timesOf, type DayNeed, type LineShift } from './dayline'
import type { DayLineData } from './dayline-load'

/** Heights and widths of the laptop week, in one place so the page, the grid and the test agree. */
export const GRID = { bar: 44, head: 28, compact: 26, roomy: 44, strip: 32, name: 140, /** A day is never narrower than this, so a chip always has room for its times. */ day: 124 } as const
/** How many people rows fit in a roster area of this height, with the open-shifts row drawn. */
export const rowsThatFit = (areaHeight: number, rowHeight: number) => Math.max(0, Math.floor((areaHeight - GRID.bar - GRID.head - GRID.strip - rowHeight) / rowHeight))

export const initials = (name: string) => { const w = name.trim().split(/\s+/).filter(Boolean); return ((w[0]?.[0] ?? '') + (w.length > 1 ? w[w.length - 1][0] : '')).toUpperCase() }

const part = (t: string) => { const h = Number(t.slice(11, 13)), m = t.slice(14, 16); return { h: String(h % 12 || 12) + (m === '00' ? '' : ':' + m), pm: h >= 12 } }
/**
 * The times of a shift, longest first: "7 am to 4 pm", then "7-4". The short one drops am and pm only for the ordinary day shape (starts in the
 * morning, ends after noon). Anything else, like a night fill shift, keeps a letter on each end ("9p-5a"), because "9-5" would be read as the day.
 */
export function chipTimes(s: Pick<LineShift, 'start_time' | 'end_time'>): [string, string] {
  const a = part(s.start_time), z = part(s.end_time), day = !a.pm && z.pm && s.end_time.slice(0, 10) === s.start_time.slice(0, 10)
  return [timesOf(s), day ? `${a.h}-${z.h}` : `${a.h}${a.pm ? 'p' : 'a'}-${z.h}${z.pm ? 'p' : 'a'}`]
}
/** Room a word takes in bold at this size, a little generous so nothing is ever cut. */
export const wordWidth = (t: string, size = 12) => t.length * size * .58 + 2
/** What a chip of this inner width says: the longest times that fit, then the area or job if there is still room beside them. */
export function chipWords(s: Pick<LineShift, 'start_time' | 'end_time'>, width: number, extra: string | null, size = 12): { time: string; extra: string | null } {
  const [long, short] = chipTimes(s), time = wordWidth(long, size) <= width ? long : short
  return { time, extra: extra && wordWidth(time, size) + 6 + wordWidth(extra, size) <= width ? extra : null }
}

export type CellState = { kind: 'leave'; word: string; asked: boolean } | { kind: 'cant'; word: string } | { kind: 'part'; word: string } | { kind: 'free' }
const hm = (m: number) => { const h = Math.floor(m / 60) % 24, r = m % 60; return `${h % 12 || 12}${r ? ':' + String(r).padStart(2, '0') : ''}${h < 12 ? 'a' : 'p'}` }
/** What one person's day is before any shift is on it. Whole-day leave wins, then a whole day they can't work, then part of a day. */
export function cellState(staffId: string, day: string, away: DayLineData['away'], unavailable: DayLineData['check']['unavailable']): CellState {
  const off = away.filter(a => a.staff_id === staffId && day >= a.from && day <= a.to && !a.part).sort((a, b) => Number(a.asked) - Number(b.asked))[0]
  if (off) return { kind: 'leave', word: off.asked ? 'Asked off' : off.word === 'Away sick' ? 'Sick' : 'Leave', asked: off.asked }
  const cant = cantWork(unavailable, staffId, day)
  if (cant.some(c => c.from <= 0 && c.to >= 1440)) return { kind: 'cant', word: 'Can’t work' }
  const bit = away.find(a => a.staff_id === staffId && day === a.from && a.part)
  if (bit?.part) return { kind: 'part', word: `${bit.asked ? 'Asked off' : 'Leave'} ${hm(minuteOf(day, `${day}T${bit.part.from}`))}-${hm(minuteOf(day, `${day}T${bit.part.to}`))}` }
  if (cant.length) return { kind: 'part', word: `Not ${cant.map(c => `${hm(c.from)}-${hm(c.to)}`).join(', ')}` }
  return { kind: 'free' }
}

/** The public holiday a day is, when the day line says so. Its sentence starts with the name ("Christmas Day. Aria does not know…"). */
export function holidayOf(n: DayNeed | undefined): string | null {
  const t = n?.closed; if (!t || /^(Your opening hours|No opening hours)/.test(t)) return null
  const name = t.split('.')[0].trim(); return name && name.length <= 40 ? name : null
}

export interface StripCounts { open: number; /** null = some, but how many is not known here. */ unseen: number | null; bad: number; leave: number; short: number }
/** The counts on the strip under the week. `unseen` is what staff cannot see as it is now. */
export function stripCounts(i: { week: string; shifts: Array<{ id: string }>; open: DayLineData['open']; away: DayLineData['away']; breaches: Array<{ shift_id: string | null; staff_member_id: string | null }>; shortStretches: number; published: boolean; waiting: boolean; dirty: boolean }): StripCounts {
  const end = addDays(i.week, 6)
  return {
    open: i.open.filter(o => o.start.slice(0, 10) >= i.week && o.start.slice(0, 10) <= end).length,
    unseen: !i.published ? i.shifts.length : i.waiting || i.dirty ? null : 0,
    bad: i.breaches.length,
    leave: new Set(i.away.filter(a => !a.asked && a.from <= end && a.to >= i.week).map(a => a.staff_id)).size,
    short: i.shortStretches,
  }
}

/** "21 to 27 Dec", "29 Dec to 4 Jan". */
export function weekWords(monday: string): string {
  const day = (ymd: string, month: boolean) => new Date(ymd + 'T12:00:00Z').toLocaleDateString('en-AU', { day: 'numeric', ...(month ? { month: 'short' } : {}), timeZone: 'UTC' }), end = addDays(monday, 6)
  return `${day(monday, monday.slice(0, 7) !== end.slice(0, 7))} to ${day(end, true)}`
}
/** The one status button: what it says, and what a press does. Saving comes first, because nothing unsaved can be published safely by accident. */
export function statusOf(i: { dirty: boolean; published: boolean; waiting: boolean; saved: boolean; count: number; saving: boolean; publishing: boolean }): { label: string; does: 'save' | 'publish' | 'none'; said: string } {
  const said = (i.published ? (i.waiting ? 'Published. You have saved changes your staff can’t see yet. Publish to show them.' : 'Published. Your staff can see this week.') : i.saved ? 'Draft. Your staff can’t see this week yet.' : 'Draft. Nothing is saved for this week yet.') + (i.dirty ? ' You have changes that are not saved.' : '')
  if (i.saving) return { label: 'Saving…', does: 'none', said }
  if (i.publishing) return { label: 'Publishing…', does: 'none', said }
  if (i.dirty) return { label: 'Save draft', does: 'save', said }
  if (i.published && !i.waiting) return { label: 'All published', does: 'none', said }
  if (!i.count) return { label: 'Nothing to publish', does: 'none', said }
  return { label: i.published ? 'Publish changes' : `Publish ${i.count} ${i.count === 1 ? 'shift' : 'shifts'}`, does: 'publish', said }
}
