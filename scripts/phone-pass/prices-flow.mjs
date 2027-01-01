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
// Price sets, buying several, the phone till, closing the day.
const db2 = (...a) => Promise.race([db(...a), new Promise((_, no) => setTimeout(() => no(new Error('the pretend database did not answer: ' + a[1])), 20000))])
for (const t of ['pos_price_sets', 'pos_product_prices', 'pos_price_points']) await db('DELETE', t, '?id=not.is.null')
const normal = Number(product.price), low = Math.round((normal - 1) * 100) / 100
await step('a price set: made, filled, started', async () => { await go('/pos/price-sets', 'New Price Set'); await p.getByPlaceholder('e.g. Happy Hour').fill('Summer'); await tap('Create'); await tap('Items and dates'); await p.getByLabel('Item', { exact: true }).first().fill(product.name); await p.getByLabel('Price for each one').first().fill(String(low)); await p.getByRole('button', { name: 'Add' }).first().click(); await tap('Start now'); await see(/Charged now, until you stop it/); const r = (await rows('pos_product_prices'))[0]; is('dated', [Number(r.price), !!r.valid_from], [low, true]); await wide('sets'); await shot('sets') })
await step('the main till charges it with nobody on', async () => { await go('/pos/terminal', /Close reg\.|Register is closed/); const stay = p.getByRole('button', { name: 'Stay' }); if (await stay.count()) await stay.click(); await add(2); await tap(/Cart \(/).catch(() => {}); await see(/Summer, was A\$/) })
await step('the phone till charges the same', async () => {
  await p.goto(BASE + '/pos/mobile', { waitUntil: 'domcontentloaded' }); await p.getByText('Aria POS').first().waitFor({ timeout: 90000 }); await p.waitForTimeout(2500)
  // No camera here: a blank picture, so the page shows its box for typing a code.
  await p.evaluate(() => { const v = document.createElement('canvas'); v.getContext('2d'); Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: async () => v.captureStream(1), enumerateDevices: async () => [] } }) })
  await p.getByRole('button', { name: 'Scan', exact: true }).click(); const box = p.locator('input').last(); await box.waitFor({ timeout: 60000 }); await box.fill(product.barcode || product.sku); await box.press('Enter'); await see(/Summer, was A\$/); await shot('mobile')
})
await step('closing: the walk', async () => {
  await db2('DELETE', 'pos_timesheets', '?clock_out=is.null'); await db2('POST', 'pos_timesheets', '', { business_id: BIZ, staff_id: customer.id, staff_name: 'Mia Chen', clock_in: new Date(Date.now() - 3600e3).toISOString(), pay_rate_cents: 3000, clock_out: null })
  await go('/pos/terminal?closeday=1', 'Close the day'); await p.getByText('Looking…').first().waitFor({ state: 'detached' }); await p.waitForTimeout(9000); await p.getByLabel('How many $50').fill('4'); await see('In the drawer'); await shot('close-1'); await wide('closing')
  for (let i = 0; i < 25 && !(await p.getByText(/^Close the register with/).count()); i++) {
    const out = p.getByRole('button', { name: 'Clock out now' }); if (await out.count()) { if (await out.first().isEnabled()) await out.first().click(); await p.waitForTimeout(1500); continue }
    const ok = p.getByRole('button', { name: /^(Done|No waste|That is all|The list is right)$/ }); if (await ok.count()) { await ok.first().click(); await p.waitForTimeout(300); continue }
    const no = p.getByRole('button', { name: 'Skip', exact: true }); if (!(await no.count())) { await p.waitForTimeout(700); continue } await no.click(); await p.getByLabel('Why is it skipped?').fill('They pay tomorrow'); await p.getByRole('button', { name: 'Skip it' }).click(); await p.waitForTimeout(300)
  }
  await shot('close-2'); await tap(/^Close the register with A\$200\.00/); await see('Day closed'); await shot('close-3')
  await until('report', async () => (await rows('pos_audit_log', '&action=eq.day_closed')).length, 1); is('nobody left on', (await rows('pos_timesheets', '&clock_out=is.null')).length, 0)
})
await step('the owner reads it', async () => { const id = (await rows('pos_audit_log', '&action=eq.day_closed'))[0].id; await go('/pos/close/day/' + id, 'Day closed'); await see(/A\$200\.00 counted/); await see(/Mia Chen/); await wide('page'); await shot('owner') })
await step('the same walk with no signal', async () => {
  await db2('POST', 'pos_cash_sessions', '', { business_id: BIZ, opening_float: 100, status: 'open', opened_at: new Date().toISOString() })
  await db2('POST', 'pos_timesheets', '', { business_id: BIZ, staff_id: customer.id, staff_name: 'Leo Park', clock_in: new Date(Date.now() - 3600e3).toISOString(), pay_rate_cents: 3000, clock_out: null })
  await go('/pos/terminal?closeday=1', 'Close the day'); await see(/left$/); await p.waitForTimeout(15000) /* the development server sends some parts of the page late */; await p.getByLabel('Total in the drawer').fill('150'); await c.setOffline(true); await tap('Done')
  await tap('Clock out now'); await see(/Kept on this till/); await shot('offline')
  for (let i = 0; i < 25 && !(await p.getByText(/^Close the register with/).count()); i++) { const ok = p.getByRole('button', { name: /^(Done|No waste|That is all|The list is right)$/ }); if (await ok.count()) await ok.first().click(); else { const no = p.getByRole('button', { name: 'Skip', exact: true }); if (await no.count()) { await no.click(); await p.getByLabel('Why is it skipped?').fill('Tomorrow'); await p.getByRole('button', { name: 'Skip it' }).click() } } await p.waitForTimeout(400) }
  await tap(/^Close the register with A\$150\.00/); await see('Day closed'); await see(/with no signal/); await c.setOffline(false)
  await until('sent when back', async () => [(await rows('pos_audit_log', '&action=eq.day_closed')).length, (await rows('pos_timesheets', '&clock_out=is.null')).length, (await rows('pos_cash_sessions', '&status=eq.closed&actual_cash_cents=eq.15000')).length], [2, 0, 1])
})
await finish()
