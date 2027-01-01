// MS-PRICE — customer prices, spoken alerts and prices elsewhere, in the real app on the pretend database. Run like till-flow.mjs.
import { p, c, BASE, FAKE, shot, step, tap, see, rows, until, is, add, finish } from './till-browser.mjs'
const db = (m, t, q, b) => fetch(`${FAKE}/rest/v1/${t}${q}`, { method: m, headers: { apikey: 'stub', 'content-type': 'application/json' }, body: b && JSON.stringify(b) })
const wide = async what => is(what + ' fits', await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true)
const go = async (path, text) => { await p.goto(BASE + path, { waitUntil: 'domcontentloaded', timeout: 240000 }); await p.getByText(text).first().waitFor({ timeout: 90000 }); await p.waitForTimeout(1500) }
await c.addInitScript(() => { window.__said = []; Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: { speak: u => window.__said.push(u.text) } }) })
const product = (await rows('pos_products'))[2], customer = (await rows('pos_customers'))[0], BIZ = product.business_id
for (const t of ['pos_price_lists', 'pos_price_list_items', 'pos_customer_groups', 'pos_promotions', 'pos_market_price_cache', 'competitor_price_cache', 'scheduled_price_changes', 'pos_scheduled_price_changes']) await db('DELETE', t, '?id=not.is.null')
await db('POST', 'pos_customer_groups', '', { business_id: BIZ, name: 'Trade', discount_percent: 0 }); const group = (await rows('pos_customer_groups'))[0]
await db('POST', 'pos_price_lists', '', { business_id: BIZ, name: 'Trade list', is_active: true, customer_group_ids: [], description: null })
await db('PATCH', 'pos_customers', '?id=eq.' + customer.id, { customer_group_id: group.id, group_id: group.id, price_list_id: null, name: 'Annika Trade' })
await db('POST', 'pos_market_price_cache', '', { business_id: BIZ, product_id: product.id, source_name: 'Coles', source_url: 'https://www.coles.com.au/x', shelf_price: 5, fetched_at: new Date().toISOString() })
await db('PATCH', 'pos_products', '?id=not.is.null', { builder_type: null }) // the made-up items all say they are put together on the till
await step('price list: a group and a price', async () => { await go('/pos/price-lists', 'Trade list'); await p.getByText('Trade list').first().click(); await p.getByText('Charge this list at the till').waitFor(); await p.getByLabel('Trade', { exact: true }).click(); await see('Saved.'); await p.getByLabel('Item', { exact: true }).fill(product.name); await p.getByLabel('Price on this list').fill('4'); await tap('Add or change'); await until('item', async () => (await rows('pos_price_list_items')).map(i => Number(i.price)), [4]); await wide('price lists') })
await step('the order of prices', async () => { await p.getByText('Which price does the till charge?').click(); await see("Their group's price list."); await wide('order') })
await step('spoken alerts', async () => { await go('/pos/settings/announce', 'Say it out loud'); await p.getByRole('switch').click(); await tap('Save'); await see(/^Saved\./); await wide('announce') })
await step('prices elsewhere', async () => { await go('/pos/products/' + product.id, product.name); await tap('Sell & Cost'); await p.getByText('Prices elsewhere').scrollIntoViewIfNeeded(); await see('Coles'); await wide('product') })
await step('the till', async () => { await go('/pos/terminal', /Close reg\.|Register is closed/); const stay = p.getByRole('button', { name: 'Stay' }); if (await stay.count()) await stay.click(); await add(2); await see(/Charge A\$6\.50/) })
await step('customer on', async () => { await tap(/Products/).catch(() => {}); await p.getByPlaceholder('+ Cust.').fill('annika'); await p.getByText('Annika Trade').first().click(); await tap(/Cart \(/).catch(() => {}); await see(/Trade list, was A\$6\.50/); await see(/Charge A\$4\.00/) })
await step('sold', async () => { await tap(/^Charge A\$/); await tap(/^Confirm Payment/); await until('line', async () => (await rows('pos_sale_items', '&price_override_reason=eq.Trade list')).map(i => [Number(i.unit_price), Number(i.original_unit_price)]), [[4, 6.5]]); is('no flag', (await rows('pos_audit_log', '&action=eq.price_differs')).length, 0) })
await finish()
