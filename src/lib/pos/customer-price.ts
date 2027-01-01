/**
 * M107, M108-2 — which price a line is charged at. The one place that decides it: the till, the server's check and the words the
 * owner reads all come from here. Pure.
 *
 * ONE price wins; nothing is added together unless the owner switched that on (`stack`).
 */
export type PriceKind = 'customer' | 'group_list' | 'group' | 'member'
/** What the owner reads, in the order it is decided. */
export const PRICE_ORDER: string[] = [
  'A price staff type in for that sale.',
  "The customer's own price list, if they were put on one.",
  "Their group's price list.",
  "Their group's percentage off.",
  'The member price.',
  'A timed or scheduled price, while it is on.',
  'The normal price.',
]
export const PRICE_NOTES: string[] = [
  'The first one that fits is charged, and only that one. If two of the same kind fit, the cheaper one is charged.',
  'Nobody is charged more than the price on the shelf at that moment.',
  'An item at a special price does not also get a promotion, and a percentage does not come off a timed price, unless you allow it below.',
  'Price sets and price points are not charged at the till: they do not say when they apply.',
]

export interface PriceRules {
  stack: boolean
  member: { group_id: string; percent: number } | null
  groups: Array<{ id: string; name: string; percent: number }>
  lists: Array<{ id: string; name: string; group_ids: string[]; prices: Record<string, number> }>
  /** Items that are at a timed price now: what they normally cost. */
  normal: Record<string, number>
}
/** What a customer is on. */
export interface Standing { groups: string[]; list: string | null }
export interface PricedLine {
  product_id: string
  /** Price each before any customer price, options included. */
  base: number
  /** The item's own price inside `base`. */
  item: number
  /** Sold by weight, or put together on the till: a list price for "one" cannot be used. */
  noList?: boolean
}
export interface SpecialPrice { price: number; kind: PriceKind; why: string }
const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100

/** Null = no customer price applies, or it would not be cheaper: the price on the shelf is charged. */
export function priceFor(line: PricedLine, rules: PriceRules | null, who: Standing | null): SpecialPrice | null {
  if (!rules || !who || !(line.base > 0)) return null
  const shelf = r2(line.base), options = line.base - line.item
  const normal = rules.normal[line.product_id]
  const off = (percent: number) => r2((rules.stack || !(normal > 0) ? line.base : normal + options) * (1 - percent / 100))
  const listed = (lists: PriceRules['lists']) => {
    if (line.noList) return null
    const fit = lists.filter(l => l.prices[line.product_id] > 0).sort((a, b) => a.prices[line.product_id] - b.prices[line.product_id])[0]
    return fit ? { price: r2(fit.prices[line.product_id] + options), why: fit.name } : null
  }
  const pick = (): SpecialPrice | null => {
    const own = listed(rules.lists.filter(l => l.id === who.list)); if (own) return { ...own, kind: 'customer' }
    const theirs = listed(rules.lists.filter(l => l.group_ids.some(g => who.groups.includes(g)))); if (theirs) return { ...theirs, kind: 'group_list' }
    const group = rules.groups.filter(g => who.groups.includes(g.id)).sort((a, b) => b.percent - a.percent)[0]
    if (group) return { price: off(group.percent), kind: 'group', why: `${group.name} price` }
    return rules.member && who.groups.includes(rules.member.group_id) ? { price: off(rules.member.percent), kind: 'member', why: 'Member price' } : null
  }
  const p = pick()
  return p && p.price < shelf ? p : null
}

/** The parts of a till line this reads and writes. The price_ fields are only ever there in a shop that has customer prices. */
export interface CartPrice {
  product: { id: string; price: number; is_weight_based?: boolean; builder_type?: string | null }
  unitPrice: number; qty: number; bill?: unknown
  /** What it costs without the customer's price. */
  price_base?: number
  price_why?: string
  price_kind?: PriceKind
  /** Staff typed it. Nothing changes it. */
  price_typed?: true
}
/** The same array when nothing changes. Items already sent to a table keep the price they were ordered at. */
export function reprice<T extends CartPrice>(cart: T[], rules: PriceRules | null, who: Standing | null): T[] {
  let changed = false
  const next = cart.map(l => {
    if (l.price_typed || l.bill || l.product.id.startsWith('custom')) return l
    const base = l.price_base ?? l.unitPrice
    const p = priceFor({ product_id: l.product.id, base, item: Number(l.product.price) || 0, noList: !!l.product.is_weight_based || !!l.product.builder_type }, rules, who)
    if (p ? l.unitPrice === p.price && l.price_why === p.why && l.price_base === base : l.price_base === undefined) return l
    changed = true
    const { price_base: _b, price_why: _w, price_kind: _k, ...plain } = l
    return (p ? { ...plain, unitPrice: p.price, price_base: base, price_why: p.why, price_kind: p.kind } : { ...plain, unitPrice: base }) as T
  })
  return changed ? next : cart
}
/** What goes to the server with a line. Nothing at all for an ordinary one. */
export const sentPrice = (l: CartPrice): Record<string, unknown> =>
  l.price_typed ? { price_typed: true } : l.price_base !== undefined ? { original_unit_price: l.price_base, price_override_reason: l.price_why, price_kind: l.price_kind } : {}

/** What staff are told when a customer is put on, or taken off, an open order. Null = no price moved. */
export function repriceWords(before: CartPrice[], after: CartPrice[], name: string | null): string | null {
  let n = 0, cents = 0
  after.forEach((l, i) => { const b = before[i]; if (b && b.unitPrice !== l.unitPrice) { n++; cents += Math.round((l.unitPrice - b.unitPrice) * l.qty * 100) } })
  if (n === 0) return null
  const sent = after.some(l => l.bill) ? ' Items already sent to the table keep their price.' : ''
  return `${n === 1 ? '1 item' : `${n} items`} re-priced ${name ? `for ${name}` : 'back to the normal price'}: A$${(Math.abs(cents) / 100).toFixed(2)} ${cents < 0 ? 'less' : 'more'}.${sent}`
}

export interface SoldLine { product_id?: string | null; product_name?: string | null; quantity?: number; unit_price?: number; original_unit_price?: number | null; price_kind?: string | null; price_typed?: boolean; line_id?: string | null; discount_percent?: number; modifiers?: Array<{ price_cents?: number }> | null }
export interface PriceDifference { product_id: string; name: string; charged: number; set_price: number; quantity: number }
/** The server's look at a sale, with today's rules and prices. It never changes or refuses the sale. */
export function priceDifferences(lines: SoldLine[], rules: PriceRules | null, who: Standing | null, items: Map<string, { price: number; noList?: boolean }>): PriceDifference[] {
  const out: PriceDifference[] = []
  for (const l of lines) {
    const it = l.product_id ? items.get(l.product_id) : undefined
    if (!it || l.price_typed || l.line_id || it.noList) continue
    const options = (l.modifiers ?? []).reduce((s, m) => s + (Number(m?.price_cents) || 0), 0) / 100, base = it.price + options, charged = r2(Number(l.unit_price) || 0)
    const p = priceFor({ product_id: l.product_id!, base, item: it.price }, rules, who)
    // An ordinary line is looked at only when the customer should have had a better price.
    if (!l.price_kind && !p) continue
    const set = p?.price ?? r2(base)
    if (Math.abs(set - charged) > 0.011) out.push({ product_id: l.product_id!, name: String(l.product_name ?? 'Item'), charged, set_price: set, quantity: Number(l.quantity) || 1 })
  }
  return out
}
