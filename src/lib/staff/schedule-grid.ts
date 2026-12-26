/**
 * TEAM-7 — the week by person as a grid of cells: what a chip says in the room it has, what a cell is (free, can't work, leave), the counts on the
 * strip under it, and the short words of the tool row. Pure and client-safe: it draws nothing.
 */
import { addDays, cantWork, clock, minuteOf, timesOf, type DayNeed, type LineShift } from './dayline'
import type { DayLineData } from './dayline-load'

/** Heights and widths of the laptop week, in one place so the page, the grid and the test agree. */
export const GRID = { bar: 44, head: 28, compact: 26, roomy: 44, strip: 32, name: 132, /** A day is never narrower than this, so a chip always has room for its times. All seven fit at 1366 with the app's menu open. */ day: 101, /** Kept clear on the right for the app's two round buttons; the usual shifts stand above them. */ rail: 78 } as const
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

/** What one open shift takes in the open row: its times in bold as drawn there, a thin edge, and a small number when somebody has asked for it. */
export const openWidth = (o: { start_time: string; end_time: string; asked: number }) => Math.ceil(chipTimes(o)[1].length * 6.5) + 7 + (o.asked ? 8 + 7 * String(o.asked).length : 0)
/** And the "+N". */
export const openMore = (n: number) => String(n).length * 7 + 17
/** How many of a day's open shifts can be read in a cell this wide, one line high. The rest are behind a "+N" that is given its room first. */
export function openFit(day: Array<{ start_time: string; end_time: string; asked: number }>, room: number): number {
  const wide = day.map(openWidth), took = (n: number) => wide.slice(0, n).reduce((t, w) => t + w + 2, -2)
  if (took(day.length) <= room) return day.length
  let n = day.length - 1; while (n > 0 && took(n) + 2 + openMore(day.length - n) > room) n--
  return n
}
/** The words for a bar on the phone's day: on it when the whole of them fits, else beside it, else without the last part (`more`), which the row says as "to fix" too, else in the `short` form. All in px. */
export function barWords(i: { left: number; width: number; track: number; time: string; more: string; short: string; size: (t: string) => number }): { text: string; at: 'on' | 'after' | 'before' } {
  const after = i.track - i.left - i.width - 7, before = i.left - 7
  for (const text of [i.time + i.more, i.time, i.short]) {
    const w = i.size(text)
    if (w <= i.width - 12) return { text, at: 'on' }
    if (w <= after) return { text, at: 'after' }
    if (w <= before) return { text, at: 'before' }
  }
  return { text: i.short, at: after >= before ? 'after' : 'before' }
}

/** What one person's day is before any shift is on it. Leave and "can't work" are kept apart, because a day can be both. null = no such thing that day. */
export interface CellState { leave: { word: string; asked: boolean; /** Only some hours. */ part: boolean } | null; cant: { /** In the cell, short: what they can do. */ word: string; /** In full, as they said it: "Can’t work from 5 pm". Shown on hover, read out, and written on the phone. */ full: string; whole: boolean } | null }
const hm = (m: number) => { const h = Math.floor(m / 60) % 24, r = m % 60; return `${h % 12 || 12}${r ? ':' + String(r).padStart(2, '0') : ''}${h < 12 ? 'a' : 'p'}` }
/** Part of a day someone can't work, said as what they can: "From 3:30 pm", "Until 3 pm"; a hole in the middle is "Not 9 am-12 pm". */
const partWord = (spans: Array<{ from: number; to: number }>) => { const [c] = spans; return spans.length === 1 && c.from <= 0 ? `From ${clock(c.to)}` : spans.length === 1 && c.to >= 1439 ? `Until ${clock(c.from)}` : `Not ${spans.map(x => `${clock(x.from)}-${clock(x.to)}`).join(', ')}` }
const cantSay = (spans: Array<{ from: number; to: number }>) => `Can’t work ${spans.map(x => (x.from <= 0 ? `until ${clock(x.to)}` : x.to >= 1439 ? `from ${clock(x.from)}` : `${clock(x.from)} to ${clock(x.to)}`)).join(' or ')}`
export function cellState(staffId: string, day: string, away: DayLineData['away'], unavailable: DayLineData['check']['unavailable']): CellState {
  const mine = away.filter(a => a.staff_id === staffId && day >= a.from && day <= a.to), off = mine.filter(a => !a.part).sort((a, b) => Number(a.asked) - Number(b.asked))[0], bit = mine.filter(a => a.part && day === a.from)[0]
  const spans = cantWork(unavailable, staffId, day), whole = spans.some(c => c.from <= 0 && c.to >= 1440)
  return {
    leave: off ? { word: off.asked ? 'Asked for leave' : off.word === 'Away sick' ? 'Sick leave' : 'Leave', asked: off.asked, part: false }
      : bit?.part ? { word: `${bit.asked ? 'Asked leave' : 'Leave'} ${hm(minuteOf(day, `${day}T${bit.part.from}`))}-${hm(minuteOf(day, `${day}T${bit.part.to}`))}`, asked: bit.asked, part: true } : null,
    cant: whole ? { word: 'Can’t work', full: 'Can’t work', whole: true } : spans.length ? { word: partWord(spans), full: cantSay(spans), whole: false } : null,
  }
}
export const FREE: CellState = { leave: null, cant: null }

