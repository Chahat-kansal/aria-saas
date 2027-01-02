/**
 * M282 / MB8 — "is it in stock?" and "is a table free?", answered once. The website chat, the phone, the kiosk and the shop's own pages all say what these say.
 * Written by code from the shop's records; a model never answers either. PURE: the reads are in answers-store.ts.
 * Nobody outside the shop is given a count. What they get is in, out or ask, with how recently it was checked.
 */
import { addDaysYmd, toAESTWallClock } from '@/lib/date-au'
import { formatAuTime } from '@/lib/trading-hours'

// ── stock ──
/** When somebody last counted it, and when the till last sold one. null = not in the last while, or never. */
export interface StockProof { counted: string | null; sold: string | null }
export type StockState = 'in' | 'out' | 'ask'
export interface StockAnswer { state: StockState; /** For a list, after the item's name. */ short: string; /** A sentence for a page. */ says: string }
/** Counted or sold inside this many days: the record can be trusted. */
export const FRESH_DAYS = 14, NEARLY_GONE = 3
export const ASK_SHOP = 'Ask the shop if it is in stock.'
const MONTH = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'], DAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const ymdOf = (iso: string, tz: string | null | undefined) => toAESTWallClock(iso, tz).toISOString().slice(0, 10)
export const dayWords = (ymd: string): string => `${Number(ymd.slice(8))} ${MONTH[Number(ymd.slice(5, 7)) - 1]}`
const when = (iso: string, now: Date, tz: string | null | undefined) => { const d = ymdOf(iso, tz), t = ymdOf(now.toISOString(), tz); return d === t ? 'today' : d === addDaysYmd(t, -1) ? 'yesterday' : 'on ' + dayWords(d) }

/** `proof` undefined = this caller did not look; null = it looked and could not read it. */
export function stockAnswer(i: { soldOut?: boolean; /** null = not counted here, or not known. */ stock: number | null | undefined; proof?: StockProof | null }, now = new Date(), tz?: string | null): StockAnswer {
  if (i.soldOut) return { state: 'out', short: 'sold out', says: 'Sold out.' }
  if (i.stock === null || i.stock === undefined || !Number.isFinite(Number(i.stock))) return { state: 'ask', short: 'ask the shop if it is in stock', says: ASK_SHOP }
  if (Number(i.stock) <= 0) return { state: 'out', short: 'out of stock', says: 'Out of stock by our records.' }
  if (i.proof === undefined) return { state: 'in', short: 'in stock', says: 'In stock.' }
  const old = now.getTime() - FRESH_DAYS * 864e5, fresh = (s: string | null | undefined) => (s && Date.parse(s) >= old ? s : null), counted = fresh(i.proof?.counted), sold = fresh(i.proof?.sold)
  if (!counted && !sold) return { state: 'ask', short: 'our records say yes, but nobody has checked lately, so please ask the shop', says: 'Our records say we have it, but it has not been counted or sold lately. Ask the shop before you come in for it.' }
  // The newer of the two is how fresh the answer is.
  const how = counted && (!sold || Date.parse(counted) >= Date.parse(sold)) ? 'counted ' + when(counted, now, tz) : 'last sold ' + when(sold!, now, tz)
  return Number(i.stock) <= NEARLY_GONE ? { state: 'in', short: `in stock but nearly gone, ${how}`, says: `In stock but nearly gone, ${how}. Ask the shop before you come in for it.` } : { state: 'in', short: `in stock, ${how}`, says: `In stock, ${how}.` }
}

// ── tables ──
export interface TableTimes { open: boolean; times: Array<{ time: string; available: boolean }> }
export type TableAnswer = { state: 'free' | 'taken' | 'shut' | 'ask'; /** Other times that day, nearest first. */ near: string[]; says: string }
const mins = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5))
export const list = (a: string[], join = 'or') => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ` ${join} ` + a[a.length - 1])
export const dateWords = (ymd: string): string => `${DAY[new Date(ymd + 'T12:00:00Z').getUTCDay()]} ${dayWords(ymd)}`
/** `day` null = it could not be looked up. `time` null = "what is there that day?". */
export function tableAnswer(day: TableTimes | null, a: { date: string; time: string | null; party: number; what?: string }): TableAnswer {
  const on = dateWords(a.date), what = a.what ?? 'table', who = `for ${a.party}`
  if (!day) return { state: 'ask', near: [], says: `I could not check the ${what}s just now. Please ask the shop.` }
  if (!day.open) return { state: 'shut', near: [], says: `We are not taking bookings on ${on}. Is there another day?` }
  const free = day.times.filter(t => t.available).map(t => t.time)
  if (!free.length) return { state: 'taken', near: [], says: `There is no ${what} ${who} left on ${on}. Is there another day?` }
  if (!a.time) { const some = free.filter((_, i) => i % Math.max(1, Math.ceil(free.length / 4)) === 0).slice(0, 4); return { state: 'free', near: some, says: `On ${on} ${who}, there is ${list(some.map(formatAuTime), 'and')}. What time suits?` } }
  if (free.includes(a.time)) return { state: 'free', near: [], says: `There is a ${what} ${who} on ${on} at ${formatAuTime(a.time)}.` }
  const near = [...free].sort((x, y) => Math.abs(mins(x) - mins(a.time!)) - Math.abs(mins(y) - mins(a.time!))).slice(0, 3).sort()
  return { state: 'taken', near, says: `There is no ${what} ${who} at ${formatAuTime(a.time)} on ${on}. There is ${list(near.map(formatAuTime))}. Would one of those suit?` }
}
