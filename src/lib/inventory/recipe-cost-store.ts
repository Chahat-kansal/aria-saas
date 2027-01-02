/** RECIPE-COST — brings a recipe's costs up to date from what its ingredients were bought for, and saves them. Server only; the caller has checked the owner. */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { allRowsFor } from '@/lib/pos/read-all'
import { must } from '@/lib/db/saved'
import { resolveCostBatch } from '@/lib/inventory/resolve-cost'
import { resolveOutletId } from '@/lib/inventory/outlet-stock'
import { STOCK_ITEM_COLUMNS } from '@/lib/inventory/recipe-stock'
import type { StockItem } from '@/lib/inventory/recipe-units'
import { asCents, costPerRecipeUnit, lineUnitCost, withCost, type RecipeCost } from '@/lib/inventory/recipe-cost'

type Line = { id: string; ingredient_name: string; quantity: number; unit: string | null; cost_per_unit: number | null; cost_cents: number | null; product_id: string | null; wastage_pct: number | null }
export interface CostedLine { id: string; cost_per_unit: number | null; effective_cost_per_unit: number | null; why?: string }

/** What the made items sell for, by recipe. */
export async function pricesFor(businessId: string, recipes: Array<{ linked_product_id?: string | null; product_id?: string | null }>): Promise<(r: { linked_product_id?: string | null; product_id?: string | null }) => number | null> {
  const ids = recipes.map(r => r.linked_product_id ?? r.product_id).filter(Boolean)
  const { data, error } = ids.length ? await allRowsFor(ids, some => supabaseAdmin.from('pos_products').select('id, price').eq('business_id', businessId).in('id', some).order('id')) : { data: [], error: null }
  if (error) throw new Error('prices could not be read: ' + error.message)
  const price = new Map((data ?? []).map(p => [p.id as string, p.price as number | null]))
  return r => price.get((r.linked_product_id ?? r.product_id) as string) ?? null
}

export async function refreshRecipeCost(recipeId: string, businessId: string): Promise<RecipeCost & { ingredients: CostedLine[] }> {
  const { data: recipe, error } = await supabaseAdmin.from('recipes')
    .select('id, product_id, linked_product_id, serves, yield_qty, yield_unit, total_cost, cost_cents, menu_price, sell_price_cents, recipe_ingredients(id, ingredient_name, quantity, unit, cost_per_unit, cost_cents, product_id, wastage_pct)')
    .eq('id', recipeId).eq('business_id', businessId).maybeSingle()
  if (error || !recipe) throw new Error('the recipe could not be read: ' + (error?.message ?? 'not found'))
  const lines = (recipe.recipe_ingredients ?? []) as unknown as Line[], ids = [...new Set(lines.map(l => l.product_id).filter((x): x is string => !!x))]
  const items = new Map<string, StockItem>()
  if (ids.length) {
    const read = await allRowsFor(ids, some => supabaseAdmin.from('pos_products').select(STOCK_ITEM_COLUMNS).eq('business_id', businessId).in('id', some).order('id'))
    if (read.error) throw new Error('the stock items could not be read: ' + read.error.message)
    for (const p of (read.data ?? []) as unknown as Array<StockItem & { id: string }>) items.set(p.id, p)
  }
  const bought = ids.length ? await resolveCostBatch(supabaseAdmin, businessId, await resolveOutletId(supabaseAdmin, businessId), ids) : new Map()

  const out: CostedLine[] = []
  for (const l of lines) {
    const item = l.product_id ? items.get(l.product_id) : undefined, paid = l.product_id ? bought.get(l.product_id)?.cost ?? null : null
    const fresh = item && paid !== null ? costPerRecipeUnit(paid, l.unit, item) : null
    // No purchase cost, or a unit that cannot be turned into the shelf's: what the owner typed stands.
    const cost = fresh?.ok ? fresh.cost : lineUnitCost(l)
    if (cost !== null && (cost !== l.cost_per_unit || asCents(cost) !== l.cost_cents)) {
      must(await supabaseAdmin.from('recipe_ingredients').update({ cost_per_unit: cost, cost_cents: asCents(cost) }).eq('id', l.id).eq('recipe_id', recipeId), 'recipe_ingredients update')
      l.cost_per_unit = cost; l.cost_cents = asCents(cost)
    }
    out.push({ id: l.id, cost_per_unit: cost, effective_cost_per_unit: cost === null ? null : cost * (1 + (Number(l.wastage_pct) || 0) / 100), ...(fresh && !fresh.ok ? { why: fresh.why } : {}) })
  }
  const c = withCost({ ...recipe, recipe_ingredients: lines }, (await pricesFor(businessId, [recipe]))(recipe)), now = new Date().toISOString()
  must(await supabaseAdmin.from('recipes').update({
    total_cost: c.total_cost, cost_per_serve: c.cost_per_serving, suggested_price: c.suggested_price, margin: c.margin, margin_percent: c.margin,
    ...(c.total_cost !== null ? { last_cost_updated_at: now } : {}), updated_at: now,
  }).eq('id', recipeId).eq('business_id', businessId), 'recipes update')
  return { total_cost: c.total_cost, cost_per_serving: c.cost_per_serving, margin: c.margin, suggested_price: c.suggested_price, missing_costs: c.missing_costs, ingredients: out }
}
