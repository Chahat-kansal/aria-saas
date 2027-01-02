import { allRows, allRowsFor } from '@/lib/pos/read-all'
import type { SupabaseClient } from '@supabase/supabase-js'
import { resolveOutletId } from '@/lib/inventory/outlet-stock'
import { STOCK_ITEM_COLUMNS, fractionsOn } from '@/lib/inventory/recipe-stock'
import { toStockUnits, type StockItem } from '@/lib/inventory/recipe-units'
import { lineUnitCost } from '@/lib/inventory/recipe-cost'

// INV-AVT — theoretical-vs-actual food cost variance. Read-only computation; no writes.
// THEORETICAL: recipe_ingredients.quantity × units_sold (completed sales) = expected ingredient usage.
// ACTUAL: pos_stock_adjustments (reason LIKE recipe_depletion%) + pos_waste_log for those ingredients in period.
// GAP = theoretical − actual. Positive = under-consumed vs spec; negative = over-consumed (over-portion / loss).
// GROUNDING-TEETH: compute only where recipe + sales + depletion history coexist. No recipe → 'no recipe'.
// No sales → 'no_sales'. No depletion history → 'depletion_not_tracked' (INV-7 may be new).
// CENTS-SAFE: recipe_ingredients.cost_cents = CENTS (÷100 → $); cost_per_unit is already DOLLARS.

//
// STOCK-PROOF (2 Jan 2027) — what was wrong, all of it in the one direction that blames staff for over-portioning:
//  - an ingredient used by several recipes (milk) had ALL its use counted against EACH of them, and the total added it up once per recipe.
//    Its use is now shared out by how much each recipe should have taken, so the parts add up to what really went.
//  - `serves` was ignored (the till divides by it), returned items kept their full revenue, and a cost per gram was rounded to $0.00.
//  - sales came from every outlet, and what was used from one. A sale with no outlet belongs to the default one, as it does at the till.
//  - with fractional stock on, grams in the recipe were compared with kilos on the shelf. Both are now in the shelf's unit, or not compared.
//  - a read that failed became "no recipes", "no sales" or "nothing used". It throws now.
const round2 = (n: number) => Math.round(n * 100) / 100
const round3 = (n: number) => Math.round(n * 1000) / 1000
const need = <T>(r: { data: T | null; error: { message: string } | null }, what: string): T => { if (r.error || !r.data) throw new Error(`food cost: ${what} could not be read: ${r.error?.message ?? 'no answer'}`); return r.data }

export interface AvTIngredientLine {
  ingredient_id: string | null
  ingredient_name: string
  unit: string
  theoretical_qty: number          // recipe spec × units_sold (incl. wastage_pct)
  actual_qty: number               // pos_stock_adjustments depletion + pos_waste_log
  gap_qty: number                  // theoretical − actual; + = under-consumed; − = over-consumed
  unit_cost_dollars: number | null // cost_cents ÷ 100 (priority) or cost_per_unit; null = no cost on record
  gap_dollars: number | null       // gap_qty × unit_cost; null if cost unknown
  direction: 'over' | 'under' | 'exact'
  not_comparable?: string          // why the recipe's unit cannot be turned into the unit the stock is counted in; then actual and gap are not figures
  depletion_events: number         // pos_stock_adjustments recipe_depletion row count for this ingredient
}

export interface AvTProductResult {
  product_id: string
  product_name: string
  recipe_id: string
  recipe_name: string
  units_sold: number
  theoretical_cost_dollars: number | null  // null if any ingredient has no resolved cost
  actual_cost_dollars: number | null
  gap_dollars: number | null               // + = under-spent vs spec; − = over-spent; null if costs unknown
  gap_pct: number | null                   // gap_dollars / actual_cost × 100
  revenue_dollars: number | null
  food_cost_pct: number | null             // actual_ingredient_cost / revenue × 100
  ingredients: AvTIngredientLine[]
  status: 'computed' | 'no_sales' | 'depletion_not_tracked' | 'no_linked_ingredients'
  thin_data: boolean
  thin_reason: string | null
}

export interface AvTResult {
  period_label: string
  computed_at: string
  product_results: AvTProductResult[]
  recipes_unlinked: number          // recipes that exist but have no product_id or linked_product_id
  total_gap_dollars: number | null  // summed across all computed products; null if no costed results
}

