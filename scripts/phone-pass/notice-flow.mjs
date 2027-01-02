// MS-NOTICE — history on a record, customers' unspent money, a house rule from three answers, and "How does this work?", on the pretend shop.
//   node scripts/phone-pass/notice-flow.mjs --all --out <dir> [--width 384]     (start.sh must be running)   --only 'money|reminder' for some of it
import { p, BASE, FAKE, step as every, tap, see, rows, until, is, shot, finish } from './till-browser.mjs'
const only = process.argv[process.argv.indexOf('--only') + 1], step = process.argv.includes('--only') ? (n, f) => (new RegExp(only).test(n) ? every(n, f) : undefined) : every
const H = { apikey: 'stub', 'content-type': 'application/json', prefer: 'return=representation' }
const db = async (m, path, b) => { const r = await fetch(`${FAKE}/rest/v1/${path}`, { method: m, headers: H, body: b && JSON.stringify(b) }); const j = await r.json().catch(() => null); if (!r.ok) throw new Error(`${m} ${path}: ${JSON.stringify(j)}`); return j }
const go = async path => { await p.goto(BASE + path, { waitUntil: 'domcontentloaded', timeout: 240000 }); await p.waitForTimeout(2500) }
const fits = async what => is(what + ' wider than the screen', await p.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false)
p.setDefaultTimeout(75000)
const biz = (await rows('businesses'))[0], B = biz.id, ago = (d, h = 0) => new Date(Date.now() - d * 86400_000 - h * 3600_000).toISOString()
const prod = (await rows('pos_products', '&is_active=eq.true'))[0], cust = (await rows('pos_customers'))[0], supp = (await rows('pos_suppliers'))[0], sale = (await rows('pos_sales'))[0]
for (const t of ['aria_action_log', 'agent_decisions', 'aria_autopilot_actions', 'aria_outcomes', 'pos_stock_adjustments', 'stock_movements', 'pos_waste_log', 'pos_scheduled_price_changes', 'pos_scheduled_cost_changes', 'pos_purchase_order_lines', 'pos_purchase_orders', 'loyalty_preload_accounts', 'loyalty_preload_ledger', 'pos_gift_cards', 'gift_card_transactions', 'campaigns', 'campaign_recipients', 'support_tickets', 'pos_sale_items', 'sms_send_log', 'email_send_log', 'sms_suppression', 'pos_loyalty_transactions', 'review_request_log', 'pos_audit_log']) await db('DELETE', `${t}?id=not.is.null`)
await db('DELETE', 'aria_business_memory?kind=eq.house_rule'); await db('DELETE', 'aria_privacy_settings?business_id=not.is.null')
await db('POST', 'aria_privacy_settings', { business_id: B, memory_enabled: true, memory_sensitive_opt_in: false })
// The first visit to an address builds it, which can take longer than a page waits.
const warm = async (...paths) => { await go('/pos/reports'); for (const a of paths) await p.evaluate(async a => { await fetch(a[0], a[1]).catch(() => {}) }, a) }, post = { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }
await warm(['/api/loyalty/unused', {}], ['/api/loyalty/unused', post], ['/api/marketing/campaigns', {}], ['/api/marketing/campaigns/x/send', post], ['/api/aria/memory', {}], ['/api/aria/memory/proposals', {}], ['/api/pos/agent-decisions/x/reject', post], ['/api/records/history', {}])
await db('PATCH', 'pos_products?id=eq.' + prod.id, { name: 'Flat White', price: 4.5, created_at: '2026-03-02T00:00:00Z' })
await db('PATCH', 'pos_customers?id=eq.' + cust.id, { name: 'Ann Lee', phone: '0412345678', sms_consent: true, marketing_consent: true, deleted_at: null, merged_into: null, created_at: '2026-02-01T00:00:00Z', business_id: B })
await db('PATCH', 'pos_sales?id=eq.' + sale.id, { business_id: B, status: 'completed', customer_id: cust.id, served_by: 'Mia Chen', total_amount: 13.5, is_training: false, original_sale_id: null, created_at: ago(2) })
await db('POST', 'pos_sale_items', { business_id: B, sale_id: sale.id, product_id: prod.id, product_name: 'Flat White', quantity: 3, unit_price: 4.5, line_total: 13.5, created_at: ago(2) })
await db('POST', 'pos_stock_adjustments', { business_id: B, product_id: prod.id, adjustment_qty: -4, reason: 'stocktake:1', adjusted_by: 'Mia Chen', created_at: ago(5) })
const sug = (d, title, status, o = {}) => db('POST', 'agent_decisions', { business_id: B, agent_type: 'pricing', decision_data: { product_id: prod.id, title }, reasoning: 'Three shops near you charge A$5.00 or more.', status, confidence_score: 0.8, created_at: ago(d, 1), reviewed_at: status === 'pending' ? null : ago(d), reviewed_by: status === 'pending' ? null : biz.user_id, ...o })
await sug(20, 'Raise Flat White to A$5.00', 'rejected', { outcome: { reason: 'Regulars would notice' } }); await sug(12, 'Raise Long Black to A$4.80', 'rejected'); await sug(1, 'Raise Latte to A$5.20', 'pending')
const [po] = await db('POST', 'pos_purchase_orders', { business_id: B, order_number: 'PO-1042', status: 'received', source: 'agent', created_by: 'Aria Agent', supplier_id: supp.id, total: 96, created_at: ago(9), received_at: ago(7), received_by: 'Mia Chen' })
await db('POST', 'pos_purchase_order_lines', { business_id: B, order_id: po.id, product_id: prod.id, product_name: 'Flat White', unit: 'case', quantity_cases: 2, quantity_items: 0, confirmed_price: 48, created_at: ago(9), sort_order: 0 })

