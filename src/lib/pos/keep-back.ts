import { allRowsFor } from '@/lib/pos/read-all'
import type { SupabaseClient } from '@supabase/supabase-js'
import { isStockTracked } from '@/lib/products/availability'
import { venueClock } from '@/lib/pos/venue-clock'

/**
 * POS-2 — KEEP ONE BACK. The last few of an item, and a regular who buys it is due. A suggestion with its reason.
 * Plain rules on the shop's own sales. Nothing here stops or changes a sale.
 *
 * Due: they bought it on at least 4 days, the gaps between are steady, and the usual gap ends today or tomorrow
 * (or ended a little while ago). Someone who has already been in today is not waited for.
 */
export interface Bought { customer_id: string; product_id: string; /** The shop's own day, YYYY-MM-DD. */ day: string; qty: number }
export interface Due { customerId: string; productId: string; everyDays: number; lastDay: string; dueDay: string; usualQty: number; times: number }
export const FEW = 5, DAYS_BACK = 120, MIN_DAYS = 4
const num = (day: string) => Math.round(Date.parse(day + 'T00:00:00Z') / 86400000)
const dayOf = (n: number) => new Date(n * 86400000).toISOString().slice(0, 10)
const middle = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2 }
/** How far from the usual gap still counts as usual. */
const slack = (gap: number) => Math.max(1, Math.round(gap * 0.3))

export function whoIsDue(bought: Bought[], today: string, inToday: Set<string>): Due[] {
  const lines = new Map<string, Map<string, number>>()
  for (const b of bought) {
    if (!(b.qty > 0)) continue
    const k = b.customer_id + '|' + b.product_id, days = lines.get(k) ?? new Map<string, number>()
    days.set(b.day, (days.get(b.day) ?? 0) + b.qty); lines.set(k, days)
  }
  const now = num(today), due: Due[] = []
  for (const [k, days] of lines) {
    const [customerId, productId] = k.split('|')
    if (days.size < MIN_DAYS || inToday.has(customerId)) continue
    const at = [...days.keys()].sort().map(num), gaps = at.slice(1).map((d, i) => d - at[i]), gap = Math.max(1, Math.round(middle(gaps)))
    if (gaps.filter(g => Math.abs(g - gap) <= slack(gap)).length / gaps.length < 0.6) continue // no steady habit
    const next = at[at.length - 1] + gap
    if (next > now + 1 || next < now - slack(gap)) continue // not yet, or they seem to have stopped
    due.push({ customerId, productId, everyDays: gap, lastDay: dayOf(at[at.length - 1]), dueDay: dayOf(Math.max(next, now)), usualQty: Math.max(1, Math.round(middle([...days.values()]))), times: days.size })
  }
  return due.sort((a, b) => a.dueDay.localeCompare(b.dueDay) || b.times - a.times)
}

/** On unless the owner turned it off: it only ever says something, and at the till without a name. */
export const keepBackOn = (policies: unknown): boolean => ((policies as { keep_back?: { on?: unknown } } | null)?.keep_back?.on) !== false

/** What to say while this cart is on the till: only when selling it would leave fewer than are wanted. */
export function hintFor(list: KeepBack[], cart: Array<{ productId: string; qty: number }>): Array<{ productId: string; text: string }> {
  return list.flatMap(k => {
    const qty = cart.reduce((n, l) => n + (l.productId === k.productId ? l.qty : 0), 0), after = Math.max(0, k.left - qty)
    return qty > 0 && after < k.keep ? [{ productId: k.productId, text: `${k.name}: ${after === 0 ? 'none' : after} left after this. ${k.why}` }] : []
  })
}

