/** MS-BOOK (M199) — the waitlist: who is waiting, in what order, and who has been offered a table. Pure. Nobody is ever told a waiting time: nobody knows it. */
export type WaitState = 'waiting' | 'sending' | 'offered' | 'accepted' | 'seated' | 'lapsed' | 'declined' | 'left'
export interface Waiter {
  id: string; kind: 'online' | 'door'; name: string; phone: string | null; party: number
  /** The day, and for a booking the time they want. */
  date: string; time: string | null; service_id: string | null
  joined_at: string
  /** They asked to be texted about this by joining. null = no number, so staff call their name. */
  consent_at: string | null
  state: WaitState
  offer: { at: string; until: string; table_id: string | null; booking_id: string | null; texted: boolean } | null
  /** A text to them did not go, so Aria does not try by itself again. */
  text_failed: boolean
  done_at: string | null
}
export interface WaitDoc { on: boolean; mode: 'ask' | 'auto'; minutes: number; list: Waiter[] }
export const MINUTES = [5, 10, 15, 30, 60]
export const MOST = 300
const LIVE: WaitState[] = ['waiting', 'sending', 'offered', 'accepted']
export const isLive = (w: Pick<Waiter, 'state'>) => LIVE.includes(w.state)
export function normaliseWait(raw: unknown): WaitDoc {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<WaitDoc>
  return { on: r.on === true, mode: r.mode === 'auto' ? 'auto' : 'ask', minutes: MINUTES.includes(Number(r.minutes)) ? Number(r.minutes) : 10, list: Array.isArray(r.list) ? r.list.filter(w => w && typeof w.id === 'string') : [] }
}
/** Names and numbers go two days after it is over, and the day after the day they wanted. */
export function tidyWait(d: WaitDoc, today: string, now: number): WaitDoc {
  return { ...d, list: d.list.filter(w => (w.done_at ? now - Date.parse(w.done_at) < 2 * 86_400_000 : w.date >= today || w.state === 'accepted')) }
}
/** The same line: the same day, and both at the door or both for a booking at that time. */
export const sameLine = (a: Waiter, b: Waiter) => a.kind === b.kind && a.date === b.date && (a.kind === 'door' || a.time === b.time)
export const inOrder = (list: Waiter[]) => [...list].sort((a, b) => a.joined_at.localeCompare(b.joined_at) || a.id.localeCompare(b.id))
/** 1 = next. Counts everyone still in line before them. null = no longer in line. */
export function placeIn(list: Waiter[], id: string): number | null {
  const me = list.find(w => w.id === id); if (!me || !['waiting', 'sending', 'offered'].includes(me.state)) return null
  return inOrder(list.filter(w => sameLine(w, me) && ['waiting', 'sending', 'offered'].includes(w.state))).findIndex(w => w.id === id) + 1
}
export interface Table { id: string; name: string | null; seats: number }
/** The smallest free table they fit at, that nobody else has been offered. */
export function tableForDoor(w: Waiter, free: Table[], list: Waiter[]): Table | null {
  const held = new Set(list.filter(x => x.kind === 'door' && x.id !== w.id && ['sending', 'offered', 'accepted'].includes(x.state)).map(x => x.offer?.table_id))
  return [...free].filter(t => t.seats >= w.party && !held.has(t.id)).sort((a, b) => a.seats - b.seats)[0] ?? null
}
export const clock = (t: string) => { const [h, m] = t.split(':').map(Number); return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h >= 12 ? 'pm' : 'am'}` }
export function offerText(shop: string, w: Waiter, until: string, link: string): string {
  const size = `${w.party} ${w.party === 1 ? 'person' : 'people'}`
  return w.kind === 'door' ? `${shop}: your table for ${size} is ready. Tell us by ${until} that you are coming: ${link}` : `${shop}: a table for ${size} is free on ${shortDay(w.date)} at ${clock(w.time ?? '00:00')}. It is yours if you say yes by ${until}: ${link}`
}
export const shortDay = (ymd: string) => new Date(ymd + 'T12:00:00Z').toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
/** Aria by itself does not text anyone about another day in the night. */
export const quietAt = (minuteOfDay: number, sameDay: boolean) => !sameDay && (minuteOfDay < 8 * 60 || minuteOfDay >= 21 * 60)