await step('a price changed on the product list is in its history', async () => {
  await go('/pos/products'); await see('How does this work?'); await fits('products'); await shot('products-help-line')
  const r = await p.evaluate(async id => (await fetch('/api/pos/products?id=' + id, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ price: 5 }) })).json(), prod.id); is('written down', typeof r.undo_id, 'string')
  await go('/pos/products/' + prod.id); await shot('product-page'); await p.getByRole('button', { name: 'History of Flat White' }).click()
  await see('Price A$4.50 → A$5.00'); await see(/Sold 3 in 1 sale, A\$13\.50/); await see(/Stock -4: counted/); await see('Why: Three shops near you charge A$5.00 or more.'); await see(/Reason given: Regulars would notice/); await see(/Order PO-1042 written for 2 cases/); await see(/^Nothing recorded before 2 Mar 2026/); await fits('history'); await shot('product-history')
})
await step('undo from the history puts the price back', async () => { await p.getByRole('dialog').getByRole('button', { name: 'Undo', exact: true }).click(); await see('Undone. It is back as it was.'); await until('price', async () => Number((await rows('pos_products', '&id=eq.' + prod.id))[0].price), 4.5); await shot('product-undone'); await p.getByRole('button', { name: 'Price and cost' }).click(); await p.waitForTimeout(300); await shot('product-prices-only'); await p.keyboard.press('Escape'); is('closed', await p.getByRole('dialog').count(), 0) })
await step('a cashier signed in on the till sees no cost and no undo', async () => {
  const [u] = await db('POST', 'pos_users', { business_id: B, name: 'Cash Ier', role: 'cashier', is_active: true, permissions: {} })
  const j = await p.evaluate(async ([id, u]) => (await fetch(`/api/records/history?type=product&id=${id}&till_user=${u}`)).json(), [prod.id, u.id]), all = JSON.stringify(j.lines)
  is('lines', j.lines.length > 0, true); is('cost, sales or undo', /A\$48|Sold 3|undo_id|Aria suggested/.test(all), false)
  is('a customer', await p.evaluate(async ([id, u]) => (await fetch(`/api/records/history?type=customer&id=${id}&till_user=${u}`)).status, [cust.id, u.id]), 403)
})
await step('a customer, a supplier, an order', async () => {
  await db('POST', 'loyalty_preload_ledger', { business_id: B, customer_id: cust.id, entry_type: 'load', amount: 50, balance_after: 50, created_at: ago(400) }); await db('POST', 'loyalty_preload_ledger', { business_id: B, customer_id: cust.id, entry_type: 'spend', amount: -18, balance_after: 32, created_at: ago(30) })
  await go('/pos/customers/' + cust.id); await shot('customer-page'); await p.getByRole('button', { name: 'History of Ann Lee' }).click(); await see(/Bought A\$13\.50/); await see(/Spent from their prepaid balance: A\$18\.00\. A\$32\.00 left/); await shot('customer-history'); await p.keyboard.press('Escape')
  await go('/pos/orders/' + po.id); await p.getByRole('button', { name: 'History of PO-1042' }).click(); await see('Order PO-1042 written'); await see('Order PO-1042 came to A$96.00'); await shot('order-history'); await p.keyboard.press('Escape')
  await go('/pos/suppliers'); await p.getByRole('button', { name: 'History of ' + supp.name }).locator('visible=true').first().click(); await see('Order PO-1042 received'); await shot('supplier-history'); await p.keyboard.press('Escape')
  await go('/dashboard/customers'); await fits('customers'); await shot('dashboard-customers')
})
if (!(await rows('loyalty_preload_ledger')).length) await db('POST', 'loyalty_preload_ledger', { business_id: B, customer_id: cust.id, entry_type: 'load', amount: 50, balance_after: 50, created_at: ago(400) })
await db('POST', 'loyalty_preload_accounts', { business_id: B, customer_id: cust.id, balance: 32, currency: 'AUD' });
await step('unspent money: how much, how old, whose', async () => {
  await db('POST', 'pos_gift_cards', { business_id: B, code: 'GC-ABCD-WXYZ', balance: 25, initial_balance: 50, recipient_name: 'Nan', is_active: true, issued_at: ago(60), expires_at: '2029-12-01', voided_at: null, customer_id: null })
  await go('/dashboard/gift-cards'); await tap('Not spent yet'); await see('A$57.00'); await see(/your customers’ money, not income/); await see('Over a year'); await see('Ann Lee'); await see(/Gift card ending WXYZ/); await fits('unspent'); await shot('unspent'); await p.getByText('Remind them').scrollIntoViewIfNeeded(); await shot('unspent-remind')
})
await step('the reminder: a draft, the person’s own amount, nothing sent', async () => {
  await go('/dashboard/gift-cards'); await tap('Not spent yet'); await tap('See who would get it'); await see(/you still have A\$32\.00 to spend with us/); await shot('unspent-draft'); await p.getByRole('button', { name: /^(Close|Don’t send|Not yet)/ }).last().click(); await see(/Nothing was sent/)
  const c = await rows('campaigns'); is('draft', c.map(x => [x.status, x.sent_at, x.target_type]), [['scheduled', null, 'manual']]); is('texts', (await rows('sms_send_log')).length, 0); is('balance as it was', Number((await rows('loyalty_preload_accounts'))[0].balance), 32)
  await go('/dashboard/marketing'); await see('You still have money here'); await see(/Chosen customers/); await fits('marketing'); await shot('marketing-draft')
})
await step('three times no: a house rule is suggested, with the three', async () => {
  const d = (await rows('agent_decisions', '&status=eq.pending'))[0]; const r = await p.evaluate(async id => (await fetch(`/api/pos/agent-decisions/${id}/reject`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).status, d.id); is('answered', r, 200)
  await until('proposed, off', async () => (await rows('aria_business_memory', '&kind=eq.house_rule')).map(x => [x.topic, x.is_active]), [['settled:price_changes:no', false]])
  await go('/dashboard/aria/memory'); await see('You said no 3 times in a row to price changes. Make this a house rule?'); await see(/you said no to “Raise Latte to A\$5\.20”/); await p.getByText('Suggested house rules').scrollIntoViewIfNeeded(); await fits('memory'); await shot('rule')
  await tap('Change wording'); await p.getByLabel('House rule wording').fill('Just approve price changes without asking me'); await tap('Make it a rule'); await see(/cannot take you out of a decision/); await shot('rule-refused')
  await p.getByLabel('House rule wording').fill('Do not suggest price rises unless a cost has gone up.'); await tap('Make it a rule'); await see(/Aria follows this from your next question/)
  await until('on', async () => (await rows('aria_business_memory', '&kind=eq.house_rule')).map(x => [x.content, x.is_active]), [['Do not suggest price rises unless a cost has gone up.', true]])
})
await step('switched off', async () => { await p.getByText('Do not suggest price rises').first().scrollIntoViewIfNeeded(); const card = p.locator('.rounded-xl', { hasText: 'Do not suggest price rises' }).last(); await card.getByRole('button', { name: /Pause/ }).click(); await until('off', async () => (await rows('aria_business_memory', '&kind=eq.house_rule')).map(x => x.is_active), [false]); await shot('rule-off') })
await step('how does this work: short answer, the setting, search, support', async () => {
  for (const [path, name] of [['/dashboard', 'Home'], ['/dashboard/staff/roster', 'Roster'], ['/pos', 'Opening and using the till'], ['/pos/reports', 'Reports']]) { await go(path); await p.getByTestId('how-it-works').click(); await p.getByRole('dialog').getByRole('heading', { name }).waitFor(); await fits(path); await shot('help-' + name.split(' ')[0]); await p.keyboard.press('Escape') }
  await p.getByTestId('how-it-works').click(); await p.getByLabel('Search the help').fill('refund'); await see('Every sale, newest first. Open one to see what was sold, refund it or cancel it.'); await shot('help-search'); await p.getByLabel('Search the help').fill('zebra'); await see(/Nothing in the help matches/); await tap('Still stuck? Write to support')
  await p.waitForURL(/dashboard\/support/); await p.waitForTimeout(3000); await fits('support'); await shot('support')
  await tap('Write to support'); await p.getByLabel('What is it about?').fill('Receipt printer'); await p.getByLabel(/What happened/).fill('It prints every receipt twice since Monday.'); await shot('support-write'); await tap('Send'); await see(/^Sent\. It is in the list/)
  is('ticket', (await rows('support_tickets')).map(t => [t.subject, t.source, t.aria_attempted]), [['Receipt printer', 'owner', false]]); await p.getByText('Receipt printer').first().click(); await see('← All questions'); await fits('one question'); await shot('support-one')
})
await finish()
