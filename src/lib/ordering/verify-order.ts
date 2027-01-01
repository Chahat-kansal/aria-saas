/**
 * EXTERNAL-1 — everything the public order route must be sure of before it writes a row or takes a card
 * payment. Pure, so each rule is a test. What it closes:
 *  · quantity came straight from the browser: a line of -1 took money OFF the total that Stripe charged;
 *  · the item's name came from the browser and went to the kitchen;
 *  · an option that no longer exists was charged at whatever the browser said, or nothing;
 *  · a switched-off or deleted product, or more than is in stock, made an order with no sale behind it;
 *  · an order was taken with online ordering switched off, for delivery by a venue that does not deliver,
 *    with no address, no delivery fee and no minimum;
 *  · the menu could show one price and the card be charged another.
 */
import { is18Plus, type LicenceItem } from '@/lib/licence/alcohol'
import { isSoldOut, isStockTracked } from '@/lib/products/availability'

export type OrderLineInput = {
  product_id: string; quantity: number; unit_price?: number | null; note?: string | null
  modifiers?: Array<{ id?: string | null; name?: string | null; price_cents?: number | null }> | null
  config?: unknown
}
export type OrderProduct = LicenceItem & {
  id: string; name: string; price: number | string | null; is_active?: boolean | null; deleted_at?: string | null
  track_stock?: boolean | null; track_inventory?: boolean | null; status?: string | null; stock_quantity?: number | null
}
export type OrderModifier = { id: string; name: string | null; price_cents: number | null }
export type OrderSettings = {
  enabled: boolean | null; accept_orders: boolean | null; pickup_enabled?: boolean | null; delivery_enabled?: boolean | null
  delivery_fee?: number | string | null; min_order_amount?: number | string | null; prep_time_minutes?: number | null
}
export type VerifiedLine = {
  product_id: string; product_name: string; quantity: number; unit_price: number
  modifiers: Array<{ id: string; name: string; price_cents: number }>
  config?: unknown; note?: string
  /** M222 — 18+ to buy. Marked here, from the shop's own item, for whoever hands it over. */
  age_restricted?: true
}
export type Verified =
  | { ok: true; items: VerifiedLine[]; subtotal: number; deliveryFee: number; total: number; fulfillment: 'pickup' | 'delivery'; address: string | null; readyMinutes: number }
  | { ok: false; status: number; error: string; soldOut?: string[] }

export const MAX_LINES = 60
export const MAX_QTY = 99
export const DEFAULT_READY_MINUTES = 15
const no = (status: number, error: string): Verified => ({ ok: false, status, error })
const cents = (n: number) => Math.round(n * 100)

export function lineCents(l: Pick<VerifiedLine, 'quantity' | 'unit_price' | 'modifiers'>): number {
  return l.quantity * (cents(l.unit_price) + l.modifiers.reduce((s, m) => s + m.price_cents, 0))
}

