// RECIPE-WASTE — the week's margin after waste, in the real app on the pretend database. Run like till-flow.mjs.
import { p, BASE, FAKE, shot, step, see, rows, is, finish } from './till-browser.mjs'
const db = (m, t, q, b) => fetch(`${FAKE}/rest/v1/${t}${q}`, { method: m, headers: { apikey: 'stub', 'content-type': 'application/json' }, body: b && JSON.stringify(b) })
for (const t of ['recipe_waste_log', 'recipe_ingredients', 'recipes', 'pos_sale_items', 'pos_sales']) await db('DELETE', t, '?id=not.is.null')
const [a, z] = await rows('pos_products'), BIZ = a.business_id, now = new Date().toISOString(), id = n => `99999999-0000-4000-8000-00000000000${n}`
for (const x of [a, z]) await db('PATCH', 'pos_products', '?id=eq.' + x.id, { price: 5 })
await db('POST', 'recipes', '', [{ id: id(1), business_id: BIZ, name: 'Costed latte', linked_product_id: a.id, product_id: null, serves: 1, yield_qty: null, yield_unit: null, total_cost: null, cost_cents: null, menu_price: 5, sell_price_cents: null, is_active: true, deleted_at: null, cost_per_serve: 1 }, { id: id(2), business_id: BIZ, name: 'Mystery muffin', linked_product_id: z.id, product_id: null, serves: 1, yield_qty: null, yield_unit: null, total_cost: null, cost_cents: null, menu_price: 5, sell_price_cents: null, is_active: true, deleted_at: null, cost_per_serve: null }])
await db('POST', 'recipe_ingredients', '', [{ id: id(3), business_id: BIZ, recipe_id: id(1), ingredient_name: 'Beans', quantity: 1, unit: 'each', cost_per_unit: 1, cost_cents: 100, wastage_pct: 0, product_id: null }, { id: id(4), business_id: BIZ, recipe_id: id(2), ingredient_name: 'Flour', quantity: 1, unit: 'each', cost_per_unit: null, cost_cents: null, wastage_pct: 0, product_id: null }])
await db('POST', 'pos_sales', '', { id: id(5), business_id: BIZ, status: 'completed', total_amount: 550, created_at: now })
await db('POST', 'pos_sale_items', '', [{ id: id(6), business_id: BIZ, sale_id: id(5), product_id: a.id, product_name: 'L', quantity: 100, returned_quantity: 0, unit_price: 5, line_total: 500, created_at: now }, { id: id(7), business_id: BIZ, sale_id: id(5), product_id: z.id, product_name: 'M', quantity: 10, returned_quantity: 0, unit_price: 5, line_total: 50, created_at: now }])
const ask = (m, u, b) => p.evaluate(async ([m, u, b]) => { const r = await fetch(u, { method: m, headers: { 'content-type': 'application/json' }, body: b && JSON.stringify(b) }); return { s: r.status, d: await r.json() } }, [m, u, b])
await p.goto(BASE + '/dashboard/recipes', { waitUntil: 'domcontentloaded', timeout: 240000 }); await p.addLocatorHandler(p.getByText('Skip tour'), async l => { await l.click() }); await p.getByText('Costed latte').first().waitFor({ timeout: 120000 }).catch(async e => { await shot('open'); throw e })
await step('the sums', async () => {
  const r = await ask('GET', '/api/recipes/waste-impact?business_id=' + BIZ), of = n => r.d.effective_margins.find(x => x.name === n)
  is('status', r.s, 200); is('latte', [of('Costed latte').ingredient_cost, of('Costed latte').eff_margin_pct], [100, 80]); is('muffin', [of('Mystery muffin').ingredient_cost, of('Mystery muffin').eff_margin_pct], [null, null]); is('sales', r.d.revenue_total, 550)
})
await step('waste is costed by the server: serves yes, kilos no', async () => {
  // The live database stamps logged_at itself; the pretend one leaves it empty.
  const w = async (recipe_id, unit, n) => { const e = (await ask('POST', '/api/recipes/waste', { business_id: BIZ, recipe_id, wasted_quantity: n, unit, reason: 'Spillage', waste_cost: 999 })).d.entry; await db('PATCH', 'recipe_waste_log', '?id=eq.' + e?.id, { logged_at: new Date().toISOString() }); return e?.waste_cost }
  is('5 serves', await w(id(1), 'each', 5), 5); const r = await ask('GET', '/api/recipes/waste-impact?business_id=' + BIZ); is('79%', r.d.effective_margins.find(x => x.name === 'Costed latte').eff_margin_pct, 79); is('2 kg', await w(id(1), 'kg', 2), null)
})
await step('the page says what is not known', async () => { await p.reload({ waitUntil: 'domcontentloaded' }); await p.getByText('Costed latte').first().waitFor({ timeout: 90000 }); await p.getByText('Insights', { exact: false }).first().click(); await see('Recipe waste cost'); await see('cost not known'); await see('waste not costed'); await see('and 1 with no cost known'); await shot('insights') })
await finish()
