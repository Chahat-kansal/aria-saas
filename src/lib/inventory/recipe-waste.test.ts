// RECIPE-WASTE — a week of sales against what it took to make them.
import { describe, expect, it } from 'vitest'
import { isServes, recipeWeek, wasteCost } from './recipe-waste'
const line = (cost_per_unit: number | null, quantity = 1) => ({ ingredient_name: 'Beans', quantity, cost_per_unit, cost_cents: null, wastage_pct: 0 })
const recipe = (o: object = {}) => ({ id: 'r', name: 'Flat White', linked_product_id: 'p', serves: 1, recipe_ingredients: [line(1)], ...o }) as never
const run = (r: never[], sold: object[], waste: object[] = []) => recipeWeek(r, sold as never, waste as never, () => 5)
const sold = (quantity: number, o: object = {}) => ({ product_id: 'p', quantity, returned_quantity: 0, line_total: quantity * 5, ...o })

describe('what a recipe kept this week', () => {
  it('100 coffees for $500 at $1 each is 80%, not 99.8%', () => {
    expect(run([recipe()], [sold(60), sold(40)]).recipes[0]).toMatchObject({ revenue: 500, units_sold: 100, ingredient_cost: 100, eff_margin_pct: 80, base_margin_pct: 80 })
  })
  it('a tray of 12 is costed by the slice', () => { expect(run([recipe({ serves: 12, recipe_ingredients: [line(24)] })], [sold(10)]).recipes[0]).toMatchObject({ ingredient_cost: 20, eff_margin_pct: 60 }) })
  it('waste comes off, and a return takes its money and its ingredients with it', () => {
    expect(run([recipe()], [sold(10, { returned_quantity: 2 })], [{ recipe_id: 'r', waste_cost: 4 }]).recipes[0]).toMatchObject({ revenue: 40, units_sold: 8, ingredient_cost: 8, waste_cost: 4, eff_margin_pct: 70 })
  })
  it('not known is not 100%: no ingredient cost, or waste with no cost', () => {
    expect(run([recipe({ recipe_ingredients: [line(null)] })], [sold(10)]).recipes[0]).toMatchObject({ ingredient_cost: null, eff_margin_pct: null, base_margin_pct: null })
    const w = run([recipe()], [sold(10)], [{ recipe_id: 'r', waste_cost: null }, { recipe_id: 'r', waste_cost: 3 }]); expect(w.recipes[0]).toMatchObject({ eff_margin_pct: null, waste_uncosted: 1 }); expect(w).toMatchObject({ waste_cost_total: 3, waste_uncosted: 1 })
  })
  it('two recipes for one product are one lot of sales', () => { expect(run([recipe(), recipe({ id: 'r2' })], [sold(10)]).revenue_total).toBe(50) })
  it('waste is costed by the serve; kilos are not serves', () => {
    expect([isServes('each'), isServes('Serves'), isServes(''), isServes('kg'), isServes('ml')]).toEqual([true, true, true, false, false])
    expect([wasteCost(1.5, 3, 'each'), wasteCost(1.5, 2, 'kg'), wasteCost(null, 2, 'each'), wasteCost(0, 2, 'each')]).toEqual([4.5, null, null, 0])
  })
})