export function verifyOrder(input: {
  lines: OrderLineInput[]; products: OrderProduct[]; modifiers: OrderModifier[]; settings: OrderSettings | null
  overrides?: Map<string, number>; fulfillment?: string | null; address?: string | null
}): Verified {
  const { settings } = input
  if (!settings?.enabled || !settings.accept_orders) return no(403, 'This venue is not taking online orders right now.')
  const fulfillment = input.fulfillment === 'delivery' ? 'delivery' : 'pickup'
  if (fulfillment === 'delivery' && !settings.delivery_enabled) return no(400, 'This venue does not deliver. Please choose pickup.')
  if (fulfillment === 'pickup' && settings.pickup_enabled === false) return no(400, 'This venue does not offer pickup. Please choose delivery.')
  const address = (input.address ?? '').trim().slice(0, 300)
  if (fulfillment === 'delivery' && address.length < 5) return no(400, 'Please enter a delivery address.')
  if (!Array.isArray(input.lines) || input.lines.length === 0) return no(400, 'Your order is empty.')
  if (input.lines.length > MAX_LINES) return no(400, 'That order has too many lines. Please split it into two orders.')

  const products = new Map(input.products.map(p => [p.id, p]))
  // TILL-FIX-1 P1 — refused here too: the page may have been open since before it sold out. Nothing is written
  // and nothing is charged; the customer is told which items to take out, all of them at once.
  const asked = new Set(input.lines.map(l => l.product_id))
  const soldOut = input.products.filter(p => asked.has(p.id) && isSoldOut(p))
  if (soldOut.length > 0) {
    return { ...no(409, `Sold out: ${soldOut.map(p => p.name).join(', ')}. Please take ${soldOut.length === 1 ? 'it' : 'them'} out of your order and try again.`), soldOut: soldOut.map(p => p.id) } as Verified
  }
  const mods = new Map(input.modifiers.map(m => [m.id, m]))
  const wanted = new Map<string, number>()
  const items: VerifiedLine[] = []
  for (const l of input.lines) {
    const p = products.get(l.product_id)
    if (!p || p.is_active === false || p.deleted_at) return no(400, 'One or more items are no longer available')
    if (!Number.isInteger(l.quantity) || l.quantity < 1 || l.quantity > MAX_QTY) return no(400, `Please choose between 1 and ${MAX_QTY} of ${p.name}.`)
    const chosen: VerifiedLine['modifiers'] = []
    for (const m of l.modifiers ?? []) {
      const row = m?.id ? mods.get(m.id) : undefined
      if (!row) return no(400, `An option for ${p.name} is no longer available. Please take it out and add it again.`)
      chosen.push({ id: row.id, name: row.name ?? m.name ?? '', price_cents: Number(row.price_cents) || 0 })
    }
    const unit = input.overrides?.get(p.id) ?? (Number(p.price) || 0)
    // Never charge more than the page showed. (Less is fine: a price that went down since is passed on.)
    const shown = l.unit_price
    if (typeof shown === 'number' && Number.isFinite(shown)) {
      const now = cents(unit) + chosen.reduce((s, m) => s + m.price_cents, 0)
      if (now > cents(shown) + 1) return no(409, `The price of ${p.name} has changed to $${(now / 100).toFixed(2)}. Please refresh the page and order again.`)
    }
    wanted.set(p.id, (wanted.get(p.id) ?? 0) + l.quantity)
    const note = (l.note ?? '').trim().slice(0, 200)
    items.push({ product_id: p.id, product_name: p.name, quantity: l.quantity, unit_price: unit, modifiers: chosen, ...(l.config ? { config: l.config } : {}), ...(note ? { note } : {}), ...(is18Plus(p) ? { age_restricted: true as const } : {}) })
  }
  // The same rule createSale refuses on. Refused here, before the order exists and before a card is charged.
  for (const [id, qty] of Array.from(wanted)) {
    const p = products.get(id)!
    if (isStockTracked(p) && p.stock_quantity != null && p.stock_quantity < qty) {
      return no(409, p.stock_quantity > 0 ? `Only ${p.stock_quantity} of ${p.name} left. Please change your order.` : `Sold out: ${p.name}. Please take it out of your order and try again.`)
    }
  }
  const subtotalCents = items.reduce((s, i) => s + lineCents(i), 0)
  const min = cents(Number(settings.min_order_amount) || 0)
  if (subtotalCents < min) return no(400, `The minimum order is $${(min / 100).toFixed(2)}.`)
  const feeCents = fulfillment === 'delivery' ? cents(Math.max(0, Number(settings.delivery_fee) || 0)) : 0
  return {
    ok: true, items, subtotal: subtotalCents / 100, deliveryFee: feeCents / 100, total: (subtotalCents + feeCents) / 100,
    fulfillment, address: fulfillment === 'delivery' ? address : null,
    readyMinutes: Number(settings.prep_time_minutes) > 0 ? Number(settings.prep_time_minutes) : DEFAULT_READY_MINUTES,
  }
}
