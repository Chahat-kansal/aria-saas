/**
 * RECIPE-WASTE (3 Jan 2027) — what a recipe kept after ingredients and waste, over a week. Pure.
 * The page took a week of sales and took off the ingredients for ONE batch: 100 coffees for $500 at $1 each read 99.8%, and is 80%. A recipe whose
 * cost is not known read 100%. Waste logged as "2 kg" was costed as two serves.
 */
import { withCost } from './recipe-cost'

type Recipe = Parameters<typeof withCost>[0] & { id: string; name: string; linked_product_id?: string | null }
export interface SoldLine { product_id: string | null; quantity: unknown; returned_quantity?: unknown; line_total: unknown }
export interface WasteLine { recipe_id: string | null; waste_cost: unknown }
export interface RecipeWeek { id: string; name: string; revenue: number; units_sold: number; ingredient_cost: number | null; waste_cost: number; waste_uncosted: number; eff_margin_pct: number | null; base_margin_pct: number | null }

/** Is "3 <unit>" a number of serves? Kilos and litres are not, and what they cost is not known. */
export const isServes = (unit: string | null | undefined): boolean => /^(|each|ea|x|serves?|servings?|portions?|items?|pieces?|pcs?|units?|plates?|cups?|slices?)$/.test(String(unit ?? '').trim().toLowerCase())
export const wasteCost = (perServe: number | null, qty: unknown, unit: string | null | undefined): number | null =>
  perServe !== null && isServes(unit) && Number(qty) >= 0 ? Math.round(perServe * Number(qty) * 100) / 100 : null

export function recipeWeek(recipes: Recipe[], sold: SoldLine[], waste: WasteLine[], priceOf: (r: Recipe) => number | null): { recipes: RecipeWeek[]; revenue_total: number; waste_cost_total: number; waste_uncosted: number } {
  const by = new Map<string, { money: number; units: number }>()
  for (const l of sold) {
    const qty = Number(l.quantity) || 0, net = qty - (Number(l.returned_quantity) || 0); if (!l.product_id || qty === 0) continue
    const at = by.get(l.product_id) ?? { money: 0, units: 0 }
    at.units += net; at.money += (Number(l.line_total) || 0) * net / qty /* what came back takes its money with it */; by.set(l.product_id, at)
  }
  const thrown = (id?: string) => { const w = waste.filter(x => id === undefined || x.recipe_id === id); return { cost: w.reduce((s, x) => s + (Number(x.waste_cost) || 0), 0), uncosted: w.filter(x => x.waste_cost === null || x.waste_cost === undefined).length } }
  const rows = recipes.map((r): RecipeWeek => {
    const s = (r.linked_product_id && by.get(r.linked_product_id)) || { money: 0, units: 0 }, c = withCost(r, priceOf(r)), w = thrown(r.id)
    const ingredients = c.cost_per_serving === null ? null : c.cost_per_serving * s.units
    // Waste that is not costed would make the margin look better than it is, so then it is not known either.
    const eff = ingredients === null || w.uncosted > 0 || s.money <= 0 ? null : (s.money - ingredients - w.cost) / s.money * 100
    return { id: r.id, name: r.name, revenue: s.money, units_sold: s.units, ingredient_cost: ingredients, waste_cost: w.cost, waste_uncosted: w.uncosted, eff_margin_pct: eff === null ? null : Math.round(eff), base_margin_pct: c.margin === null ? null : Math.round(c.margin) }
  })
  const all = thrown(), products = new Set(recipes.map(r => r.linked_product_id).filter(Boolean)) // two recipes for one product are still one lot of sales
  return { recipes: rows, revenue_total: [...products].reduce((t, p) => t + (by.get(p as string)?.money ?? 0), 0), waste_cost_total: all.cost, waste_uncosted: all.uncosted }
}
