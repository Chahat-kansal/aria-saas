/**
 * TRY-OUT — one item gets a new name, words and price for two weeks, then the owner sees whether it earned more. PURE: every figure here
 * comes from the shop's own sales and the cost the owner entered; no model touches one.
 *
 * Everything hangs on one number, the sales that make the same profit as before. The two weeks are compared with the four weeks before
 * them, moved up or down by what the items beside it did on the same days, because a shop cannot charge two prices at one time.
 */
import { DIETARY } from '@/lib/cx/app-doc'

export const DAYS = 14, BEFORE_DAYS = 28, MIN_BEFORE = 80, MIN_PEERS = 40
/** Bright, and dark enough for white words at poster size. The owner's pick is kept with the try-out. */
export const COLOURS = ['#E4570B', '#D6336C', '#7048E8', '#1971C2', '#0B7A5B', '#A65B00'] as const

export type Status = 'waiting' | 'running' | 'ended' | 'kept' | 'back' | 'stopped' | 'cancelled'
export interface Look { name: string; line: string; price: number }
export interface TryOut {
  id: string; product_id: string; status: Status; colour: string
  start: string; end: string
  was: Look; now: Look
  /** What one costs to make, and what the new version adds. Dollars, before GST. */
  cost: number; extra: number; gst: boolean
  /** The four weeks before, read once when it is approved so that a later refund cannot move the line. */
  before: { units: number; profit: number; peers: number }
  claims: string[]; approved_by: string; approved_at: string
  /** Set when the owner was told it is falling short, so they are told once. */
  warned?: boolean
  /** The item was changed by hand meanwhile, so it was left as it is. */
  by_hand?: boolean
}
export interface Seen { units: number; revenue: number }

const cents = (n: number) => Math.round(n * 100) / 100
export const each = (price: number, cost: number, gst: boolean) => (gst ? price / 1.1 : price) - cost
export const profitOf = (s: Seen, cost: number, gst: boolean) => (gst ? s.revenue / 1.1 : s.revenue) - s.units * cost

/** Sales over the two weeks that make the same profit as two ordinary weeks. null = no number of sales would. */
export function toBeat(t: Pick<TryOut, 'before' | 'now' | 'cost' | 'extra' | 'gst'>): number | null {
  const keep = each(t.now.price, t.cost + t.extra, t.gst)
  return keep <= 0 ? null : Math.max(0, Math.ceil(t.before.profit / (BEFORE_DAYS / DAYS) / keep - 1e-9))
}

export interface Result { sold: number; profit: number; expected: number; units: number; diff: number; verdict: 'paid' | 'close' | 'lost'; sure: 'fairly' | 'leaning' | 'no'; peers: number | null }
/** `peersNow` is what the items beside it sold in the same two weeks. */
export function resultOf(t: TryOut, seen: Seen, peersNow: number): Result {
  const half = BEFORE_DAYS / DAYS
  const move = t.before.peers >= MIN_PEERS ? peersNow / (t.before.peers / half) : null
  const units = (t.before.units / half) * (move ?? 1), was = t.before.units ? t.before.profit / t.before.units : 0
  const profit = profitOf(seen, t.cost + t.extra, t.gst), expected = units * was, diff = profit - expected
  // Counts wobble by about their square root. The wobble of both sides, in dollars, says how much of the gap could be luck.
  const now = seen.units ? profit / seen.units : each(t.now.price, t.cost + t.extra, t.gst)
  const luck = Math.sqrt(seen.units * now * now + (t.before.units / (half * half)) * (move ?? 1) ** 2 * was * was), z = luck ? Math.abs(diff) / luck : 0
  return {
    sold: seen.units, profit: cents(profit), expected: cents(expected), units: Math.round(units), diff: cents(diff),
    verdict: z < 1 ? 'close' : diff > 0 ? 'paid' : 'lost', sure: z >= 2 ? 'fairly' : z >= 1 ? 'leaning' : 'no',
    peers: move === null ? null : Math.round((move - 1) * 100),
  }
}
/** From day 5: even a lucky second half would not reach the line. */
export function fallingShort(line: number, sold: number, day: number): boolean {
  if (day < 5 || day >= DAYS) return false
  const rest = (sold / day) * (DAYS - day)
  return sold + rest + 2 * Math.sqrt(rest) < line
}

