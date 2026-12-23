/**
 * POS-2 — between the till's order and an open bill. Pure: the order becomes lines with their own ids, a bill's
 * lines become an order to pay, and what is paid says which lines it covers.
 */
export interface OrderProduct { id: string; name: string; price: number; tax_rate?: number | null; tax_code_id?: string | null; sku?: string | null; gst_exempt?: boolean | null }
export interface BillRef { id: string; label: string; table_id: string | null; paid: Array<{ method: string; amount: number; tip: number }> }
/** The parts of the till's cart line this needs. */
export interface OrderLine<P extends OrderProduct = OrderProduct> {
  product: P; qty: number; label?: string; unitPrice: number; discount_percent?: number
  modifierDetails?: Array<{ id: string; name: string; price_adjustment: number; modifier_group: string | null }>
  variant_id?: string | null; variant_name?: string | null; item_notes?: string
  seat?: number | null; course?: number | null
  /** Set when this came from an open bill: which lines, and how many of each. */
  bill?: BillRef; bill_lines?: Array<{ id: string; qty: number }>
}
export interface SentLine {
  id: string; product_id: string; product_name: string; product_sku: string | null; quantity: number; unit_price: number; discount_percent: number; tax_rate: number; tax_code_id: string | null
  modifiers: Array<{ id: string; name: string; price_cents: number }>; item_notes: string | null; variant_id: string | null; variant_name: string | null; seat_number: number | null; course: number | null; hold: boolean
}
export interface OnBill { id: string; product_id: string | null; product_name: string; product_sku: string | null; quantity: number; unit_price: number; discount_percent: number | null; tax_rate: number | null; tax_code_id: string | null; modifiers: unknown; item_notes: string | null; variant_id: string | null; variant_name: string | null; seat_number: number | null; course: number | null }

export const newId = (): string => typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID()
  : 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => Math.floor(Math.random() * 16).toString(16))
const r2 = (n: number) => Math.round(n * 100) / 100
export type HoldRule = 'none' | 'all' | 'later' // later = everything after the first course on the order

/** The courses on an order, first to last. An item without a course (0) is not waiting for anything, so it comes first. */
export const coursesOf = (cart: Array<{ course?: number | null; bill?: unknown }>): number[] => [...new Set(cart.filter(i => !i.bill).map(i => i.course ?? 0))].sort((a, b) => a - b)

export function toSend(cart: OrderLine[], rule: HoldRule): SentLine[] {
  const fresh = cart.filter(i => !i.bill)
  const first = coursesOf(cart)[0] ?? 0
  return fresh.map(i => ({
    id: newId(), product_id: i.product.id, product_name: i.label ?? i.product.name, product_sku: i.product.sku ?? null, quantity: i.qty, unit_price: r2(i.unitPrice), discount_percent: i.discount_percent ?? 0,
    tax_rate: i.product.gst_exempt ? 0 : i.product.tax_rate ?? 10, tax_code_id: i.product.tax_code_id ?? null, modifiers: i.modifierDetails?.map(m => ({ id: m.id, name: m.name, price_cents: Math.round(m.price_adjustment * 100) })) ?? [],
    item_notes: i.item_notes ?? null, variant_id: i.variant_id ?? null, variant_name: i.variant_name ?? null, seat_number: i.seat ?? null, course: i.course ?? null,
    hold: rule === 'all' || (rule === 'later' && (i.course ?? 0) > first),
  }))
}

const asOptions = (m: unknown) => (Array.isArray(m) ? m : []).map((x, n) => { const o = (x ?? {}) as { id?: string; name?: string; price_cents?: number }; return { id: String(o.id ?? n), name: String(o.name ?? x), price_adjustment: (Number(o.price_cents) || 0) / 100, modifier_group: null } })
const productFor = <P extends OrderProduct>(l: OnBill, products: P[]): P =>
  products.find(p => p.id === l.product_id) ?? { id: l.product_id ?? 'custom-' + l.id, name: l.product_name, sku: l.product_sku, barcode: null, price: Number(l.unit_price), cost_price: 0, tax_rate: l.tax_rate ?? 10, tax_code_id: l.tax_code_id, stock_quantity: 999, low_stock_threshold: 0, track_stock: false, is_active: true, category_id: null } as unknown as P

/** The bill as an order to pay. The same thing ordered three times is one line of three. */
export function toPay<P extends OrderProduct>(bill: BillRef, lines: OnBill[], products: P[], take?: Record<string, number>): OrderLine<P>[] {
  const out = new Map<string, OrderLine<P>>()
  for (const l of lines) {
    const qty = take ? Math.min(l.quantity, take[l.id] ?? 0) : l.quantity
    if (qty <= 0) continue
    const key = JSON.stringify([l.product_id, l.product_name, Number(l.unit_price), Number(l.discount_percent) || 0, l.item_notes, l.modifiers ?? []])
    const hit = out.get(key)
    if (hit) { hit.qty += qty; hit.bill_lines!.push({ id: l.id, qty }); continue }
    const p = productFor(l, products)
    out.set(key, { product: { ...p, tax_rate: l.tax_rate ?? p.tax_rate, tax_code_id: l.tax_code_id ?? p.tax_code_id }, qty, label: l.product_name !== p.name ? l.product_name : undefined, unitPrice: Number(l.unit_price), discount_percent: Number(l.discount_percent) || 0, modifierDetails: asOptions(l.modifiers), variant_id: l.variant_id, variant_name: l.variant_name, item_notes: l.item_notes ?? undefined, bill, bill_lines: [{ id: l.id, qty }] })
  }
  return [...out.values()]
}

/** The last thing the table ordered, as a new order at the price it was sold at. */
export function lastRound<P extends OrderProduct>(lines: Array<OnBill & { created_at: string }>, products: P[], cannot: (p: P) => boolean): { order: OrderLine<P>[]; soldOut: string[] } {
  const at = lines.reduce((m, l) => (l.created_at > m ? l.created_at : m), '')
  const soldOut: string[] = []
  const order = toPay({ id: '', label: '', table_id: null, paid: [] }, lines.filter(l => l.created_at === at), products).filter(i => { if (!cannot(i.product)) return true; soldOut.push(i.label ?? i.product.name); return false })
  return { order: order.map(({ bill: _b, bill_lines: _l, ...i }) => ({ ...i } as OrderLine<P>)), soldOut }
}

export const billOf = (cart: OrderLine[]): BillRef | null => cart.find(i => i.bill)?.bill ?? null
export const alreadyPaid = (b: BillRef | null): number => r2((b?.paid ?? []).reduce((s, p) => s + p.amount, 0))

/**
 * The sale's items, naming the bill's lines they pay for. Without a bill the list comes back untouched. Each part's
 * total is rounded so that together they are exactly the line's total.
 */
export function withBillLines<T extends { quantity: number; line_total: number }>(cart: OrderLine[], items: T[]): Array<T & { line_id?: string }> {
  if (!billOf(cart)) return items
  return cart.flatMap((c, n) => {
    const it = items[n]
    let left = c.qty, money = Math.round(it.line_total * 100)
    const parts: Array<{ id: string; qty: number }> = []
    for (const b of c.bill_lines ?? []) { const q = Math.min(left, b.qty); if (q > 0) parts.push({ id: b.id, qty: q }); left -= q }
    if (left > 0) parts.push({ id: newId(), qty: left })
    return parts.map((p, i) => {
      const share = i === parts.length - 1 ? money : Math.round((it.line_total * 100 * p.qty) / c.qty)
      money -= share
      return { ...it, quantity: p.qty, line_total: share / 100, line_id: p.id }
    })
  })
}
