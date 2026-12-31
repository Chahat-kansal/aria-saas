/**
 * M224 / M222 — which items are alcohol, which are 18+, and the hours a shop's licence lets it sell alcohol.
 *
 * Pure and dependency-free: the till calls it with what it already holds (no request, so it works with no signal and adds
 * nothing to a sale), and the online order route calls the same function, so the two cannot disagree.
 *
 * NO HOURS SET = NOTHING CHANGES. Kept in businesses.enterprise_policies.alcohol_hours (no new column).
 */
export interface LicenceItem {
  name?: string | null; category?: string | null; alcohol_percentage?: number | string | null
  is_age_restricted?: boolean | null; age_restricted?: boolean | null
  pos_categories?: { name?: string | null } | Array<{ name?: string | null }> | null
}
const NOT_DRINK = /\b(tobacco|cigar(ette)?s?|vapes?|vaping|e-?liquid|nicotine|lighters?|smok(e|es|ing)|papers|knife|knives|lott(o|ery)|scratch|adult|fireworks?|paint|solvent)\b/i
const NO_ALCOHOL = /\b(non[- ]?alcoholic|alcohol[- ]?free|zero alcohol|no alcohol|mocktails?)|(?<![\d.])0(\.0)?\s?%/i
const DRINK_AISLE = /\b(beers?|wines?|spirits?|liquor|ciders?|alcohol|champagne|sparkling wine|whisk(e)?y|vodka|gin|rum|rtds?|cocktails?|liqueurs?)\b/i
const aisle = (p: LicenceItem) => [p.category, ...(Array.isArray(p.pos_categories) ? p.pos_categories : [p.pos_categories]).map(c => c?.name)].filter(Boolean).join(' ')

/** Its strength if somebody typed one; else ticked 18+ and not tobacco or the like; else on a shelf that sells drink. */
export function isAlcohol(p: LicenceItem): boolean {
  const pct = p.alcohol_percentage == null || p.alcohol_percentage === '' ? null : Number(p.alcohol_percentage)
  if (pct != null && Number.isFinite(pct) && pct > 0) return pct > 0.5
  const words = `${p.name ?? ''} ${aisle(p)}`
  if (NO_ALCOHOL.test(p.name ?? '')) return false
  if (p.is_age_restricted || p.age_restricted) return !NOT_DRINK.test(words)
  return DRINK_AISLE.test(aisle(p)) && !NOT_DRINK.test(words)
}
/** 18+ to buy: ticked so on the item, or alcohol whether or not anyone ticked it. */
export const is18Plus = (p: LicenceItem): boolean => !!p.is_age_restricted || !!p.age_restricted || isAlcohol(p)

// ── the hours ──
/** 'HH:MM' to 'HH:MM'. A close at or before the open is after midnight. null = no alcohol that day. */
export type Span = { open: string; close: string } | null
export interface AlcoholHours {
  /** Outside the hours the till: asks before it goes on, or does not go on. The owner chooses. */
  mode: 'warn' | 'stop'
  /** Sunday first. */
  days: Span[]
  /** Days that differ, by date (Good Friday, Anzac Day). */
  dates: Record<string, Span>
}
const HM = /^([01]\d|2[0-3]):[0-5]\d$/
const span = (v: unknown): Span | undefined => {
  if (v === null) return null
  const s = v as { open?: unknown; close?: unknown } | undefined
  return s && typeof s.open === 'string' && typeof s.close === 'string' && HM.test(s.open) && HM.test(s.close) ? { open: s.open, close: s.close } : undefined
}
/** Reads what was stored. Anything that is not a whole week of hours counts as no hours set. */
export function readAlcoholHours(policies: unknown): AlcoholHours | null {
  const raw = policies && typeof policies === 'object' ? (policies as { alcohol_hours?: unknown }).alcohol_hours : null
  const r = raw as { mode?: unknown; days?: unknown; dates?: unknown } | null | undefined
  if (!r || !Array.isArray(r.days) || r.days.length !== 7) return null
  const days = r.days.map(span)
  if (days.some(d => d === undefined) || days.every(d => d === null)) return null
  const dates: Record<string, Span> = {}
  if (r.dates && typeof r.dates === 'object') for (const [k, v] of Object.entries(r.dates)) { const s = span(v); if (/^\d{4}-\d{2}-\d{2}$/.test(k) && s !== undefined) dates[k] = s }
  return { mode: r.mode === 'stop' ? 'stop' : 'warn', days: days as Span[], dates }
}

