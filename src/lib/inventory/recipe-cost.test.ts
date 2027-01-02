// RECIPE-COST — what a recipe costs: from purchases, in the recipe's own unit, per serve, and unknown when it is unknown.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { asCents, costPerRecipeUnit, lineUnitCost, portionsOf, recipeCost, withCost } from './recipe-cost'

const db = vi.hoisted(() => ({ t: {} as Record<string, any[]>, fail: '' }))
function from(table: string) {
  const tests: Array<(r: any) => boolean> = []
  let patch: any = null
  const run = () => {
    if (db.fail === table) return { data: null, error: { message: 'boom' } }
    const hit = (db.t[table] ?? []).filter(r => tests.every(t => t(r)))
    if (patch) hit.forEach(r => Object.assign(r, patch))
    return { data: hit.map(r => ({ ...r, ...(table === 'recipes' ? { recipe_ingredients: (db.t.recipe_ingredients ?? []).filter(i => i.recipe_id === r.id).map(i => ({ ...i })) } : {}) })), error: null }
  }
  const q: any = { select: () => q, order: () => q, limit: () => q, range: () => q, update: (p: any) => { patch = p; return q },
    eq: (k: string, v: unknown) => { tests.push(r => r[k] === v); return q }, in: (k: string, v: unknown[]) => { tests.push(r => v.includes(r[k])); return q },
    maybeSingle: async () => { const r = run(); return { ...r, data: r.data?.[0] ?? null } }, then: (ok: any, no: any) => Promise.resolve(run()).then(ok, no) }
  return q
}
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => from(t) } }))
const paid = vi.hoisted(() => ({} as Record<string, number | null>))
vi.mock('@/lib/inventory/resolve-cost', () => ({ resolveCostBatch: async (_s: unknown, _b: string, _o: string, ids: string[]) => new Map(ids.map(i => [i, { cost: paid[i] ?? null }])) }))
import { refreshRecipeCost } from './recipe-cost-store'

const line = (o: object = {}) => ({ ingredient_name: 'Milk', quantity: 200, unit: 'ml', cost_per_unit: null, cost_cents: null, wastage_pct: 0, ...o })

describe('the sums', () => {
  it('a price per litre is a price per ml, without losing it to rounding', () => {
    expect(costPerRecipeUnit(2, 'ml', { name: 'Milk', unit: 'L' })).toEqual({ ok: true, cost: 0.002 })
    expect(costPerRecipeUnit(0.9, 'g', { name: 'Flour', unit: 'kg' })).toMatchObject({ cost: 0.0009 })
    expect(costPerRecipeUnit(24, 'each', { name: 'Cola', unit: 'each' })).toMatchObject({ cost: 24 })
    expect(costPerRecipeUnit(2, 'ml', { name: 'Milk', unit: 'kg' })).toMatchObject({ ok: false })
  })
  it('a cost under half a cent is not $0', () => {
    expect([asCents(0.002), asCents(0), asCents(1.5), asCents(null)]).toEqual([null, 0, 150, null])
    expect([lineUnitCost({ cost_cents: 0 }), lineUnitCost({ cost_cents: 250 }), lineUnitCost({ cost_cents: 0, cost_per_unit: 0.002 }), lineUnitCost({ cost_per_unit: 0 })]).toEqual([null, 2.5, 0.002, 0])
  })
  it('the cost of a tray is set against the price of a slice by the serve', () => {
    expect(recipeCost({ lines: [line({ quantity: 1, cost_per_unit: 8 })], portions: 4, price: 5 })).toMatchObject({ total_cost: 8, cost_per_serving: 2, margin: 60, suggested_price: 2 / 0.35 })
    expect([portionsOf({ serves: 4 }), portionsOf({ serves: 1, yield_qty: 12, yield_unit: 'muffins' }), portionsOf({ serves: 1, yield_qty: 500, yield_unit: 'ml' }), portionsOf({})]).toEqual([4, 12, 1, 1])
  })
  it('one unknown cost makes the total unknown, and is named', () => {
    expect(recipeCost({ lines: [line({ cost_per_unit: 0.002 }), line({ ingredient_name: 'Saffron' })], portions: 1, price: 5, typed_total: 9 })).toEqual({ total_cost: null, cost_per_serving: null, margin: null, suggested_price: null, missing_costs: ['Saffron'] })
  })
  it('a total the owner typed or imported stands while no ingredient has a cost', () => {
    expect(recipeCost({ lines: [line()], portions: 2, price: 10, typed_total: 4 })).toMatchObject({ total_cost: 4, cost_per_serving: 2, margin: 80, missing_costs: [] })
  })
  it('the live "Turmeric Latte Bowl" no longer shows a 100% margin on a cost of $0', () => {
    expect(withCost({ serves: 1, total_cost: null, cost_cents: null, menu_price: 9, cost_per_serve: 0, margin_percent: 100, margin: null, recipe_ingredients: [line({ ingredient_name: 'Granola' })] }, null)).toMatchObject({ margin: null, margin_percent: null, cost_per_serve: null, missing_costs: ['Granola'], ingredient_count: 1 })
  })
})

