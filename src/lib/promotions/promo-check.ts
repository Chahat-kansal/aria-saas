/**
 * MS-MONEY (MB6) — the one check every drafted promotion goes through before anyone sees it: what is left after the discount, whether there is stock to cover it,
 * whether it is sold out, and whether it is already on another offer. It says what it checked and what it could not. Every figure comes from records, none from a model.
 */
import { dollars } from '@/lib/money/made'

export interface PromoDraft {
  /** null = the whole shop. */ product_ids: string[] | null; category_id?: string | null
  percent_off?: number | null; dollars_off?: number | null; bundle_price?: number | null; buy?: number | null; get?: number | null
  /** YYYY-MM-DD, both ends included. */ starts?: string | null; ends?: string | null
  /** An offer being changed is not in its own way. */ promotion_id?: string | null
}
export interface PromoProduct { id: string; name: string; price: number; gst_free: boolean; cost: number | null; /** null = not counted. */ stock: number | null; /** Units a day over the last 28 days. */ per_day: number; offers: string[] }
export interface PromoCheck { ok: boolean; /** Reasons not to run it as drafted. */ problems: string[]; checked: string[]; not_checked: string[]; /** All of it, one sentence a line. */ says: string[] }

const some = (xs: string[]) => xs.slice(0, 3).join(', ') + (xs.length > 3 ? ` and ${xs.length - 3} more` : '')
const DAY = 86_400_000
const round1 = (n: number) => Math.round(n * 10) / 10

/** What one unit sells for under the draft. null = it cannot be worked out per item. */
export function priceAfter(d: PromoDraft, p: PromoProduct, together: number): number | null {
  if (d.bundle_price && d.bundle_price > 0 && together > 0) return p.price * Math.min(1, d.bundle_price / together)
  if (d.percent_off && d.percent_off > 0) return p.price * (1 - Math.min(100, d.percent_off) / 100)
  if (d.dollars_off && d.dollars_off > 0) return d.product_ids ? Math.max(0, p.price - d.dollars_off) : null
  if (d.buy && d.get) return p.price * d.buy / (d.buy + d.get)
  return null
}

export function checkPromo(d: PromoDraft, products: PromoProduct[]): PromoCheck {
  const problems: string[] = [], checked: string[] = [], not_checked: string[] = []
  const end = (): PromoCheck => ({ ok: problems.length === 0, problems, checked, not_checked, says: [...problems.map(p => 'Problem: ' + p), ...checked.map(c => 'Checked: ' + c), ...not_checked.map(n => 'Not checked: ' + n)] })
  if (!products.length) { not_checked.push('margin, stock and other offers, because the draft does not name a product Aria can find.'); return end() }
  const together = products.reduce((t, p) => t + p.price, 0)

  const unknown = products.filter(p => p.cost === null), costed = products.filter(p => p.cost !== null)
  const after = costed.map(p => { const price = priceAfter(d, p, together), ex = price === null ? null : p.gst_free ? price : price / 1.1; return { p, price, ex } })
  if (after.some(a => a.price === null)) not_checked.push(d.dollars_off ? 'margin, because the money comes off the whole bill and not one item.' : 'margin, because the draft does not say how big the discount is.')
  else if (after.length) {
    const under = after.filter(a => a.ex! < a.p.cost!), left = after.map(a => a.ex! > 0 ? (a.ex! - a.p.cost!) / a.ex! * 100 : -100)
    if (under.length) problems.push(`${some(under.map(a => `${a.p.name} (${dollars(a.price!)} against a cost of ${dollars(a.p.cost!)})`))} would sell for less than ${under.length === 1 ? 'it costs' : 'they cost'} once GST is taken out.`)
    if (under.length < after.length) checked.push(after.length === 1 ? `you keep ${round1(left[0])}% of the price after the discount, GST and the cost of ${after[0].p.name}.` : `margin on ${after.length} items. The least you keep after the discount, GST and cost is ${round1(Math.min(...left.filter((_, i) => !under.includes(after[i]))))}%${under.length ? ' on the rest' : ''}.`)
  }
  if (unknown.length) not_checked.push(`margin on ${some(unknown.map(p => p.name))}: no cost recorded.`)

  const counted = products.filter(p => p.stock !== null), gone = counted.filter(p => p.stock! <= 0), days = d.starts && d.ends ? Math.max(1, Math.round((Date.parse(d.ends) - Date.parse(d.starts)) / DAY) + 1) : null
  // An offer on everything is not stopped by one empty shelf.
  const whole = !d.product_ids && !d.category_id, stockWord = whole ? checked : problems
  if (gone.length) stockWord.push(`${some(gone.map(p => p.name))} ${gone.length === 1 ? 'is' : 'are'} sold out.`)
  const have = counted.filter(p => p.stock! > 0)
  if (have.length && days) {
    const short = have.filter(p => p.per_day > 0 && p.stock! < p.per_day * days), quiet = have.filter(p => !(p.per_day > 0))
    if (short.length) stockWord.push(`not enough stock for ${days} ${days === 1 ? 'day' : 'days'} at the usual pace: ${some(short.map(p => `${p.name} (${round1(p.stock!)} left, about ${round1(p.per_day)} a day)`))}.`)
    if (have.length - short.length - quiet.length > 0) checked.push(`stock covers ${days} ${days === 1 ? 'day' : 'days'} at the usual pace${short.length || quiet.length ? ' for the rest' : ''}. A good offer sells faster than that.`)
    if (quiet.length) not_checked.push(`whether stock lasts for ${some(quiet.map(p => p.name))}: none sold in the last 28 days.`)
  } else if (have.length) { checked.push('it is in stock.'); not_checked.push('whether the stock lasts, because the draft has no end date.') }
  const uncounted = products.filter(p => p.stock === null)
  if (uncounted.length) not_checked.push(`stock of ${some(uncounted.map(p => p.name))}: you do not count it.`)

  const busy = products.filter(p => p.offers.length)
  if (whole && busy.length === products.length) problems.push(`every item is already on another offer (${products[0].offers[0]}).`)
  else if (busy.length) problems.push(`already on another offer: ${some(busy.map(p => `${p.name} (${p.offers[0]})`))}.`)
  else checked.push(products.length === 1 ? 'it is not on another offer in that time.' : 'none of them is on another offer in that time.')
  return end()
}

