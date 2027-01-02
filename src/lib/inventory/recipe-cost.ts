/**
 * RECIPE-COST — what a recipe costs to make, in one place. Pure. Each route used to work it out for itself, and between them they:
 * took an ingredient's SELLING price as its cost, multiplied a price per litre by millilitres, counted an unknown cost as $0 (a live recipe with no
 * costs showed a 100% margin), and set the cost of a whole tray against the price of one slice.
 * An unknown cost makes the total unknown, and the ingredient is named.
 */
import { toStockUnits, unitKey, type StockItem } from './recipe-units'

const num = (v: unknown): number | null => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v))
/** The price that leaves 65% after ingredients. */
export const TARGET_COST_SHARE = 0.35

export interface CostLine { ingredient_name?: string | null; quantity: unknown; cost_per_unit?: unknown; cost_cents?: unknown; wastage_pct?: unknown }
export interface RecipeCost { total_cost: number | null; cost_per_serving: number | null; margin: number | null; suggested_price: number | null; missing_costs: string[] }

/** Dollars for one unit of the recipe line. 0 cents is what rounding made of a cost under half a cent: it is not known. A typed $0 is (tap water). */
export const lineUnitCost = (l: Pick<CostLine, 'cost_per_unit' | 'cost_cents'>): number | null => {
  const c = num(l.cost_cents)
  return num(l.cost_per_unit) ?? (c !== null && c > 0 ? c / 100 : null)
}
/** Whole cents for the old column, or nothing when it would round a real cost to $0. */
export const asCents = (cost: number | null): number | null => (cost !== null && (cost === 0 || Math.round(cost * 100) > 0) ? Math.round(cost * 100) : null)

/** One recipe unit of a stock item, in dollars: $2.00 a litre is $0.002 a ml. */
export function costPerRecipeUnit(stockUnitCost: number, unit: string | null | undefined, item: StockItem): { ok: true; cost: number } | { ok: false; why: string } {
  const many = 1_000_000, t = toStockUnits(many, unit, item) // a big amount, so the shelf's smallest step cannot round it
  return t.ok ? { ok: true, cost: stockUnitCost * t.amount / many } : t
}

/** How many serves a recipe makes. An imported one says so in its yield; a yield in ml or kg is not a number of serves. */
export function portionsOf(r: { serves?: unknown; yield_qty?: unknown; yield_unit?: string | null }): number {
  const serves = num(r.serves) ?? 0, made = num(r.yield_qty) ?? 0, k = unitKey(r.yield_unit)
  return serves > 1 ? serves : made > 0 && (!k || k === 'each') ? made : serves > 0 ? serves : 1
}

export function recipeCost(r: { lines: CostLine[]; typed_total?: unknown; portions: number; price?: unknown }): RecipeCost {
  let sum = 0
  const missing: string[] = []
  for (const l of r.lines) {
    const c = lineUnitCost(l)
    if (c === null) missing.push(String(l.ingredient_name ?? '').trim() || 'An ingredient')
    else sum += c * (num(l.quantity) ?? 0) * (1 + (num(l.wastage_pct) ?? 0) / 100)
  }
  // A total the owner typed or imported stands while no ingredient has a cost of its own.
  const typed = num(r.typed_total), none = missing.length === r.lines.length
  const total = none ? (typed !== null && typed > 0 ? typed : null) : missing.length ? null : sum
  const each = total === null ? null : total / r.portions, price = num(r.price)
  return {
    total_cost: total, cost_per_serving: each, missing_costs: none && total !== null ? [] : missing,
    margin: each !== null && price !== null && price > 0 ? (price - each) / price * 100 : null,
    suggested_price: each !== null && each > 0 ? each / TARGET_COST_SHARE : null,
  }
}

type SavedRecipe = { serves?: unknown; yield_qty?: unknown; yield_unit?: string | null; total_cost?: unknown; cost_cents?: unknown; menu_price?: unknown; sell_price_cents?: unknown; recipe_ingredients?: CostLine[] | null }
/** A saved recipe with its figures worked out from what is saved now. Old saved margins are replaced, also where they are wrong in the row. */
export function withCost<R extends SavedRecipe>(r: R, productPrice: unknown): R & RecipeCost & { cost_per_serve: number | null; margin_percent: number | null; ingredient_count: number } {
  const lines = r.recipe_ingredients ?? [], cents = num(r.cost_cents), sell = num(r.sell_price_cents)
  const c = recipeCost({ lines, typed_total: num(r.total_cost) ?? (cents !== null ? cents / 100 : null), portions: portionsOf(r), price: num(productPrice) ?? num(r.menu_price) ?? (sell !== null ? sell / 100 : null) })
  return { ...r, ...c, cost_per_serve: c.cost_per_serving, margin_percent: c.margin, ingredient_count: lines.length }
}
