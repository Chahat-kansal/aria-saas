/** ARIA-PHONE-2 — the one line an app says without being opened. Only what was really read: nothing to say is null, never a guess. */
import type { OwnerDecision } from '@/lib/owner-app/decisions'
import type { PhoneActions, TileData } from '@/lib/owner-app/phone-data'
import { INFORMATIONAL_KINDS } from '@/lib/decisions/informational'
import { needsSignIn } from '@/lib/decisions/link-rule'
import { daySpan, spanAt, type HoursRow } from '@/lib/trading-hours'
import { HOME_APPS } from './apps'

/** A decision as one plain line: no stars or hashes from the text it was made from, and a name for one that came without. */
export const plain = (s: string | null | undefined) => (s ?? '').replace(/\*\*|__|`|^\s*#+\s*/gm, '').replace(/\s+/g, ' ').trim()
export function readable(d: OwnerDecision): OwnerDecision {
  const sub = plain(d.subtitle), why = plain(d.aria_reason), title = plain(d.title)
  if (title) return { ...d, title, subtitle: sub || null }
  // some were saved with nothing but what kind of thing they are
  const kind = d.payload?.intervention_type, called = typeof kind === 'string' ? kind.replace(/_/g, ' ').trim() : ''
  if (!sub && !why && called) return { ...d, title: called[0].toUpperCase() + called.slice(1), subtitle: null }
  const from = sub || why, cut = from.length > 70 ? from.slice(0, 70).replace(/\s+\S*$/, '') + '…' : from
  return { ...d, title: cut || null, subtitle: sub && sub !== cut ? sub : null }
}
export interface Facts { sales: number | null; tile: TileData | null; acts: PhoneActions | null; onShift: string[] | null; waiting: OwnerDecision[]; working: string | null }
const money = (n: number) => '$' + Math.round(Number(n) || 0).toLocaleString('en-AU')
const first = (n: string) => n.trim().split(/\s+/)[0]
export const versus = (t: TileData | null) => {
  if (!t || t.vs_typical_pct === null || t.typical_by_now === null) return null
  const n = Math.round(t.vs_typical_pct)
  return n === 0 ? 'Same as a usual ' + t.weekday : Math.abs(n) + '% ' + (n > 0 ? 'above' : 'below') + ' a usual ' + t.weekday
}
/** "today", "tomorrow" or the day. `today` is the shop's own date, as YYYY-MM-DD. */
export function dueWord(date: string, today: string): string {
  const d = Math.round((Date.parse(date.slice(0, 10)) - Date.parse(today)) / 86_400_000)
  if (d === 0) return 'today'
  if (d === 1) return 'tomorrow'
  return (d < 0 ? 'since ' : 'on ') + new Date(date.slice(0, 10) + 'T00:00:00Z').toLocaleDateString('en-AU', { weekday: 'long', timeZone: 'UTC' })
}
export function liveLine(id: string, f: Facts, today: string): string | null {
  const domain = HOME_APPS.find(a => a.id === id)?.domain, mine = domain ? f.waiting.filter(d => d.domain === domain) : []
  const late = f.acts?.late_staff[0], due = f.acts?.deliveries[0]
  if (id === 'team' && late) return first(late.name) + ' is ' + late.minutes_late + ' min late' + (f.acts!.late_staff.length > 1 ? ', and ' + (f.acts!.late_staff.length - 1) + ' more' : '')
  if (mine.length) return mine[0].title ?? mine.length + ' waiting for you'
  if (id === 'team' && f.onShift) return f.onShift.length ? f.onShift.length + ' on shift' : 'Nobody has clocked in'
  if (id === 'stock' && due) return due.supplier + ' due ' + dueWord(due.expected_date, today)
  if (id === 'money' || id === 'today') return versus(f.tile) ?? (f.sales !== null ? money(f.sales) + ' so far today' : null)
  if (id === 'till') return f.sales !== null ? money(f.sales) + ' so far today' : null
  if (id === 'aria') return f.working ? 'Working on ' + f.working : f.waiting.length ? f.waiting.length + ' waiting for you' : null
  return null
}
/** What is coming, soonest first: people who are late now, then meetings, then deliveries. */
export interface Next { key: string; title: string; when: string; kind: 'late' | 'meeting' | 'delivery'; href?: string }
export function comingUp(a: PhoneActions | null, today: string): Next[] {
  if (!a) return []
  return [
    ...a.late_staff.map((l): Next => ({ key: 'l' + l.staff_member_id, title: l.name, when: l.minutes_late + ' min late for ' + l.shift_start_local, kind: 'late', href: l.sms_href ?? undefined })),
    ...a.meetings.map((m): Next => ({ key: 'm' + m.application_id, title: m.name, when: (m.kind === 'trial' ? 'Trial shift, ' : 'Interview, ') + m.when, kind: 'meeting' })),
    ...a.deliveries.map((d): Next => ({ key: 'd' + d.purchase_order_id, title: d.supplier, when: 'Delivery ' + dueWord(d.expected_date, today), kind: 'delivery' })),
  ]
}
/** Only small things can be approved from the list: no money, no PIN, and never a sign-in warning. */
export const quickApprove = (d: OwnerDecision) => !d.requires_stepup && d.amount_cents == null && !(d.kind ?? '').startsWith('security_') && d.domain !== 'money'
/** And only some of those with one tap: the same rule as answering by a link or a text (M188). Anything Aria carries out on a yes is opened, or pushed aside first. */
export const oneTap = (d: OwnerDecision) => quickApprove(d) && !needsSignIn({ ...d, description: d.subtitle, action_data: d.payload })
/** Something Aria saw and nobody has to answer. Never money, a PIN, a sign-in or anything the law asks for, whatever kind it says it is. */
export const isNews = (d: OwnerDecision) => INFORMATIONAL_KINDS.has(d.kind ?? '') && quickApprove(d) && d.domain !== 'compliance'

/** The same question asked again and again is one thing to answer. `all` is newest first and `d` is the newest. */
export interface Pile { key: string; d: OwnerDecision; all: OwnerDecision[] }
/** What makes two items the same question. A countdown ("in 3 days") does not make a new one; a different due date does. Money and PINs must match word for word and dollar for dollar, and every sign-in is its own. */
function sameAs(d: OwnerDecision): string {
  const kind = d.kind ?? '', title = (d.title ?? '').toLowerCase()
  if (!title || kind.startsWith('security_')) return d.id
  if (!quickApprove(d)) return [kind, d.domain, title, d.amount_cents, d.subtitle].join('|')
  return [kind, d.domain, title.replace(/\b\d+ (day|hour|week)s?\b/g, '#'), ((d.subtitle ?? '').match(/\d{4}-\d\d-\d\d/g) ?? []).join()].join('|')
}
export function piles(list: OwnerDecision[]): Pile[] {
  const by = new Map<string, OwnerDecision[]>()
  for (const d of list) { const k = sameAs(d), l = by.get(k); if (l) l.push(d); else by.set(k, [d]) }
  return [...by].map(([key, all]) => { const s = [...all].sort((a, b) => String(b.created_at ?? '').localeCompare(String(a.created_at ?? ''))); return { key, d: s[0], all: s } })
}
/** What is waiting, in the three ways the phone shows it. */
export function sortWaiting(list: OwnerDecision[], later: Record<string, number>, hidden: string[], now: number) {
  const off = new Set(hidden), put = (d: OwnerDecision) => (later[d.id] ?? 0) > now
  return { ask: piles(list.filter(d => !put(d) && !off.has(d.id) && !isNews(d))), news: piles(list.filter(d => !put(d) && !off.has(d.id) && isNews(d))), later: piles(list.filter(put)), hidden: list.filter(d => !put(d) && off.has(d.id)) }
}
/** What an item says under its name: not the name again, and dates the way people write them. */
export function under(d: OwnerDecision): string {
  const s = d.subtitle ?? '', t = d.title ?? '', rest = t && s.toLowerCase().startsWith(t.toLowerCase()) ? s.slice(t.length).replace(/^[\s.,:;-]+/, '') : s
  return rest.replace(/\(?\b(\d{4}-\d\d-\d\d)\b\)?/g, (all, x: string) => (Number.isNaN(Date.parse(x)) ? all : new Date(x + 'T00:00:00Z').toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })))
}
const dot = (s: string) => (/[.!?…]$/.test(s) ? s : s + '.')
export const asked = (p: Pile) => [under(p.d), p.all.length > 1 ? 'Asked ' + p.all.length + ' times' : null].filter((s): s is string => !!s).map((s, _, l) => (l.length > 1 ? dot(s) : s)).join(' ')

/* ── takings ── */
/** In dollars, for the sales card. Nothing to compare with is null. */
export const ahead = (t: TileData | null) => {
  if (!t || t.typical_by_now === null) return null
  const n = Math.round(t.takings - t.typical_by_now)
  return n === 0 ? 'Same as a usual ' + t.weekday : money(Math.abs(n)) + (n > 0 ? ' ahead of' : ' behind') + ' a usual ' + t.weekday
}
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
/** The last seven days, today last. `today` is the shop's own date. */
export function week(days: number[], today: string): { total: number; bars: Bar[]; line: string } {
  const at = (i: number) => DAYS[new Date(Date.parse(today) - (days.length - 1 - i) * 86_400_000).getUTCDay()], top = Math.max(...days), best = days.indexOf(top)
  return { total: days.reduce((a, b) => a + b, 0), bars: days.map((value, i) => ({ value, label: at(i)[0], say: at(i), now: i === days.length - 1 })), line: top <= 0 ? 'No sales in the last 7 days' : days.filter(d => d === top).length > 1 ? 'Last 7 days' : 'Last 7 days, best ' + (best === days.length - 1 ? 'today' : 'on ' + at(best)) }
}
export interface Bar { value: number; label: string; say: string; now: boolean }
const hour12 = (h: number) => (h % 12 || 12) + (h < 12 ? ' am' : ' pm')
/** Today by the shop's clock, from opening (or the first sale, if that was earlier) until now. No sales and no hours to go by is an empty list. */
export function hours(by: Record<string, number>, opens: number | null, hour: number): Bar[] {
  const sold = Object.keys(by).map(Number).filter(h => by[h] > 0), from = Math.min(...sold, opens !== null && opens <= hour ? opens : 24)
  if (from > 23) return []
  const to = Math.max(from, hour, ...sold)
  return Array.from({ length: to - from + 1 }, (_, i) => ({ value: by[from + i] ?? 0, label: String((from + i) % 12 || 12), say: hour12(from + i), now: from + i === hour }))
}
const clock12 = (m: number) => { const t = m % 1440, h = Math.floor(t / 60); return (h % 12 || 12) + ':' + String(t % 60).padStart(2, '0') }
/** "Open since 7:00", from the opening hours the owner saved. null = none are saved for today. */
export function openWords(rows: HoursRow[], dow: number, minute: number): string | null {
  const on = spanAt(rows, dow, minute)
  if (on) return 'Open since ' + clock12(on.span.open)
  const row = rows.find(r => Number(r.day_of_week) === dow), span = daySpan(row)
  if (row?.is_closed) return 'Closed today'
  if (!span) return null
  return minute < span.open ? 'Opens at ' + clock12(span.open) : 'Closed at ' + clock12(span.close)
}