const num = (v: unknown) => { const n = Number(v); return v !== null && v !== undefined && v !== '' && Number.isFinite(n) && n > 0 ? n : null }
const day = (v: unknown) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null
/** Every shape a draft arrives in: Ask Aria's plan, an agent's proposal, the promotion suggestion. */
export function draftFrom(p: Record<string, unknown>): PromoDraft {
  const ids = [...(Array.isArray(p.product_ids) ? p.product_ids : []), p.product_id, p.target_product_id].filter((x): x is string => typeof x === 'string' && x.length > 0)
  const type = String(p.promotion_type ?? p.type ?? p.kind ?? ''), amount = num(p.discount_amount), fixed = /fixed/.test(type) || (!!amount && num(p.discount_percent ?? p.discount_pct) !== null)
  const swap = /bogo/.test(type)
  return {
    product_ids: ids.length ? [...new Set(ids)] : null, category_id: typeof p.category_id === 'string' && p.category_id ? p.category_id : null,
    percent_off: num(p.discount_percent ?? p.discount_pct) ?? (fixed || swap || /bundle/.test(type) ? null : amount), dollars_off: num(p.discount_percent ?? p.discount_pct) ? null : fixed ? amount : null,
    bundle_price: num(p.bundle_price) ?? (/bundle/.test(type) ? amount : null), buy: num(p.buy_quantity ?? p.paid_qty) ?? (swap ? 1 : null), get: num(p.get_quantity ?? p.free_qty) ?? (swap ? 1 : null),
    starts: day(p.starts_at ?? p.valid_from), ends: day(p.ends_at ?? p.valid_until ?? p.expires_at), promotion_id: typeof p.promotion_id === 'string' ? p.promotion_id : null,
  }
}
/** An offer written as a sentence: the size of it, and any product it names. */
export function draftFromText(text: string, products: Array<{ id: string; name: string }>): PromoDraft {
  const pct = text.match(/(\d{1,2}(?:\.\d+)?)\s*%/), off = text.match(/\$\s?(\d+(?:\.\d{1,2})?)\s*(?:-|\s)?off/i), low = text.toLowerCase()
  const named = products.filter(p => p.name.trim().length > 2 && new RegExp('(^|[^a-z0-9])' + p.name.trim().toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + 's?([^a-z0-9]|$)').test(low))
  return { product_ids: named.length ? named.map(p => p.id) : null, percent_off: pct ? Number(pct[1]) : null, dollars_off: !pct && off ? Number(off[1]) : null }
}
/** True for the kinds of decision that put something on offer. */
export const isPromoKind = (kind: unknown): boolean => ['create_promotion', 'update_promotion', 'apply_category_discount', 'run_promotion', 'promotion', 'markdown_product'].includes(String(kind ?? ''))
