export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { allRows } from '@/lib/pos/read-all'
import { isStockTracked, type StockFlags } from '@/lib/products/availability'
import { fractionsOn, STOCK_ITEM_COLUMNS } from '@/lib/inventory/recipe-stock'
import { toStockUnits, type StockItem } from '@/lib/inventory/recipe-units'

/** M123 — what the recipe editor may pick from, which items have no recipe, and which recipe lines cannot be taken off stock, and why. */
async function _GET(_req: Request, _c: unknown, { businessId }: BusinessContext) {
  const [p, r] = await Promise.all([
    allRows(supabaseAdmin.from('pos_products').select(`${STOCK_ITEM_COLUMNS}, category`).eq('business_id', businessId).eq('is_active', true).is('deleted_at', null).order('id')),
    allRows(supabaseAdmin.from('recipes').select('id, name, product_id, linked_product_id, recipe_ingredients(ingredient_name, product_id, quantity, unit)').eq('business_id', businessId).eq('is_active', true).is('deleted_at', null).order('id')),
  ])
  if (p.error ?? r.error) return NextResponse.json({ error: 'This could not be read. Please try again.' }, { status: 500 })
  const items = (p.data ?? []) as unknown as Array<StockItem & StockFlags & { id: string; name: string; category: string | null }>
  const recipes = (r.data ?? []) as unknown as Array<{ id: string; name: string; product_id: string | null; linked_product_id: string | null; recipe_ingredients: Array<{ ingredient_name: string; product_id: string | null; quantity: number; unit: string | null }> | null }>
  const has = new Set(recipes.filter(x => x.recipe_ingredients?.length).flatMap(x => [x.product_id, x.linked_product_id])), by = new Map(items.map(i => [i.id, i])), name = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name)
  return NextResponse.json({
    fractions_on: fractionsOn(),
    stock_items: items.filter(isStockTracked).sort(name).map(({ id, name, unit, purchase_uom, purchase_uom_qty, weight, weight_unit, volume, volume_unit }) => ({ id, name, unit, purchase_uom, purchase_uom_qty, weight, weight_unit, volume, volume_unit })),
    // An item that is counted itself (a bottle of juice) is sold as it is. One that is not counted is made here, and needs a recipe to take anything off stock.
    no_recipe: items.filter(i => !isStockTracked(i) && !has.has(i.id)).sort(name).map(i => ({ id: i.id, name: i.name, category: i.category })),
    sold_as_is: items.filter(i => isStockTracked(i) && !has.has(i.id)).length,
    not_sold: recipes.filter(x => !x.product_id && !x.linked_product_id).map(x => ({ id: x.id, name: x.name })),
    lines: recipes.flatMap(x => (x.recipe_ingredients ?? []).flatMap(l => {
      const item = l.product_id ? by.get(l.product_id) : undefined
      if (!item) return [{ recipe: x.name, ingredient: l.ingredient_name, why: 'It is not linked to a stock item.' }]
      if (!isStockTracked(item)) return [{ recipe: x.name, ingredient: l.ingredient_name, why: `Stock is not counted for ${item.name}.` }]
      const t = toStockUnits(Number(l.quantity), l.unit, item)
      return t.ok ? [] : [{ recipe: x.name, ingredient: l.ingredient_name, why: t.why }]
    })),
  })
}
export const GET = withBusinessContext('pos/recipes/coverage', _GET)
