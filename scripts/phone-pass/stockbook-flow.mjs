// MS-STOCKBOOK — one shared count, the report library, payment costs, the sale list, prices from a picture and the brand mark, in the real app on the
// pretend database. node scripts/phone-pass/stockbook-flow.mjs --out /tmp/x --width 384|1280 (after INV_STAFF_SECRET=stub-inv-secret bash scripts/phone-pass/start.sh).
import { createHmac } from 'node:crypto'
import { p, c, BASE, FAKE, out, width, shot, step as run, tap, see, rows, until, is, finish } from './till-browser.mjs'
// --only hour runs the steps with that word in them: the development server starts itself again when it is short of memory, in the middle of a long run.
const at0 = process.argv.indexOf('--only'), only = at0 < 0 ? '' : process.argv[at0 + 1], step = (name, f) => (name.includes(only) ? run(name, f) : undefined)
const db = (m, t, q, b) => fetch(`${FAKE}/rest/v1/${t}${q}`, { method: m, headers: { apikey: 'stub', 'content-type': 'application/json', prefer: 'return=representation' }, body: b && JSON.stringify(b) }).then(async r => { if (!r.ok) throw new Error(`${m} ${t}: ${await r.text()}`) })
const fits = async what => is(what + ' fits', await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true)
const go = async (path, text) => { await p.goto(BASE + path, { waitUntil: 'domcontentloaded', timeout: 300000 }); await p.getByText(text).first().waitFor({ timeout: 180000 }); await p.waitForTimeout(1200) }
await c.addInitScript(day => { try { for (const k of ['aria_tour_done', 'aria_tour_completed', 'aria-tour-seen', 'pwa-install-dismissed', 'aria_install_dismissed']) localStorage.setItem(k, '1'); localStorage.setItem('aria_briefing_dismissed_' + day, '1') } catch { /* no storage */ } }, new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Melbourne' }).format(new Date()))
const brief = async () => { const d = p.getByRole('button', { name: 'Dismiss for today' }); if (await d.count()) await d.first().click() }   // Aria's own card, over the page
const uid = () => crypto.randomUUID(), iso = h => new Date(Date.now() - h * 3600e3).toISOString(), products = (await rows('pos_products')).filter(x => x.track_stock !== false && x.track_inventory !== false && x.is_active !== false), BIZ = products[0].business_id, SAM = uid()
const outlet = (await rows('pos_outlets', '&business_id=eq.' + BIZ))[0].id
for (const t of ['pos_stock_take_items', 'pos_stock_takes', 'inventory_review_queue', 'pos_timesheets', 'pos_waste_log', 'agent_settings', 'competitor_price_cache', 'bank_transactions', 'business_expenses', 'aria_task_outputs']) await db('DELETE', t, t === 'pos_stock_take_items' ? '?id=not.is.null' : '?business_id=eq.' + BIZ)
await db('POST', 'pos_staff', '', { id: SAM, business_id: BIZ, name: 'Sam' }).catch(e => console.log('     staff:', e.message))
await db('PATCH', 'pos_outlet_inventory', '?business_id=eq.' + BIZ, { last_counted_at: null })
const sale = uid(), at = iso(26)
await db('POST', 'pos_sales', '', { id: sale, business_id: BIZ, status: 'completed', total_amount: 120, created_at: at, receipt_token: uid(), payment_method: 'card' })
await db('POST', 'pos_sale_items', '', { id: uid(), business_id: BIZ, sale_id: sale, product_id: products[0].id, product_name: products[0].name, quantity: 10, returned_quantity: 0, unit_price: 12, line_total: 120, created_at: at })
await db('POST', 'pos_sale_payments', '', { id: uid(), business_id: BIZ, sale_id: sale, method: 'card', amount: 120, amount_cents: 12000, created_at: at })
await db('POST', 'pos_timesheets', '', { id: uid(), business_id: BIZ, staff_name: 'Sam', status: 'completed', approved: false, clock_in: iso(28), clock_out: iso(24), break_minutes: 0, updated_at: iso(24) })
await db('POST', 'pos_waste_log', '', { id: uid(), business_id: BIZ, product_id: products[0].id, product_name: products[0].name, quantity: 2, cost_cents: 800, recorded_at: at })
await db('POST', 'aria_task_outputs', '', { id: uid(), business_id: BIZ, title: 'Looking at June', output_kind: 'dashboard', status: 'ready', task_prompt: 'x', is_public: false, created_at: iso(50) })
for (const [r, m] of [['/api/pos/stock-takes/open', 'GET'], ['/api/reports/library', 'GET'], ['/api/reports/library/run', 'GET'], ['/api/money/payment-fees', 'GET'], ['/api/money/sale-records', 'GET'], ['/api/brand/mark', 'GET'], ['/api/pos/stock-takes/' + uid(), 'GET'], ['/api/pos/stock-takes/' + uid() + '/items/' + uid(), 'PATCH'], ['/api/inventory/reports', 'POST'], ['/api/competitor-prices/photo', 'PUT'], ['/api/pos/inventory/reorder', 'GET']]) await fetch(BASE + r, { method: m }).catch(() => {})

p.setDefaultTimeout(60000)
await step('the first count starts at the till, one product at a time', async () => {
  await go('/pos/stocktake', /have never been counted/); await shot('count-card'); await fits('stocktake')
  await tap('Start the first count'); await p.getByTestId('shared-counting').waitFor({ timeout: 60000 }); await p.getByLabel('One more').click(); await p.getByLabel('One more').click(); await shot('count-one')
  await tap('Save and next'); await see(/^Saved: /); await until('one line', async () => (await rows('pos_stock_take_items')).length, 1); await fits('counting')
})
await step('somebody counts on a phone: the till sees it with their name', async () => {
  const take = (await rows('pos_stock_takes'))[0], done = (await rows('pos_stock_take_items')).map(i => i.product_id), next = products.find(x => !done.includes(x.id))
  await db('POST', 'pos_stock_take_items', '', { id: uid(), stock_take_id: take.id, product_id: next.id, product_name: next.name, system_qty: 5, counted_qty: 4, variance_qty: -1, counted_by: SAM, counted_at: new Date().toISOString(), recount_count: 0 })
  await p.getByText(/^2 of \d+ counted/).first().waitFor({ timeout: 30000 }); await tap('Find a product'); await see(/\(Sam\)/); await shot('count-shared'); await tap('Back to counting')
})
await step('the staff app shows the same count, and what is left', async () => {
  const b64 = x => Buffer.from(x).toString('base64url'), body = b64(JSON.stringify({ b: BIZ, s: SAM, n: 'Sam', exp: Math.floor(Date.now() / 1000) + 3600 })), token = body + '.' + createHmac('sha256', 'stub-inv-secret').update(body).digest('base64url')
  await c.addCookies([{ name: 'aria_inv_staff', value: token, url: BASE }]); const slug = (await rows('businesses', '&id=eq.' + BIZ))[0].slug
  await p.goto(`${BASE}/inventory/${slug}`, { waitUntil: 'domcontentloaded', timeout: 300000 }); await p.getByText(/^stock count$/i).first().waitFor({ timeout: 180000 }); await p.getByText(/^stock count$/i).first().click()
  await p.getByText(/already open: 2 of \d+ counted/).waitFor({ timeout: 90000 }); await shot('staff-pick'); await p.getByText('Full stocktake').click(); await p.getByTestId('still-to-count').waitFor({ timeout: 60000 }); await shot('staff-count'); await fits('staff app')
  await p.getByTestId('still-to-count').getByRole('button').first().click(); await p.getByLabel('Count').fill('7'); await tap('Record count'); await until('three lines', async () => (await rows('pos_stock_take_items')).length, 3)
})
await step('finished in the office: the same count', async () => {
  await go('/dashboard/stocktake', /A full count is open: 3 of/); await see(/Counted so far by/); await shot('count-office'); await tap('Carry on counting'); await see('Complete stocktake'); await see(/Counted by Sam/); await brief(); await see(/counted for the first time/); await fits('office count'); await shot('count-office-open'); await tap('Complete stocktake')
  await until('finished', async () => (await rows('pos_stock_takes')).map(x => x.status), ['committed']); await p.waitForTimeout(1500); await shot('count-done')
  is('Sam’s waits for the owner', (await rows('inventory_review_queue')).some(r => r.raised_by_staff_id === SAM), true)
})
await step('the order list says what to count first', async () => { await go('/dashboard/inventory?tab=reorder', /have never been counted|Set your reorder rules/); await brief(); await shot('reorder'); await fits('reorder') })
await step('every report in one list', async () => {
  await go('/pos/reports', 'All reports'); await p.getByTestId('report-library').getByText('Sales per staffed hour').waitFor({ timeout: 90000 }); await p.getByTestId('report-library').scrollIntoViewIfNeeded(); await shot('library'); await fits('library')
  await p.getByLabel('Find a report').fill('gst'); is('found', await p.locator('[data-report]').evaluateAll(a => a.map(x => x.dataset.report)), ['bas']); await p.getByLabel('Find a report').fill(''); await see('Looking at June')
})
await step('sales per staffed hour, and waste against sales', async () => {
  await go('/dashboard/reports?open=sales_per_hour', 'By hour of the day'); await p.getByRole('button', { name: /This Month/ }).first().click(); await p.getByText('This Year', { exact: true }).first().click(); await p.waitForTimeout(1500); await shot('per-hour'); await fits('per hour')
  const csv = await p.evaluate(async h => (await fetch(h)).text(), await p.getByRole('link', { name: 'Spreadsheet' }).getAttribute('href')); is('spreadsheet', /Sales per staffed hour/.test(csv), true)
  await tap('All reports'); await p.locator('[data-report=waste_vs_sales]').click(); await p.getByText('Share thrown away').waitFor({ timeout: 60000 }); await shot('waste'); await fits('waste')
  await tap('Send this by email'); await p.getByLabel('Email address').fill('kim@example.com'); const no = p.getByText('Not today'); if (await no.count()) await no.first().click(); await p.getByRole('button', { name: 'Put it on the schedule' }).press('Enter'); await see(/Emailed to kim@example.com every Monday/); await shot('email')
})
await step('what taking payments costs', async () => {
  await go('/dashboard/finance/payment-fees', 'What taking payments costs'); await p.getByRole('button', { name: /Last Month/ }).first().click(); await p.getByText('This Year', { exact: true }).first().click(); await p.getByTestId('fee-rows').waitFor({ timeout: 60000 }); await see('Not known'); await shot('fees'); await fits('fees')
  await p.getByLabel(/Who is your card machine with/).selectOption('square'); await p.getByTestId('fee-estimate').waitFor(); await shot('fees-estimate')
})
await step('if you ever sold the shop', async () => { await go('/dashboard/finance/sale-records', 'If you ever sold the shop'); await p.locator('[data-record=sales]').waitFor({ timeout: 60000 }); await shot('sale-records'); await fits('sale records') })
await step('a price from a picture', async () => {
  await c.route('**/api/competitor-prices/photo', r => (r.request().method() === 'POST' ? r.fulfill({ json: { shop: 'Corner Cellars', note: '', lines: [{ name: products[0].name, price_text: '$4.50', cents: 450, why: null, confidence: 'high', product_id: products[0].id, product_name: products[0].name, your_cents: 500 }, { name: 'Something else', price_text: '2 for $7', cents: null, why: 'This is a deal, not the price of one.', confidence: 'high', product_id: null, product_name: null, your_cents: null }], products: products.slice(0, 5).map(x => ({ id: x.id, name: x.name })) } }) : r.continue()))
  await go('/pos/competitors', 'Saw a price somewhere?'); await p.getByLabel('Picture of a price').setInputFiles({ name: 'x.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64') })
  await p.getByTestId('price-line').first().waitFor({ timeout: 30000 }); await p.getByTestId('price-photo').scrollIntoViewIfNeeded(); await shot('photo-lines'); await fits('photo'); is('nothing kept yet', (await rows('competitor_price_cache')).length, 0)
  await tap('Yes, keep it'); await see(/^Kept: A\$4\.50/); is('one kept', (await rows('competitor_price_cache')).map(r => [r.competitor_name, r.competitor_price_cents, r.source]), [['Corner Cellars', 450, 'owner_photo']]); await shot('photo-kept')
})
await step('hiding our name follows the plan', async () => {
  await db('PATCH', 'businesses', '?id=eq.' + BIZ, { plan: 'starter', plan_override_by: 'test' }); await go('/dashboard/settings', 'Business name'); const m = p.getByTestId('mark-setting'); await m.getByText(/The Pro plan can hide it/).waitFor({ timeout: 60000 }); await m.scrollIntoViewIfNeeded(); await shot('mark-starter'); is('locked', await m.getByRole('checkbox').isDisabled(), true)
  await db('PATCH', 'businesses', '?id=eq.' + BIZ, { plan: 'pro' }); await go('/dashboard/settings', 'Business name'); await m.getByText(/Customers may see it/).waitFor({ timeout: 60000 }); await m.getByRole('checkbox').click(); await until('hidden', async () => (await rows('agent_settings')).filter(r => r.agent_type === 'brand_mark').map(r => r.config?.hide), [true]); await fits('settings')
})
await finish()
