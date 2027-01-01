// MS-RULES — licences, alcohol hours, 18+ orders, refusals, post times and cases, with real buttons against the pretend database.
//   node scripts/phone-pass/rules-flow.mjs --all --out <dir> [--width 384]     (start.sh must be running)
import { createHash } from 'node:crypto'
import { p, c, BASE, FAKE, width, step, tap, see, rows, until, is, shot, add, finish } from './till-browser.mjs'
const H = { apikey: 'stub', 'content-type': 'application/json', prefer: 'return=representation' }
const db = async (m, path, b) => { const r = await fetch(`${FAKE}/rest/v1/${path}`, { method: m, headers: H, body: b && JSON.stringify(b) }); const j = await r.json().catch(() => null); if (!r.ok) throw new Error(`${m} ${path}: ${JSON.stringify(j)}`); return j }
const go = async path => { await p.goto(BASE + path, { waitUntil: 'domcontentloaded', timeout: 240000 }); await p.waitForTimeout(1500) }
const ymd = d => new Date(Date.now() + d * 86400000).toLocaleDateString('en-CA', { timeZone: 'Australia/Melbourne' })
const fits = async () => is('page wider than the screen', await p.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false)
p.setDefaultTimeout(75000) // the first visit to a page builds it
const biz = (await rows('businesses'))[0]
for (const t of ['compliance_items', 'social_connections', 'social_posts', 'pos_purchase_order_lines', 'pos_purchase_order_items']) await db('DELETE', `${t}?id=not.is.null`)
const prods = await rows('pos_products', '&order=grid_position.asc.nullsfirst,name.asc,id.asc')
await db('PATCH', 'pos_products?id=not.is.null', { alcohol_percentage: null, age_restricted: false, category: null, purchase_uom: null, purchase_uom_qty: null, unit: 'each', stock_quantity: 50 })
await db('PATCH', 'pos_categories?id=not.is.null', { name: 'Shelf' })
const wine = prods.find(x => x.is_active !== false)
await db('PATCH', 'pos_products?id=eq.' + wine.id, { name: 'House Shiraz', alcohol_percentage: 14, is_age_restricted: true, price: 20 })