/** A problem in one short word, for the mark on a chip. The check's own sentence is read out and shown on hover. */
export const RULE_WORD: Record<string, string> = { rest: 'Rest', min_shift: 'Short', day_hours: 'Long day', week_hours: 'Overtime', meal_break: 'Break', on_leave: 'Leave', certificate: 'Expired', training: 'Training', short_notice: 'Notice', two_places: 'Clash', break_time: 'Break' }
/** The days between two cells of one row, either way round. */
export const daysBetween = (days: string[], a: string, b: string): string[] => { const i = days.indexOf(a), j = days.indexOf(b); return i < 0 || j < 0 ? [] : days.slice(Math.min(i, j), Math.max(i, j) + 1) }
/** The area a person is mostly in, from the shifts on screen: where a new shift for them goes unless another is picked. null = not known. */
export function usualArea(staffId: string, shifts: Array<{ staff_member_id: string; area_id?: string | null }>): string | null {
  const n = new Map<string, number>(); for (const s of shifts) if (s.staff_member_id === staffId && s.area_id) n.set(s.area_id, (n.get(s.area_id) ?? 0) + 1)
  return [...n].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null
}

/** The public holiday a day is, when the day line says so. Its sentence starts with the name ("Christmas Day. Aria does not know…"). */
export function holidayOf(n: DayNeed | undefined): string | null {
  const t = n?.closed; if (!t || /^(Your opening hours|No opening hours)/.test(t)) return null
  const name = t.split('.')[0].trim(); return name && name.length <= 40 ? name : null
}

export interface StripCounts { open: number; /** null = some, but how many is not known here. */ unseen: number | null; bad: number; leave: number; /** null = what each hour needs is still being worked out. */ short: number | null }
/** The counts on the strip under the week. `unseen` is what staff cannot see as it is now. */
export function stripCounts(i: { week: string; shifts: Array<{ id: string }>; open: DayLineData['open']; away: DayLineData['away']; breaches: Array<{ shift_id: string | null; staff_member_id: string | null }>; shortStretches: number | null; published: boolean; waiting: boolean; dirty: boolean }): StripCounts {
  const end = addDays(i.week, 6)
  return {
    open: i.open.filter(o => o.start.slice(0, 10) >= i.week && o.start.slice(0, 10) <= end).length,
    unseen: !i.published ? i.shifts.length : i.waiting || i.dirty ? null : 0,
    bad: i.breaches.length,
    leave: new Set(i.away.filter(a => !a.asked && a.from <= end && a.to >= i.week).map(a => a.staff_id)).size,
    short: i.shortStretches,
  }
}

/** "21 to 27 Dec", "29 Dec to 4 Jan", "Fri 25 Dec" for one day. */
export function rangeWords(from: string, to: string): string {
  const say = (ymd: string, o: Intl.DateTimeFormatOptions) => new Date(ymd + 'T12:00:00Z').toLocaleDateString('en-AU', { ...o, timeZone: 'UTC' }).replace(',', '')
  return from === to ? say(from, { weekday: 'short', day: 'numeric', month: 'short' }) : `${say(from, { day: 'numeric', ...(from.slice(0, 7) !== to.slice(0, 7) ? { month: 'short' } : {}) })} to ${say(to, { day: 'numeric', month: 'short' })}`
}
export const weekWords = (monday: string): string => rangeWords(monday, addDays(monday, 6))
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

/** How far to scroll so a chip can be seen and pressed: clear of the pinned day row and name column. Zero when it already is. */
export function intoSight(b: { top: number; bottom: number; left: number; right: number }, box: { w: number; h: number; /** The pinned day row and name column. */ head: number; side: number }): { x: number; y: number } {
  const under = b.top - box.head - 4, past = b.left - box.side - 4
  return { y: under < 0 ? under : b.bottom > box.h - 4 ? Math.min(under, b.top - box.h / 2) : 0, x: past < 0 ? past : b.right > box.w - 6 ? Math.min(past, b.right - box.w + 20) : 0 }
}
