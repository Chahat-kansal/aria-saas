/** ARIA-PHONE-2 — the one line an app says without being opened. Only what was really read: nothing to say is null, never a guess. */
import type { OwnerDecision } from '@/lib/owner-app/decisions'
import type { PhoneActions, TileData } from '@/lib/owner-app/phone-data'
import { HOME_APPS } from './apps'

/** A decision as one plain line: no stars or hashes from the text it was made from, and a name for one that came without. */
export const plain = (s: string | null | undefined) => (s ?? '').replace(/\*\*|__|`|^\s*#+\s*/gm, '').replace(/\s+/g, ' ').trim()
export function readable(d: OwnerDecision): OwnerDecision {
  const sub = plain(d.subtitle), why = plain(d.aria_reason), title = plain(d.title)
  if (title) return { ...d, title, subtitle: sub || null }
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
export const quickApprove = (d: OwnerDecision) => !d.requires_stepup && d.amount_cents == null && d.kind !== 'security_new_sign_in' && d.domain !== 'money'
