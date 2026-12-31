/**
 * M116 — one order line, in single units.
 *
 * WHAT WAS WRONG. The order page asks for "Cases" and "Items" and a price per case. Receiving read
 * quantity_cases as if it were single units (2 cases of 24 came in as 2), never looked at Items, and the
 * price of a case was read as the price of one.
 *
 * Stock and cost are kept in single units (lib/inventory/uom.ts). So a line is turned into units ONCE, when it
 * is saved, and that answer is kept on the line (`quantity`, `unit_cost`): changing the case size later does
 * not change an order already placed. A line saved before this has no such answer and is worked out from the
 * product's case size. If nobody has recorded one, the answer is a question, never a guess of 1.
 *
 * Pure: used by the order page, the receive routes and the cost resolver.
 */
import { packConversion, type ProductUnitInfo } from '@/lib/inventory/uom'

export interface OrderLineFigures {
  unit?: string | null
  quantity_cases?: number | string | null
  quantity_items?: number | string | null
  /** Single units, worked out when the line was saved. */
  quantity?: number | string | null
  unit_cost?: number | string | null
  total_cost?: number | string | null
  confirmed_price?: number | string | null
  last_purchase_price?: number | string | null
}
const num = (v: unknown): number | null => { if (v == null || v === '') return null; const n = Number(v); return Number.isFinite(n) ? n : null }
const above0 = (v: unknown): number | null => { const n = num(v); return n != null && n > 0 ? n : null }
const count = (v: unknown): number => Math.max(0, Math.round(num(v) ?? 0))

/** How many are in one case of this product, or null when it is not recorded. */
export function caseSize(p: ProductUnitInfo | null | undefined): number | null {
  if (!p) return null
  const c = packConversion({ ...p, unit: p.unit || 'each' })
  return c.ok && Number.isInteger(c.factor) ? c.factor : null
}

/** True when `quantity` was worked out at save, so it is the answer. */
const kept = (l: OrderLineFigures) => above0(l.quantity) != null && (l.unit === 'item' || !(count(l.quantity_cases) > 0) || num(l.unit_cost) != null || num(l.total_cost) != null)

export type LineUnits =
  | { ok: true; units: number; size: number | null }
  | { ok: false; needs: 'case_size' }

/** How many single units this line orders. */
export function unitsOrdered(l: OrderLineFigures, size: number | null): LineUnits {
  const cases = count(l.quantity_cases), items = count(l.quantity_items)
  if (kept(l)) {
    const units = Math.round(num(l.quantity)!)
    const own = l.unit !== 'item' && cases > 0 && (units - items) % cases === 0 ? (units - items) / cases : null
    return { ok: true, units, size: own && own > 0 ? own : size }
  }
  if (l.unit === 'item') return { ok: true, units: cases + items, size }
  if (cases === 0) return { ok: true, units: items, size }
  if (!size) return { ok: false, needs: 'case_size' }
  return { ok: true, units: cases * size + items, size }
}

/** What one single unit costs on this line, or null when it cannot be known. */
export function unitCostOf(l: OrderLineFigures, size: number | null, price: number | string | null | undefined = l.confirmed_price ?? l.last_purchase_price): number | null {
  const own = above0(l.unit_cost)
  if (own != null) return own
  const p = above0(price)
  if (p == null) return null
  if (l.unit === 'item') return p
  const u = unitsOrdered(l, size), s = u.ok ? u.size : size
  return s ? round4(p / s) : null
}
const round4 = (n: number) => Math.round(n * 10000) / 10000

/** What a line costs: cases at the case price, loose items at a case's share. Null when the price or the share is unknown. */
export function lineCost(l: OrderLineFigures, size: number | null): number | null {
  const p = above0(l.confirmed_price ?? l.last_purchase_price), cases = count(l.quantity_cases), items = count(l.quantity_items)
  if (p == null) return null
  if (l.unit === 'item') return Math.round(p * (cases + items) * 100) / 100
  if (items > 0 && !size) return null
  return Math.round((cases * p + (items > 0 ? items * (p / size!) : 0)) * 100) / 100
}

/** What to keep on the line when it is saved. Empty when the case size is not known: the receive screen asks. */
export function keepOnLine(l: OrderLineFigures, size: number | null): { quantity?: number; unit_cost?: number | null; total_cost?: number | null; line_total?: number | null } {
  const cases = count(l.quantity_cases)
  if (cases > 0 && l.unit !== 'item' && !size) return {}
  const fresh = { ...l, quantity: null, unit_cost: null, total_cost: null }
  const u = unitsOrdered(fresh, size)
  if (!u.ok) return {}
  const total = lineCost(fresh, size)
  return { quantity: u.units, unit_cost: unitCostOf(fresh, size), total_cost: total, line_total: total }
}

/** "2 cases of 24 and 3" */
export function orderedWords(l: OrderLineFigures, size: number | null): string {
  const cases = count(l.quantity_cases), items = count(l.quantity_items), u = unitsOrdered(l, size)
  if (l.unit === 'item' || cases === 0) return u.ok ? `${u.units}` : `${items}`
  const c = `${cases} ${cases === 1 ? 'case' : 'cases'}`
  if (!u.ok || !u.size) return items ? `${c} and ${items}` : c
  return `${c} of ${u.size}${items ? ` and ${items}` : ''} = ${u.units}`
}