export interface KeepBack { productId: string; name: string; left: number; keep: number; /** For the till: no names. */ why: string; people: Array<{ customerId: string; name: string; why: string }> }
const spoken = (day: string) => new Date(day + 'T12:00:00Z').toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).replace(',', '')
export function keepBack(products: Array<{ id: string; name: string; stock_quantity: number }>, due: Due[], names: Map<string, string>, today: string): KeepBack[] {
  return products.flatMap(p => {
    const who = due.filter(d => d.productId === p.id), left = Number(p.stock_quantity)
    if (who.length === 0 || !(left > 0)) return []
    const wanted = who.reduce((n, d) => n + d.usualQty, 0)
    if (left > Math.max(FEW, wanted)) return []
    const keep = Math.min(left, wanted), when = (d: Due) => (d.dueDay === today ? 'today' : 'tomorrow'), days = [...new Set(who.map(when))]
    return [{ productId: p.id, name: p.name, left, keep, why: `${who.length === 1 ? 'A regular who buys this is' : `${who.length} regulars who buy this are`} due ${days.join(' or ')}.`,
      people: who.map(d => ({ customerId: d.customerId, name: names.get(d.customerId) ?? 'Name not known', why: `Buys ${d.usualQty === 1 ? 'it' : d.usualQty} about every ${d.everyDays === 1 ? 'day' : d.everyDays + ' days'}, ${d.times} times so far. Last was ${spoken(d.lastDay)}, so due ${when(d)}.` })) }]
  }).sort((a, b) => a.left - b.left || a.name.localeCompare(b.name))
}

/** Throws when something cannot be read. Only items that are counted and nearly gone are looked at. */
export async function readKeepBack(db: SupabaseClient, businessId: string, timezone: string | null, at = new Date()): Promise<KeepBack[]> {
  const pages = async <T,>(page: (a: number, b: number) => PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>): Promise<T[]> => {
    const out: T[] = []
    for (let i = 0; ; i += 1000) { const { data, error } = await page(i, i + 999); if (error) throw new Error(error.message); out.push(...((data ?? []) as T[])); if ((data ?? []).length < 1000) return out }
  }
  const low = (await pages<{ id: string; name: string; stock_quantity: number; track_stock: boolean | null; track_inventory: boolean | null }>((a, b) => db.from('pos_products').select('id, name, stock_quantity, track_stock, track_inventory').eq('business_id', businessId).eq('is_active', true).gt('stock_quantity', 0).lte('stock_quantity', 20).order('id').range(a, b))).filter(isStockTracked)
  if (low.length === 0) return []
  const sales = await pages<{ id: string; customer_id: string; created_at: string }>((a, b) => db.from('pos_sales').select('id, customer_id, created_at').eq('business_id', businessId).eq('status', 'completed').not('customer_id', 'is', null).gte('created_at', new Date(at.getTime() - DAYS_BACK * 86400000).toISOString()).order('id').range(a, b))
  if (sales.length === 0) return []
  const today = venueClock(timezone, at).date, day = new Map(sales.map(s => [s.id, venueClock(timezone, new Date(s.created_at)).date])), of = new Map(sales.map(s => [s.id, s.customer_id])), wanted = new Set(low.map(p => p.id)), bought: Bought[] = []
  // Someone who came 3 times cannot have a habit of 4: their sales are not read.
  const visits = new Map<string, Set<string>>()
  for (const s of sales) visits.set(s.customer_id, (visits.get(s.customer_id) ?? new Set()).add(day.get(s.id)!))
  const ids = sales.filter(s => visits.get(s.customer_id)!.size >= MIN_DAYS).map(s => s.id)
  for (let i = 0; i < ids.length; i += 100) {
    for (const l of await pages<{ sale_id: string; product_id: string | null; quantity: number; returned_quantity: number | null }>((a, b) => db.from('pos_sale_items').select('id, sale_id, product_id, quantity, returned_quantity').in('sale_id', ids.slice(i, i + 100)).order('id').range(a, b))) {
      if (l.product_id && wanted.has(l.product_id)) bought.push({ customer_id: of.get(l.sale_id)!, product_id: l.product_id, day: day.get(l.sale_id)!, qty: (Number(l.quantity) || 0) - (Number(l.returned_quantity) || 0) })
    }
  }
  const due = whoIsDue(bought, today, new Set(sales.filter(s => day.get(s.id) === today).map(s => s.customer_id))), who = [...new Set(due.map(d => d.customerId))], names = new Map<string, string>()
  for (let i = 0; i < who.length; i += 100) {
    const { data, error } = await allRowsFor(who.slice(i, i + 100), some => db.from('pos_customers').select('id, name').eq('business_id', businessId).in('id', some).order('id'))
    if (error) throw new Error(error.message)
    for (const c of (data ?? []) as Array<{ id: string; name: string | null }>) if (c.name) names.set(c.id, c.name)
  }
  return keepBack(low, due, names, today)
}