await step('licences: add one with an end date close by', async () => {
  await go('/dashboard/compliance'); await p.getByText('Licences and insurance').first().waitFor({ timeout: 120000 }); await tap('Add one')
  await p.getByLabel('Last day it covers').fill(ymd(20)); await tap('Save', 0)
  await until('saved', async () => (await rows('compliance_items', '&category=eq.licence_liquor')).map(x => x.expiry_date.slice(0, 10)), [ymd(20)])
  await see(/Without it the shop cannot sell alcohol/); await fits(); await shot('licences')
})
await step('it is the first thing under Needs you', async () => { await go('/dashboard/staff'); await p.getByText(/ends on .+, in 20 days/i).first().waitFor({ timeout: 90000 }); is('first row', /Liquor licence/.test(await p.locator('section[aria-label="What the team needs from you"] li').first().innerText()), true); await shot('needs-you') })
await step('alcohol hours: set so that today has none, and the till stops', async () => {
  await go('/dashboard/compliance'); await tap('Set the hours')
  for (const d of ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']) { await p.getByLabel(d + ' from').fill('10:00'); await p.getByLabel(d + ' to').fill('23:00') }
  await tap('Add a day'); await p.getByLabel('Date', { exact: true }).fill(ymd(0)); await p.getByRole('radio', { name: 'Do not sell it' }).click(); await fits(); await shot('hours-form')
  await tap('Save the hours')
  await until('kept', async () => (await rows('businesses'))[0].enterprise_policies?.alcohol_hours?.dates, { [ymd(0)]: null }); await see(/does not allow alcohol to be sold on this date/); await shot('hours')
})
const pay = async () => {
  await tap(/^Pay A\$|^Charge|Take payment/); await p.waitForTimeout(700)
  const done = p.getByRole('button', { name: /Confirm Payment|^(Paid|Done|Approved|Complete|It went through|Confirm)/i }).locator('visible=true'); if (await done.count()) await done.first().click()
}
const till = async () => { await go('/pos/terminal'); await p.locator('[data-product-id]').first().waitFor({ state: 'attached', timeout: 120000 }); await p.waitForTimeout(3000); const stay = p.getByRole('button', { name: /Keep the till|Stay/i }); if (await stay.count()) await stay.first().click().catch(() => {}) }
const ring = async id => { if (width < 768) await tap(/Products/); await p.locator(`[data-product-id="${id}"]`).first().click(); await p.waitForTimeout(900); const g = p.getByRole('button', { name: /Add to (cart|order)/i }); if (await g.count()) await g.first().click(); if (width < 768) { const k = p.getByRole('button', { name: /^\S*\s*Cart/ }).locator('visible=true'); if (await k.count()) await k.first().click() } }
const before = (await rows('pos_sales')).length
await step('the till does not sell alcohol today, with no request sent', async () => {
  await till(); await ring(wine.id); await c.setOffline(true)
  try { await pay(); await see('Alcohol cannot be sold now'); await shot('till-stop'); await tap('Go back') } finally { await c.setOffline(false) }
  is('sales', (await rows('pos_sales')).length, before)
})
await step('hours off: the till is as it was, asks for ID, and a refusal is written down', async () => {
  await db('PATCH', 'businesses?id=eq.' + biz.id, { enterprise_policies: {} }); await till()
  await ring(wine.id)
  await pay(); await see('Age verification required'); await tap('Refuse the sale'); await shot('till-refuse'); await tap('No ID, or not one that counts')
  await until('refusal', async () => (await rows('pos_audit_log', '&action=eq.age_refused')).map(x => [x.reason_code, x.metadata.where, x.metadata.items]), [['no_id', 'till', ['House Shiraz']]])
})
const cx = (await rows('cx_sessions', '&limit=1'))[0], me = (await rows('pos_customers', '&limit=1'))[0]
await db('PATCH', 'cx_sessions?id=eq.' + cx.id, { token_hash: createHash('sha256').update('visitor').digest('hex'), business_id: biz.id, revoked_at: null, expires_at: '2099-01-01T00:00:00Z' })
await db('PATCH', 'pos_customers?id=eq.' + me.id, { loyalty_identity_id: cx.loyalty_identity_id, business_id: biz.id, deleted_at: null, name: 'Sam Buyer' })
await db('PATCH', 'pos_online_settings?id=not.is.null', { business_id: biz.id, enabled: true, accept_orders: true, pickup_enabled: true, delivery_enabled: true, min_order_amount: 0, delivery_fee: 0 })
await c.addCookies([{ name: 'cx_session', value: 'visitor', url: BASE }])
await step('online: the question before the order, and under 18 is refused', async () => {
  await c.addInitScript(([s, i]) => { if (location.pathname.endsWith('/cart') && !localStorage.getItem('done18')) localStorage.setItem('aria_cart_items_' + s, JSON.stringify([{ product_id: i, product_name: 'House Shiraz', price: 20, image_url: null, quantity: 1, modifiers: [] }])) }, [biz.slug, wine.id])
  await go(`/${biz.slug}/cart`); await tap(/^Place order/); await see(/You must be 18 or over to order: House Shiraz/); await see(/ID will be checked when you collect/); await fits(); await shot('age-ask')
  await p.getByLabel('Your date of birth').fill('2015-03-02'); await tap(/^Place order/); await see(/You must be 18 or over to order House Shiraz/)
  is('orders', (await rows('pos_online_orders')).length, 0)
})
await step('18 or over: ordered, marked 18+, and the date is nowhere in the database', async () => {
  await p.getByLabel('Your date of birth').fill('1990-05-17'); await tap(/^Place order/)
  await until('order', async () => (await rows('pos_online_orders')).map(o => o.items.map(i => [i.product_name, i.age_restricted])), [[['House Shiraz', true]]])
  await p.evaluate(() => localStorage.setItem('done18', '1'))
  for (const t of ['pos_online_orders', 'pos_sales', 'pos_audit_log', 'activity_log', 'pos_customers']) is('date in ' + t, JSON.stringify(await rows(t)).includes('1990-05-17'), false)
})
await step('staff: no hand-over until ID is checked', async () => {
  await db('PATCH', 'pos_online_orders?id=not.is.null', { status: 'ready' }); await go('/pos/online-orders'); await see('18+: House Shiraz'); is('picked up offered', await p.getByRole('button', { name: /Mark picked up/ }).count(), 0); await fits(); await shot('hand-over')
  await tap('Refused'); await tap('Drunk, or close to it'); await see(/Refused: drunk/); await shot('refused'); await tap('ID checked'); await see(/ID checked\. You can hand it over/); await tap(/Mark picked up/)
  await until('done', async () => (await rows('pos_online_orders')).map(o => o.status), ['completed'])
})
await step('the refusal list, to print', async () => { await go('/dashboard/compliance/refused'); await see('3 refused'); await see(/Under 18/); await fits(); await shot('refusals'); await p.emulateMedia({ media: 'print' }); await shot('refusals-print'); await p.emulateMedia({ media: 'screen' }) })
await step('online, outside the hours: the wine is not listed and the page says why', async () => {
  await db('PATCH', 'businesses?id=eq.' + biz.id, { enterprise_policies: { alcohol_hours: { mode: 'warn', days: Array(7).fill({ open: '10:00', close: '23:00' }), dates: { [ymd(0)]: null } } } })
  await go(`/${biz.slug}/menu`); await see(/does not allow alcohol to be sold on this date/); is('wine listed', await p.getByText('House Shiraz').count(), 0); await shot('menu-no-alcohol')
  await db('PATCH', 'businesses?id=eq.' + biz.id, { enterprise_policies: {} }); await go(`/${biz.slug}/menu`); is('wine listed again', (await p.getByText('House Shiraz').count()) > 0, true)
})
await step('a post for a platform that is not connected says so before it is scheduled', async () => { await go('/dashboard/social-calendar'); await tap(/Schedule Post/); await see(/Instagram is not connected, so a post cannot go out there/); await fits(); await shot('post-not-connected') })
await step('an order typed in cases comes in as single items, at the price of one', async () => {
  const beer = prods.filter(x => x.id !== wine.id)[1], stock = async () => (await rows('pos_products', '&id=eq.' + beer.id))[0].stock_quantity
  const [o] = await db('POST', 'pos_purchase_orders', { business_id: biz.id, order_number: 'PO-CASES', status: 'sent', source: 'manual', created_by: 'user' })
  await db('POST', 'pos_purchase_order_lines', { business_id: biz.id, order_id: o.id, product_id: beer.id, product_name: 'Pale Ale', unit: 'case', quantity_cases: 2, quantity_items: 0, confirmed_price: 48, sort_order: 0, quantity: null, unit_cost: null, total_cost: null, line_total: null })
  const had = await stock(); await go('/pos/orders/' + o.id); await see('PO-CASES'); await tap('Receive All'); await see(/How many are in a case\?/); await p.locator('input[type=number]').first().fill('24'); await see(/2 cases of 24 = 48/); await fits(); await shot('receive-cases'); await tap(/Confirm Receipt/)
  await until('stock', stock, had + 48); is('case size kept', Number((await rows('pos_products', '&id=eq.' + beer.id))[0].purchase_uom_qty), 24)
  is('cost of one', (await rows('pos_outlet_inventory', '&product_id=eq.' + beer.id)).some(x => Number(x.item_cost) === 2), true)
})
await finish()
