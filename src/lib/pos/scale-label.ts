/**
 * POS-2 — the barcode a shop scale prints: which item, and its price or its weight. Pure.
 *
 * 13 digits: two that say what kind of label it is, the item's code, sometimes one check digit for the price,
 * the price in cents or the weight in grams, and a check digit for the whole. Shops set their scales up
 * differently, so the layout is the owner's to choose, and nothing is read this way until it is turned on.
 */
export interface LabelFormat { on: boolean; /** First two digits, e.g. "20". */ price: string[]; weight: string[]; itemDigits: 4 | 5 | 6; priceCheck: boolean }
export const DEFAULT_LABELS: LabelFormat = { on: false, price: ['20'], weight: ['21'], itemDigits: 5, priceCheck: false }
/** Kept worldwide for a shop's own labels, so no bought product carries them. */
export const LABEL_START = /^(02|2\d)$/
const obj = (v: unknown) => (v && typeof v === 'object' ? v : {}) as Record<string, unknown>
const starts = (v: unknown, or: string[]) => (Array.isArray(v) ? v.map(String).filter(x => LABEL_START.test(x)) : or)

/** From businesses.enterprise_policies, where the till's other owner choices are. */
export function readLabelFormat(policies: unknown): LabelFormat {
  const l = obj(obj(policies).scale_labels), price = starts(l.price, DEFAULT_LABELS.price)
  return { on: l.on === true, price, weight: starts(l.weight, DEFAULT_LABELS.weight).filter(x => !price.includes(x)), itemDigits: ([4, 5, 6] as const).find(n => n === l.itemDigits) ?? 5, priceCheck: l.priceCheck === true }
}

export function goodCheckDigit(code13: string): boolean {
  if (!/^\d{13}$/.test(code13)) return false
  let sum = 0
  for (let i = 0; i < 12; i++) sum += Number(code13[i]) * (i % 2 ? 3 : 1)
  return (10 - (sum % 10)) % 10 === Number(code13[12])
}

export interface ReadLabel { item: string; start: string; kind: 'price' | 'weight'; /** Cents, or grams. */ value: number }
/** Null when it is not one of this shop's labels: the scan then goes where it always went. */
export function readLabel(scanned: string, f: LabelFormat): ReadLabel | { error: string } | null {
  if (!f.on) return null
  const code = /^\d{12}$/.test(scanned) ? '0' + scanned : scanned // some scanners drop the leading 0
  if (!/^\d{13}$/.test(code)) return null
  const start = code.slice(0, 2), kind = f.price.includes(start) ? 'price' : f.weight.includes(start) ? 'weight' : null
  if (!kind) return null
  if (!goodCheckDigit(code)) return { error: 'That label did not scan properly. Scan it again.' }
  const end = 2 + f.itemDigits, value = Number(code.slice(end + (f.priceCheck ? 1 : 0), 12))
  if (value <= 0) return { error: `That label has no ${kind} on it.` }
  return { item: code.slice(2, end), start, kind, value }
}

export interface LabelProduct { id: string; name: string; price: number; barcode?: string | null; sku?: string | null; is_active?: boolean; is_weight_based?: boolean; price_per_kg?: number | string | null }
/**
 * The item on the label, at the label's price. The item is known by its SKU or barcode: the item code itself, or
 * the whole label with zeros where the price goes. Two items with one code are never guessed between.
 */
export function itemOnLabel<P extends LabelProduct>(l: ReadLabel, products: P[], f: LabelFormat): { product: P } | { error: string } {
  const bare = l.item.replace(/^0+/, ''), whole = l.start + l.item
  const is = (k: string | null | undefined) => {
    const c = (k ?? '').trim()
    if (!/^\d+$/.test(c)) return false
    if (c.length <= f.itemDigits) return bare !== '' && c.replace(/^0+/, '') === bare
    return c.length === 13 && c.startsWith(whole) && /^0+$/.test(c.slice(whole.length, 12))
  }
  const found = products.filter(p => p.is_active !== false && (is(p.sku) || is(p.barcode)))
  if (found.length === 0) return { error: `No item has the code ${l.item}. Put it in the item's SKU.` }
  if (found.length > 1) return { error: `${found[0].name} and ${found[1].name} both have the code ${l.item}. Change one of them.` }
  const p = found[0]
  if (l.kind === 'price') { const price = l.value / 100; return { product: { ...p, price, name: `${p.name} · label A$${price.toFixed(2)}`, is_weight_based: false } } }
  const perKg = Number(p.price_per_kg) || 0
  if (perKg <= 0) return { error: `${p.name} has no price per kg, so its weight label cannot be charged.` }
  const price = Math.round((l.value * Math.round(perKg * 100)) / 1000) / 100
  if (price <= 0) return { error: `${p.name} weighs too little to charge.` }
  return { product: { ...p, price, name: `${p.name} · ${(l.value / 1000).toFixed(3)}kg`, is_weight_based: false } }
}

/** What a scan means here. A product with exactly this barcode always wins, so ask only after that was looked for. */
export function scanLabel<P extends LabelProduct>(code: string, products: P[], f: LabelFormat): { product: P } | { error: string } | null {
  const l = readLabel(code, f)
  return l === null || 'error' in l ? l : itemOnLabel(l, products, f)
}
