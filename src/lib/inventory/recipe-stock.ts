/**
 * M123 — takes a sold item's ingredients off stock. Runs after the till has its answer (create-sale.ts, inside waitUntil), never throws, and a
 * recipe with a problem is logged and skipped. OFF until the stock columns hold fractions (docs/aria/ddl-pack/20 and 33): then set
 * ARIA_FRACTIONAL_STOCK=on. Off, the sale does exactly what it did before this file existed.
 */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { allRowsFor } from '@/lib/pos/read-all'
import { isStockTracked, type StockFlags } from '@/lib/products/availability'
import { adjustOutletStock } from './outlet-stock'
import { ingredientsFor, type RecipeForStock, type StockItem } from './recipe-units'

export const fractionsOn = (): boolean => process.env.ARIA_FRACTIONAL_STOCK === 'on'
export const STOCK_ITEM_COLUMNS = 'id, name, unit, purchase_uom, purchase_uom_qty, weight, weight_unit, volume, volume_unit, track_stock, track_inventory'

export async function takeIngredients(businessId: string, saleId: string, outletId: string | null, sold: Array<{ product_id: string; quantity: number }>): Promise<void> {
  try {
    const ids = [...new Set(sold.map(s => s.product_id))]
    if (!ids.length) return
    const list = ids.join(',')
    const { data, error } = await supabaseAdmin.from('recipes').select('product_id, linked_product_id, serves, recipe_ingredients(product_id, ingredient_name, quantity, unit, wastage_pct)')
      .eq('business_id', businessId).eq('is_active', true).is('deleted_at', null).or(`product_id.in.(${list}),linked_product_id.in.(${list})`)
    if (error) throw new Error(error.message)
    const recipes = (data ?? []) as unknown as RecipeForStock[], want = [...new Set(recipes.flatMap(r => (r.recipe_ingredients ?? []).flatMap(i => (i.product_id ? [i.product_id] : []))))]
    if (!want.length) return
    const q = await allRowsFor(want, some => supabaseAdmin.from('pos_products').select(STOCK_ITEM_COLUMNS).eq('business_id', businessId).in('id', some).order('id'))
    if (q.error) throw new Error(q.error.message)
    const items = new Map(((q.data ?? []) as unknown as Array<StockItem & StockFlags & { id: string }>).filter(isStockTracked).map(p => [p.id, p]))
    const { take, problems } = ingredientsFor(sold, recipes, items)
    if (problems.length) console.warn('[recipe-stock] not taken off stock:', { businessId, saleId, problems: [...new Set(problems)] })
    for (const [productId, amount] of take) {
      const { error: e } = await supabaseAdmin.rpc('decrement_stock_quantity', { p_product_id: productId, p_amount: amount })
      if (e) { console.error('[recipe-stock] stock not reduced:', { businessId, saleId, productId, error: e.message }); continue }
      await adjustOutletStock(supabaseAdmin, { businessId, outletId, productId, delta: -amount })
      const { error: l } = await supabaseAdmin.from('pos_stock_adjustments').insert({ business_id: businessId, product_id: productId, outlet_id: outletId, adjustment_qty: -amount, reason: 'recipe_depletion:sale', adjusted_by: `Sale ${saleId}` })
      if (l) console.error('[recipe-stock] stock line not written:', { businessId, saleId, productId, error: l.message })
    }
  } catch (e) { console.error('[recipe-stock] ingredients not taken (the sale stands):', { businessId, saleId, error: (e as Error).message }) }
}
