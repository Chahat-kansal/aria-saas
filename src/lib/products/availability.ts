/**
 * TILL-FIX-1 P1 — "do we count this item?" and "can it be sold right now?", in one place.
 *
 * COUNTED. pos_products has two flags for one thing: track_stock (the editor) and track_inventory
 * (imports, some readers). An item is counted only when NEITHER is false. An item that is not counted
 * — a coffee, a sandwich — never alerts, never reorders, never needs stock to be sold.
 *
 * SOLD OUT. pos_products.status = 'sold_out'. 'active' is live and 'draft' keeps its own meaning.
 * A sold-out item stays on every list, greyed; it is not hidden (that is is_active / show_online).
 */
export const SOLD_OUT = 'sold_out'

export interface StockFlags { track_stock?: boolean | null; track_inventory?: boolean | null }

export const isStockTracked = (p: StockFlags): boolean => p.track_stock !== false && p.track_inventory !== false
export const isSoldOut = (p: { status?: string | null }): boolean => p.status === SOLD_OUT
/** Out of reach for a customer: marked sold out, or counted with nothing left. */
export const isUnavailable = (p: StockFlags & { status?: string | null; stock_quantity?: number | null }): boolean =>
  isSoldOut(p) || (isStockTracked(p) && p.stock_quantity != null && Number(p.stock_quantity) <= 0)

/**
 * EXTERNAL-LINKS — the status a page for customers shows. While online orders are on, an item that is counted with
 * nothing left reads "sold out" there too: the order route has always refused it, so the page offered an item, took
 * the order to the last step, and then said no. With orders off the page is a list to read, and only the owner's own
 * "sold out" counts (a venue that never typed stock in must not see its whole menu greyed).
 */
export const shownStatus = <P extends StockFlags & { status?: string | null; stock_quantity?: number | null }>(p: P, ordering: boolean): string | null =>
  isSoldOut(p) || (ordering && isUnavailable(p)) ? SOLD_OUT : p.status ?? null

/** When a caller sends one flag, both are stored, so they cannot drift apart again. */
export function bothStockFlags(body: Record<string, unknown>): { track_stock: boolean; track_inventory: boolean } | null {
  const a = body.track_stock, b = body.track_inventory
  if (a === undefined && b === undefined) return null
  const on = (v: unknown) => v !== false && v !== 'false' && v !== 0 && v !== '0' && v !== null
  const tracked = (a === undefined || on(a)) && (b === undefined || on(b))
  return { track_stock: tracked, track_inventory: tracked }
}