describe('recalculating a saved recipe', () => {
  beforeEach(() => {
    db.fail = ''; for (const k of Object.keys(paid)) delete paid[k]; vi.spyOn(console, 'error').mockImplementation(() => {})
    db.t = { pos_outlets: [{ id: 'o', business_id: 'b' }], recipes: [{ id: 'r', business_id: 'b', product_id: null, linked_product_id: 'latte', serves: 1, total_cost: null, margin: 99 }],
      pos_products: [{ id: 'milk', business_id: 'b', name: 'Milk', unit: 'L', price: 6 }, { id: 'latte', business_id: 'b', name: 'Latte', price: 5 }],
      recipe_ingredients: [{ id: 'l1', recipe_id: 'r', ...line({ product_id: 'milk', wastage_pct: 10 }) }, { id: 'l2', recipe_id: 'r', ...line({ ingredient_name: 'Coffee', quantity: 18, unit: 'g', cost_per_unit: 0.03, product_id: null }) }] }
  })
  it('uses what the milk was bought for, not the $6.00 it sells for', async () => {
    paid.milk = 2; const r = await refreshRecipeCost('r', 'b')
    expect(r.total_cost).toBeCloseTo(0.2 * 2 * 1.1 + 0.54); expect(r.margin).toBeCloseTo((5 - 0.98) / 5 * 100)
    expect(db.t.recipe_ingredients[0]).toMatchObject({ cost_per_unit: 0.002, cost_cents: null }); expect(db.t.recipes[0].total_cost).toBeCloseTo(0.98); expect(db.t.recipes[0].margin_percent).toBeCloseTo(80.4)
  })
  it('never bought and no cost typed: unknown, the old margin goes, and the selling price is not borrowed', async () => {
    const r = await refreshRecipeCost('r', 'b')
    expect(r).toMatchObject({ total_cost: null, margin: null, missing_costs: ['Milk'] }); expect(db.t.recipes[0]).toMatchObject({ total_cost: null, margin: null, margin_percent: null }); expect(db.t.recipe_ingredients[0].cost_per_unit).toBeNull()
  })
  it('a typed cost stands when the units cannot be turned into each other, and it says why', async () => {
    paid.milk = 2; db.t.pos_products[0].unit = 'kg'; db.t.recipe_ingredients[0].cost_per_unit = 0.004
    const r = await refreshRecipeCost('r', 'b'); expect(r.ingredients[0]).toMatchObject({ cost_per_unit: 0.004 }); expect(r.ingredients[0].why).toContain('without guessing')
  })
  it('another shop\'s recipe or a failed read changes nothing', async () => {
    await expect(refreshRecipeCost('r', 'other')).rejects.toThrow('could not be read'); db.fail = 'pos_products'
    await expect(refreshRecipeCost('r', 'b')).rejects.toThrow('could not be read'); expect(db.t.recipes[0].margin).toBe(99)
  })
})