/** cost_cents (CENTS) → dollars takes priority over cost_per_unit (already dollars). */
function ingUnitCost(cost_cents: number | null, cost_per_unit: number | null): number | null {
  return lineUnitCost({ cost_cents, cost_per_unit }) // the exact cost first: whole cents made $0.0018 a gram $0.00
}

export async function computeAvT(
  sb: SupabaseClient,
  businessId: string,
  outletId: string | null,
  rangeStart: string,
  rangeEnd: string,
  periodLabel: string,
): Promise<AvTResult> {
  // 1. Active recipes for this business
  const recipes = need(await allRows(sb.from('recipes')
    .select('id, name, product_id, linked_product_id, serves')
    .eq('business_id', businessId).is('deleted_at', null).eq('is_active', true).order('id')), 'recipes') as Array<{ id: string; name: string; product_id: string | null; linked_product_id: string | null; serves: number | null }>
  const linked = recipes.filter(r => r.product_id || r.linked_product_id)
  const unlinkCount = recipes.length - linked.length

  if (!linked.length) {
    return { period_label: periodLabel, computed_at: new Date().toISOString(), product_results: [], recipes_unlinked: unlinkCount, total_gap_dollars: null }
  }

  // 2. Units sold + revenue per linked-product in period (completed sales only, excl. voided)
  const linkedPids = linked.map(r => (r.product_id ?? r.linked_product_id) as string)
  const mainOutlet = outletId ? await resolveOutletId(sb, businessId) : null
  const here = (o: string | null | undefined) => !outletId || (o ?? mainOutlet) === outletId
  const saleRows = need(await allRowsFor(linkedPids, some => sb.from('pos_sale_items')
    .select('product_id, quantity, returned_quantity, line_total, pos_sales!inner(business_id, created_at, status, outlet_id)')
    .eq('pos_sales.business_id', businessId).eq('pos_sales.status', 'completed')
    .gte('pos_sales.created_at', rangeStart).lte('pos_sales.created_at', rangeEnd)
    .in('product_id', some).order('id')), 'sales')
  const soldMap = new Map<string, { units: number; revenue: number; lines: number }>()
  for (const it of saleRows as unknown as Array<{ product_id: string | null; quantity: number | null; returned_quantity: number | null; line_total: number | null; pos_sales: { outlet_id: string | null } | null }>) {
    if (!it.product_id || !here(it.pos_sales?.outlet_id)) continue
    const net = (Number(it.quantity) || 0) - (Number(it.returned_quantity) || 0)
    if (net <= 0) continue
    const cur = soldMap.get(it.product_id) ?? { units: 0, revenue: 0, lines: 0 }
    cur.units += net; cur.lines++; cur.revenue += (Number(it.line_total) || 0) * net / (Number(it.quantity) || net)
    soldMap.set(it.product_id, cur)
  }

  // 3. Recipe ingredients for all linked recipes
  const recipeIds = linked.map(r => r.id)
  const ingsRaw = need(await allRowsFor(recipeIds, some => sb.from('recipe_ingredients')
    .select('recipe_id, product_id, ingredient_name, quantity, unit, cost_cents, cost_per_unit, wastage_pct')
    .in('recipe_id', some).order('id')), 'ingredients')
  const ingsByRecipe = new Map<string, Array<Record<string, unknown>>>()
  for (const i of ingsRaw as Array<Record<string, unknown>>) {
    const rid = i.recipe_id as string
    const arr = ingsByRecipe.get(rid) ?? []; arr.push(i); ingsByRecipe.set(rid, arr)
  }

  // 4. Actual depletion (recipe_depletion adjustments + waste log) for ingredient products in period
  const ingPids = [...new Set(ingsRaw.map((i: Record<string, unknown>) => i.product_id as string | null).filter(Boolean) as string[])]
  const depMap = new Map<string, { qty: number; events: number }>()
  const wasteQtyMap = new Map<string, number>()
  if (ingPids.length) {
    const depRows = need(await allRowsFor(ingPids, some => sb.from('pos_stock_adjustments')
      .select('product_id, adjustment_qty, outlet_id')
      .eq('business_id', businessId).ilike('reason', 'recipe_depletion%')
      .gte('created_at', rangeStart).lte('created_at', rangeEnd)
      .in('product_id', some).order('id')), 'what the recipes used')
    for (const d of depRows as Array<{ product_id: string; adjustment_qty: number; outlet_id: string | null }>) {
      if (!here(d.outlet_id)) continue
      const cur = depMap.get(d.product_id) ?? { qty: 0, events: 0 }
      cur.qty += Math.abs(Number(d.adjustment_qty) || 0); cur.events++
      depMap.set(d.product_id, cur)
    }
    const wRows = need(await allRowsFor(ingPids, some => sb.from('pos_waste_log')
      .select('product_id, quantity')
      .eq('business_id', businessId).gte('recorded_at', rangeStart).lte('recorded_at', rangeEnd)
      .in('product_id', some).order('id')), 'waste')
    for (const w of wRows as Array<{ product_id: string | null; quantity: number }>) {
      if (!w.product_id) continue
      wasteQtyMap.set(w.product_id, (wasteQtyMap.get(w.product_id) ?? 0) + (Number(w.quantity) || 0))
    }
  }

  // 4b. What each recipe line should have taken, in the unit its use is written down in, and each line's share of the ingredient's real use.
  const items = new Map<string, StockItem>()
  if (ingPids.length && fractionsOn()) {
    for (const p of need(await allRowsFor(ingPids, some => sb.from('pos_products').select(STOCK_ITEM_COLUMNS).eq('business_id', businessId).in('id', some).order('id')), 'stock items') as unknown as Array<StockItem & { id: string }>) items.set(p.id, p)
  }
  const planned = new Map<Record<string, unknown>, { inRecipe: number; qty: number; why: string | null }>(), plannedOf = new Map<string, number>()
  for (const r of linked) {
    const units = soldMap.get((r.product_id ?? r.linked_product_id) as string)?.units ?? 0
    if (units > 0) for (const i of ingsByRecipe.get(r.id) ?? []) {
      if (!i.product_id) continue
      const inRecipe = (Number(i.quantity) || 0) * units / (Number(r.serves) || 1) * (1 + (Number(i.wastage_pct) || 0) / 100)
      const t = fractionsOn() && inRecipe > 0 ? toStockUnits(inRecipe, i.unit as string | null, items.get(i.product_id as string) ?? {}) : null
      const qty = t ? (t.ok ? t.amount : 0) : inRecipe
      planned.set(i, { inRecipe, qty, why: t && !t.ok ? t.why : null })
      plannedOf.set(i.product_id as string, (plannedOf.get(i.product_id as string) ?? 0) + qty)
    }
  }

  // 5. Per-recipe AvT computation
  const product_results: AvTProductResult[] = []
  let totalGap = 0; let hasGapData = false

  for (const recipe of linked) {
    const pid = (recipe.product_id ?? recipe.linked_product_id) as string
    const sold = soldMap.get(pid)
    const ings = ingsByRecipe.get(recipe.id) ?? []
    const linkedIngs = ings.filter(i => i.product_id)

    if (!sold || sold.units === 0) {
      product_results.push({
        product_id: pid, product_name: pid, recipe_id: recipe.id, recipe_name: recipe.name,
        units_sold: 0, theoretical_cost_dollars: null, actual_cost_dollars: null, gap_dollars: null,
        gap_pct: null, revenue_dollars: null, food_cost_pct: null, ingredients: [],
        status: 'no_sales', thin_data: false, thin_reason: 'No sales in this period',
      }); continue
    }
    if (!linkedIngs.length) {
      product_results.push({
        product_id: pid, product_name: pid, recipe_id: recipe.id, recipe_name: recipe.name,
        units_sold: sold.units, theoretical_cost_dollars: null, actual_cost_dollars: null, gap_dollars: null,
        gap_pct: null, revenue_dollars: round2(sold.revenue), food_cost_pct: null, ingredients: [],
        status: 'no_linked_ingredients', thin_data: false, thin_reason: 'No stock-linked ingredients in recipe',
      }); continue
    }

    const hasDepletion = linkedIngs.some(i => (depMap.get(i.product_id as string)?.events ?? 0) > 0)
    const ingLines: AvTIngredientLine[] = []
    let theoCost = 0; let actualCost = 0; let gapCost = 0; let allCosts = true

    for (const ing of linkedIngs) {
      const ingPid = ing.product_id as string
      const plan = planned.get(ing)!, all = plannedOf.get(ingPid) ?? 0, share = all > 0 ? plan.qty / all : 0
      const recipeCost = ingUnitCost(ing.cost_cents as number | null, ing.cost_per_unit as number | null)
      // The recipe's cost is per recipe unit: $0.0018 a gram is $1.80 a kilo.
      const unitCost = plan.why || recipeCost == null ? null : plan.qty > 0 ? recipeCost * plan.inRecipe / plan.qty : recipeCost
      const theoQty = round3(plan.why ? plan.inRecipe : plan.qty)
      const actualQty = plan.why ? 0 : round3(((depMap.get(ingPid)?.qty ?? 0) + (wasteQtyMap.get(ingPid) ?? 0)) * share)
      const gapQty = plan.why ? 0 : round3(theoQty - actualQty)
      const gapDollars = unitCost != null ? round2(gapQty * unitCost) : null
      const direction: 'over' | 'under' | 'exact' = Math.abs(gapQty) < 0.001 ? 'exact' : gapQty > 0 ? 'under' : 'over'
      if (unitCost != null) {
        theoCost = round2(theoCost + round2(theoQty * unitCost))
        actualCost = round2(actualCost + round2(actualQty * unitCost))
        gapCost = round2(gapCost + (gapDollars ?? 0))
      } else { allCosts = false }
      ingLines.push({
        ingredient_id: ingPid, ingredient_name: (ing.ingredient_name as string | null) ?? 'Ingredient',
        unit: (!plan.why && items.get(ingPid)?.unit) || (ing.unit as string) || '', theoretical_qty: theoQty, actual_qty: actualQty, gap_qty: gapQty,
        unit_cost_dollars: unitCost, gap_dollars: gapDollars, direction,
        depletion_events: Math.round((depMap.get(ingPid)?.events ?? 0) * share),
        ...(plan.why ? { not_comparable: plan.why } : {}),
      })
    }

    const theoCostFinal = allCosts ? round2(theoCost) : null
    const actualCostFinal = allCosts ? round2(actualCost) : null
    const gapDollarsFinal = allCosts ? round2(gapCost) : null
    const totalDepEvents = ingLines.reduce((s, l) => s + l.depletion_events, 0)
    const expectedEvents = sold.lines * linkedIngs.length // one sale line writes one line of use per ingredient, however many were bought
    const cannot = [...new Set(ingLines.flatMap(l => l.not_comparable ?? []))]
    const thinData = cannot.length > 0 || !hasDepletion || totalDepEvents < expectedEvents * 0.5
    const thinReason = cannot.length ? cannot.join(' ') : !hasDepletion
      ? 'No depletion events for this period — INV-7 recipe depletion may not have run for these sales yet'
      : thinData
        ? `Only ${totalDepEvents} depletion event${totalDepEvents !== 1 ? 's' : ''} recorded vs ${sold.units} unit${sold.units !== 1 ? 's' : ''} sold in ${sold.lines} sale${sold.lines !== 1 ? 's' : ''} — AvT may understate actual consumption`
        : null
    const foodCostPct = actualCostFinal != null && sold.revenue > 0 ? round2((actualCostFinal / sold.revenue) * 100) : null
    const gapPct = gapDollarsFinal != null && actualCostFinal != null && actualCostFinal > 0 ? round2((gapDollarsFinal / actualCostFinal) * 100) : null

    if (gapDollarsFinal != null) { totalGap = round2(totalGap + gapDollarsFinal); hasGapData = true }
    product_results.push({
      product_id: pid, product_name: pid, recipe_id: recipe.id, recipe_name: recipe.name,
      units_sold: sold.units, theoretical_cost_dollars: theoCostFinal, actual_cost_dollars: actualCostFinal,
      gap_dollars: gapDollarsFinal, gap_pct: gapPct, revenue_dollars: round2(sold.revenue),
      food_cost_pct: foodCostPct, ingredients: ingLines,
      status: hasDepletion ? 'computed' : 'depletion_not_tracked',
      thin_data: thinData, thin_reason: thinReason,
    })
  }

  // 6. Resolve real product names (initial value was placeholder pid)
  const allPids = product_results.map(r => r.product_id).filter(Boolean)
  if (allPids.length) {
    const { data: prods } = await allRowsFor(allPids, some => sb.from('pos_products').select('id, name').in('id', some).order('id'))
    const pnames = new Map((prods ?? []).map(p => [p.id as string, p.name as string]))
    for (const r of product_results) { const n = pnames.get(r.product_id); if (n) r.product_name = n }
  }

  return {
    period_label: periodLabel, computed_at: new Date().toISOString(),
    product_results, recipes_unlinked: unlinkCount,
    total_gap_dollars: hasGapData ? round2(totalGap) : null,
  }
}