export interface Item { id: string; name: string; description: string | null; category_id: string | null; price: number; cost: number | null; gst: boolean; image_url: string | null; units: number; revenue: number; weeks: number }
export type Why = 'no_sales' | 'no_weeks' | 'no_cost' | 'cost_too_high' | 'has_price_plan' | 'ok'
export function ready(i: Item, planned: boolean): Why {
  if (i.weeks < 4) return 'no_weeks'
  if (i.units < MIN_BEFORE) return 'no_sales'
  if (i.cost === null || i.cost <= 0) return 'no_cost'
  if (each(i.price, i.cost, i.gst) <= 0) return 'cost_too_high'
  return planned ? 'has_price_plan' : 'ok'
}
/** The best one to try: sells steadily, yet keeps less than the items beside it. Then simply the best seller. */
export function best(items: Item[]): { item: Item; less: boolean } | null {
  const keep = (i: Item) => each(i.price, i.cost ?? 0, i.gst)
  const scored = items.map(item => {
    const beside = items.filter(o => o.category_id === item.category_id && o.id !== item.id), avg = beside.length ? beside.reduce((s, o) => s + keep(o), 0) / beside.length : 0
    return { item, gap: beside.length ? avg - keep(item) : 0 }
  })
  const under = scored.filter(s => s.gap > 0.25).sort((a, b) => b.gap * b.item.units - a.gap * a.item.units)[0]
  const top = under ?? [...scored].sort((a, b) => b.item.units - a.item.units)[0]
  return top ? { item: top.item, less: !!under } : null
}
/** A starting price for the slider: about a fifth more, to the nearest 50c, never past the dearest item beside it. */
export function startPrice(price: number, beside: number[]): number {
  const half = Math.ceil((price * 1.18) / 0.5) * 0.5, top = Math.max(price + 0.5, ...beside)
  return cents(Math.min(half, top))
}
export const priceRange = (price: number) => ({ min: cents(Math.max(0.5, Math.floor((price * 0.8) / 0.5) * 0.5)), max: cents(Math.ceil((price * 1.6) / 0.5) * 0.5) })

const PUFF = /\b(morning|sunday|magic|dream|bliss|sunshine|ultimate|epic|legendary|famous|best|perfect|heaven\w*|signature|artisan\w*|elevated|curated|vibes?|kiss\w*|symphony|delight|guilt|healthy|detox|immun\w*|superfood|organic|award\w*)\b/i
const said = (s: string) => s.toLowerCase().replace(/[^a-z0-9& ]/g, ' ').split(/\s+/).filter(Boolean)
/** What a customer would say at the counter: one to four plain words, about what is in it. A reason when it is not. */
export function nameProblem(name: string, was: string, own = false): string | null {
  const n = name.trim(), w = said(n)
  if (!n) return 'Type a name.'
  if (n.length > 40) return 'Keep the name under 40 letters.'
  if (DIETARY.test(n)) return 'Allergy and diet words cannot go in a name. Put them in the item\'s allergen list.'
  if (n.toLowerCase() === was.trim().toLowerCase() && !own) return 'That is the name it has now.'
  if (own) return null // the owner's own words are the owner's
  if (w.filter(x => x !== '&').length > 4 || /[!?.$%]/.test(n)) return 'Too long to say at the counter.'
  return PUFF.test(n) ? 'Sounds like a slogan.' : null
}
/** Drops any suggestion that uses a thing the shop never mentioned. `facts` is the item's own name, words and options. */
export function plainNames(list: Array<{ name?: unknown; line?: unknown; claims?: unknown }>, was: string, facts: string): Array<{ name: string; line: string; claims: string[] }> {
  const known = said(facts), knows = (w: string) => known.some(k => k === w || k === w + 's' || k + 's' === w || (k.length > 4 && w.length > 4 && (k.startsWith(w) || w.startsWith(k))))
  const free = new Set(['&', 'and', 'with', 'on', 'the', 'a', 'in', 'iced', 'hot', 'cold', 'warm', 'large', 'small', 'tall', 'big', 'double', 'toasted', 'loaded', 'house', 'fresh'])
  const out: Array<{ name: string; line: string; claims: string[] }> = []
  for (const x of Array.isArray(list) ? list : []) {
    const name = String(x?.name ?? '').trim().replace(/\s+/g, ' '), line = String(x?.line ?? '').trim().slice(0, 110)
    if (nameProblem(name, was) || !said(name).every(w => free.has(w) || knows(w)) || !said(name).some(w => knows(w))) continue
    if (DIETARY.test(line) || PUFF.test(line) || /[$%]/.test(line) || out.some(o => o.name.toLowerCase() === name.toLowerCase())) continue
    const claims = (Array.isArray(x.claims) ? x.claims : []).map(c => String(c).trim().slice(0, 80)).filter(c => c && !DIETARY.test(c)).slice(0, 3)
    out.push({ name, line, claims: claims.length ? claims : ['Everything in the name and the words is true'] })
  }
  return out.slice(0, 3)
}

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {})
/** Newest first, the last 40. A row that cannot be read is dropped, never guessed at. */
export function normaliseTryOuts(raw: unknown): { list: TryOut[] } {
  const list = (Array.isArray(obj(raw).list) ? obj(raw).list as unknown[] : []).filter((t): t is TryOut => {
    const o = obj(t)
    return typeof o.id === 'string' && typeof o.product_id === 'string' && /^\d{4}-\d\d-\d\d$/.test(String(o.start)) && /^\d{4}-\d\d-\d\d$/.test(String(o.end)) && [obj(o.was).price, obj(o.now).price, o.cost, o.extra, obj(o.before).units, obj(o.before).profit].every(n => typeof n === 'number' && Number.isFinite(n))
  })
  return { list: list.slice(0, 40) }
}