const mins = (hm: string) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5))
export const clock = (hm: string): string => { const h = Number(hm.slice(0, 2)), m = hm.slice(3, 5); return hm === '00:00' ? 'midnight' : hm === '12:00' ? 'midday' : `${h % 12 || 12}${m === '00' ? '' : '.' + m} ${h < 12 ? 'am' : 'pm'}` }
const DAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const shift = (ymd: string, by: number) => new Date(Date.parse(ymd + 'T12:00:00Z') + by * 86400000).toISOString().slice(0, 10)
const dayOf = (ymd: string) => new Date(ymd + 'T12:00:00Z').getUTCDay()
/** The shop's own date and clock at an instant. An unknown zone is Melbourne, as everywhere else in Aria. */
function wall(at: Date, tz: string | null | undefined): { ymd: string; hm: string } {
  const read = (zone: string) => Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(at).map(p => [p.type, p.value]))
  let p: Record<string, string>
  try { p = read(tz || 'Australia/Melbourne') } catch { p = read('Australia/Melbourne') }
  return { ymd: `${p.year}-${p.month}-${p.day}`, hm: `${p.hour}:${p.minute}` }
}
const hoursOn = (h: AlcoholHours, ymd: string): Span => (ymd in h.dates ? h.dates[ymd] : h.days[dayOf(ymd)])

/** Null while alcohol may be sold; otherwise why not, in one plain sentence. */
export function outsideHours(h: AlcoholHours | null, tz: string | null | undefined, at: Date = new Date()): string | null {
  if (!h) return null
  const { ymd, hm } = wall(at, tz), now = mins(hm)
  const today = hoursOn(h, ymd), last = hoursOn(h, shift(ymd, -1))
  // Last night's hours can run past midnight.
  if (last && mins(last.close) <= mins(last.open) && now < mins(last.close)) return null
  if (today && now >= mins(today.open) && (mins(today.close) <= mins(today.open) || now < mins(today.close))) return null
  if (!today) return `The liquor licence does not allow alcohol to be sold on ${ymd in h.dates ? 'this date' : DAY[dayOf(ymd)]}.`
  return `The liquor licence allows alcohol to be sold from ${clock(today.open)} to ${clock(today.close)} ${ymd in h.dates ? 'today' : 'on ' + DAY[dayOf(ymd)]}. It is ${clock(hm)} now.`
}

// ── the till ──
let kept: { h: AlcoholHours | null; tz: string | null } = { h: null, tz: null }
/** Comes with the item list the till already loads and keeps for when there is no signal (lib/pos/feature-choices.ts). */
export function rememberAlcoholHours(answer: { alcohol_hours?: unknown; business_timezone?: string | null } | null | undefined) {
  kept = { h: readAlcoholHours(answer), tz: answer?.business_timezone ?? null }
}
export interface AlcoholStop { mode: 'warn' | 'stop'; why: string; items: string[] }
/** The till's one question before it takes the money: may this be sold now? Reads memory only. */
export function alcoholStop(items: LicenceItem[], at: Date = new Date()): AlcoholStop | null {
  if (!kept.h) return null
  const drink = items.filter(isAlcohol)
  if (!drink.length) return null
  const why = outsideHours(kept.h, kept.tz, at)
  return why ? { mode: kept.h.mode, why, items: [...new Set(drink.map(p => p.name ?? 'Item'))] } : null
}
