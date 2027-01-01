/**
 * M267 — where a scheduled report goes besides email, and what happened to each one. Pure and client-safe; deliveries-store.ts reads and writes.
 *
 * One line per report, day, way and person. The line is made BEFORE anything is sent, by compare-and-swap, so two runs cannot both send: the second
 * finds it there. A line left at "sending" is a run that was cut off: it may or may not have gone, so it says so and nobody sends it again but a person.
 */
export type Way = 'email' | 'push' | 'sms'
export type State = 'sending' | 'sent' | 'arrived' | 'failed'
export interface Delivery {
  id: string; report_id: string; label: string; /** The day it was for, YYYY-MM-DD. */ day: string; way: Way; /** An address, a mobile, or "Your phones". */ to: string
  state: State; at: string; /** In words the owner can use. */ note: string | null; /** The sender's own number for it, to ask later whether it arrived. */ ref: string | null; checked_at: string | null
  /** 1 = the schedule's own; 2 and up = sent again by a person. */ go: number
  /** Made by another job (a deliverable, a staff report): it is listed here, and sent again from where it was made. */
  elsewhere?: boolean
}
export interface Extra { push: boolean; sms: Array<{ name: string; phone: string }> }
/** Off until somebody picks it. */
export const NO_EXTRA: Extra = { push: false, sms: [] }
export const MOST_TEXTS = 5, KEPT = 240, LINK_DAYS = 14
export const WAY_WORDS: Record<Way, string> = { email: 'Email', push: 'Phone alert', sms: 'Text' }

const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
export const normaliseDeliveries = (raw: unknown): { items: Delivery[] } => ({ items: arr((raw as { items?: unknown } | null)?.items).filter((x): x is Delivery => !!x && typeof x === 'object' && typeof (x as Delivery).id === 'string' && typeof (x as Delivery).report_id === 'string') })
export function normaliseExtras(raw: unknown): { reports: Record<string, Extra> } {
  const r = (raw as { reports?: unknown } | null)?.reports
  return { reports: Object.fromEntries(Object.entries(r && typeof r === 'object' ? r as Record<string, Partial<Extra> | null> : {}).map(([k, v]) => [k, { push: v?.push === true, sms: arr(v?.sms).filter((s): s is { name: string; phone: string } => !!s && typeof (s as { phone?: unknown }).phone === 'string').slice(0, MOST_TEXTS) }])) }
}
export const keyOf = (d: Pick<Delivery, 'report_id' | 'day' | 'way' | 'to' | 'go'>) => [d.report_id, d.day, d.way, d.to.toLowerCase(), d.go].join('|')
/** The list with this one on it, or null when it is there already: somebody else is sending it, or has. */
export function claimed(items: Delivery[], d: Delivery): Delivery[] | null { const k = keyOf(d); return items.some(x => keyOf(x) === k) ? null : [d, ...items].slice(0, KEPT) }
/** Only a line nobody has settled is changed; an "arrived" is never turned back into "sent". */
export const settled = (items: Delivery[], id: string, next: Partial<Pick<Delivery, 'state' | 'note' | 'ref' | 'checked_at'>>): Delivery[] => items.map(x => (x.id === id && !(x.state === 'arrived' && next.state === 'sent') ? { ...x, ...next } : x))

const CUT_OFF_MS = 15 * 60_000
/** What the screen says. Never "arrived" unless the sender said so. */
export function stateWords(d: Delivery, now: number): { words: string; tone: 'good' | 'bad' | 'plain' } {
  if (d.state === 'arrived') return { words: 'Arrived', tone: 'good' }
  if (d.state === 'failed') return { words: 'Failed' + (d.note ? `: ${d.note}` : ''), tone: 'bad' }
  if (d.state === 'sending') return now - Date.parse(d.at) > CUT_OFF_MS ? { words: 'Cut off while sending. It may have gone.', tone: 'bad' } : { words: 'Sending', tone: 'plain' }
  return { words: 'Sent' + (d.note ? `. ${d.note}` : d.way === 'push' ? '' : '. Not known yet whether it arrived.'), tone: 'plain' }
}
/** A text is short, names the shop, holds no figure and one link. */
export const textFor = (shop: string, label: string, url: string) => `${shop.slice(0, 30)}: your report "${label.slice(0, 40)}" is ready. ${url}`
/** The sender's reply, in words. Its own codes never reach the screen. */
export function whyFailed(error: string | null | undefined): string {
  const e = String(error ?? '').toLowerCase()
  if (/not configured|not set|credentials/.test(e)) return 'this way of sending is not connected yet'
  if (/unusable_phone|invalid_recipient/.test(e)) return 'that is not a mobile number it can go to'
  if (/insufficient|credit/.test(e)) return 'the text account has run out of credit'
  if (/suppress/.test(e)) return 'that person has asked for no messages'
  if (/bounce/.test(e)) return 'the address sent it back'
  if (/timeout|abort|fetch/.test(e)) return 'the sender could not be reached'
  return 'the sender refused it'
}
/** What the senders say later. null = nothing new. */
export function emailEvent(ev: unknown): Pick<Delivery, 'state' | 'note'> | null { const e = String(ev ?? ''); return ['delivered', 'opened', 'clicked'].includes(e) ? { state: 'arrived', note: null } : ['bounced', 'failed', 'suppressed', 'canceled'].includes(e) ? { state: 'failed', note: whyFailed(e) } : null }
export function textReceipt(r: unknown): Pick<Delivery, 'state' | 'note'> | null {
  const d = r as { status_text?: unknown; error_code?: unknown } | null
  if (d?.error_code) return { state: 'failed', note: 'the phone company could not deliver it' }
  return /^success/i.test(String(d?.status_text ?? '')) ? { state: 'arrived', note: null } : null
}
