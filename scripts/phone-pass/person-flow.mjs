// MS-SOLID — one customer's data, what an old page says about a newer entry, and "cannot be undone", in the real app on the pretend database.
//   ARIA_PERSON_REMOVAL=on bash scripts/phone-pass/start.sh <logs>     then     node scripts/phone-pass/person-flow.mjs --out <dir>
import { p, c, BASE, FAKE, shot, step as run, tap, see, rows, until, is, out, width, finish } from './till-browser.mjs'
p.setDefaultTimeout(150000) // the development server makes each page the first time it is opened
// --only <words>: the steps whose name has them. The development server starts itself again when it is full, and a step under way then fails.
const only = process.argv.includes('--only') ? process.argv[process.argv.indexOf('--only') + 1] : '', step = (n, f) => n.includes(only) ? run(n, f) : undefined
const db = (m, t, q, b) => fetch(`${FAKE}/rest/v1/${t}${q}`, { method: m, headers: { apikey: 'stub', 'content-type': 'application/json' }, body: b && JSON.stringify(b) })
const wide = async what => is(what + ' fits', await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true)
const go = async (path, text) => { await p.goto(BASE + path, { waitUntil: 'domcontentloaded', timeout: 240000 }); await p.getByText(text).first().waitFor({ timeout: 120000 }); await p.waitForTimeout(1500) }
const tall = async name => { const h = await p.evaluate(() => Math.max(document.documentElement.scrollHeight, ...[...document.querySelectorAll('main, #main-content')].map(e => e.scrollHeight + 160))); await p.setViewportSize({ width, height: Math.min(Math.max(812, h), 4200) }); await p.waitForTimeout(500); await p.screenshot({ path: `${out}/tall-${name}.png` }); await p.setViewportSize({ width, height: 812 }) }
await p.addLocatorHandler(p.getByRole('button', { name: 'Dismiss for today' }), async x => { await x.click() })
await p.addLocatorHandler(p.getByText('Skip tour', { exact: true }), async x => { await x.click() }, { noWaitAfter: true })
const all = await rows('pos_customers'), sam = all[1], mia = all[2], BIZ = sam.business_id, uid = n => `77777777-7777-4777-8777-${String(n).padStart(12, '0')}`
for (const t of ['pos_customer_transactions', 'pos_laybys', 'pos_store_credits', 'loyalty_preload_accounts', 'aria_business_memory', 'sms_send_log', 'sms_suppression']) await db('DELETE', t, '?id=not.is.null')
await db('PATCH', 'pos_customers', '?id=eq.' + sam.id, { name: 'Sam Rivers', phone: '+61400111222', email: 'sam@example.com', current_balance_cents: 0, merged_into: null, loyalty_identity_id: null, name_enc: null, phone_enc: null, email_enc: null })
await db('PATCH', 'pos_customers', '?id=eq.' + mia.id, { name: 'Mia Chen', phone: '+61400999888', current_balance_cents: 0 })
await db('POST', 'sms_send_log', '', { id: uid(1), business_id: BIZ, to_number: '+61400111222', body: 'Hi Sam', category: 'marketing' }); await db('POST', 'sms_suppression', '', { id: uid(2), business_id: BIZ, phone: '+61400111222' })
await db('POST', 'aria_business_memory', '', { id: uid(3), business_id: BIZ, kind: 'fact', content: 'Sam Rivers likes oat milk', is_active: true })
await db('POST', 'bookings', '', { id: uid(4), business_id: BIZ, customer_name: 'Sam Rivers', customer_phone: '0400 111 222', booking_date: '2026-10-01', booking_time: '10:00:00', status: 'completed', source: 'manual', party_size: 2 })
await db('POST', 'pos_customer_transactions', '', { id: uid(5), business_id: BIZ, customer_id: sam.id, transaction_type: 'charge', amount_cents: 4550, description: 'Sale' })

await step('from settings', async () => { await go('/dashboard/settings/capabilities', 'One customer’s data'); await p.getByText('One customer’s data').first().scrollIntoViewIfNeeded(); await p.getByText('One customer’s data').first().click(); await see('Who is it?'); await wide('page') })
await step('found by the number', async () => { await p.getByLabel('Who is it?').fill('0400 111 222'); await tap('Find'); await see('Sam Rivers'); await wide('found') })
await step('money is still open', async () => { await p.getByText('Sam Rivers').first().click(); await see('Money is still open'); await see(/They owe you A\$45\.50/); await wide('list'); await tall('owes') })
await step('paid, and the list again', async () => { await db('POST', 'pos_customer_transactions', '', { id: uid(6), business_id: BIZ, customer_id: sam.id, transaction_type: 'payment', amount_cents: -4550, description: 'Paid: cash' }); await go('/dashboard/customers/privacy?customer=' + sam.id, 'What you keep, and what removing does'); is('no holds', await p.getByText('Money is still open').count(), 0); await see('Do-not-text list'); await see('This cannot be undone.'); await tall('list') })
await step('the copy asks for the sign-in', async () => { await tap('Make a copy for them'); await p.locator('input[type=password]').fill('pretend'); const [d] = await Promise.all([p.waitForEvent('download'), p.locator('input[type=password]').press('Enter').then(async () => { const b = p.getByRole('button', { name: /^(Confirm|Verify|Continue)/ }); if (await b.count()) await b.first().click().catch(() => {}) })]); is('name', d.suggestedFilename(), 'customer-data.json'); await see(/in your downloads/) })
await step('removed with the word', async () => {
  const b = p.getByRole('button', { name: 'Remove, for good' }); is('not before the word', await b.isDisabled(), true)
  await p.getByLabel(/^Type REMOVE/).fill('REMOVE'); await b.click(); const pw = p.locator('input[type=password]'); await pw.waitFor(); await pw.fill('pretend'); await shot('sign-in'); await pw.press('Enter'); const ok = p.getByRole('button', { name: /^(Confirm|Verify|Continue)/ }); if (await ok.count()) await ok.first().click().catch(() => {})
  await see(/What stays, and why/); await tall('done'); await wide('done')
  const r = (await rows('pos_customers', '&id=eq.' + sam.id))[0]; is('record', [r.name, r.phone, r.email, !!r.deleted_at], ['Removed customer', null, null, true])
  is('texts', (await rows('sms_send_log', '&to_number=eq.%2B61400111222')).length, 0); is('memory', (await rows('aria_business_memory')).length, 0); is('do not text stays', (await rows('sms_suppression')).length, 1)
  is('no name on a sale', (await rows('pos_sales', '&customer_id=eq.' + sam.id)).length, 0); is('Mia', (await rows('pos_customers', '&id=eq.' + mia.id))[0].name, 'Mia Chen'); is('logged', (await rows('deletion_audit_log')).map(x => x.action).filter(Boolean), ['person_removal_started', 'person_removed'])
})
await step('the link on a customer', async () => { await go('/pos/customers/' + mia.id, 'Mia Chen'); const l = p.getByRole('link', { name: /What we keep about them/ }); await l.scrollIntoViewIfNeeded(); await shot('customer'); await l.click(); await see('What you keep, and what removing does') })

const body = JSON.stringify({ items: [{ product_id: 'x', product_name: 'Tea', quantity: 1, unit_price: 4, line_total: 4 }], total_amount: 4 })
await step('till: a sale kept by a newer version', async () => {
  await p.evaluate(([bid, body]) => { localStorage.setItem('aria_pos_unsaved_sale:new', JSON.stringify({ v: 9, ref: 'new', body, sold_at: '2026-12-26T01:00:00.000Z', state: 'waiting', attempts: 0, after: { business_id: bid, total: 4, item_count: 1, payment_method: 'cash' } })); localStorage.setItem('aria_pos_unsaved_sale:torn', '{"ref":') }, [BIZ, body])
  const sent = []; p.on('request', r => { if (r.url().endsWith('/api/pos/sale')) sent.push(r.postData()) })
  await go('/pos/terminal', /sales not saved yet/); await tap('Details'); await see(/newer version of Aria/); await see(/this page cannot read it/); await shot('till-newer'); await tap('Retry'); await p.waitForTimeout(2500); is('not sent', sent.length, 0)
  is('still there', await p.evaluate(() => [!!localStorage.getItem('aria_pos_unsaved_sale:new'), !!localStorage.getItem('aria_pos_unsaved_sale:torn')]), [true, true]); await p.evaluate(() => { localStorage.removeItem('aria_pos_unsaved_sale:new'); localStorage.removeItem('aria_pos_unsaved_sale:torn') })
})
await step('phone till: the same', async () => { if (only) await go('/pos/customers', 'Customers'); await p.evaluate(b => localStorage.setItem('aria_pos_offline_queue', JSON.stringify([{ v: 9, ref: 'z', queued_at: '', attempts: 0, body: JSON.parse(b) }])), body); await go('/pos/mobile', 'Aria POS'); await see(/newer version of Aria/); await wide('mobile'); await shot('mobile-newer'); await p.evaluate(() => localStorage.removeItem('aria_pos_offline_queue')) })
await step('approvals say it before the press', async () => {
  await db('DELETE', 'aria_autopilot_actions', '?id=not.is.null')
  for (const [n, kind, title] of [[11, 'refund_owed', 'Send A$18.00 back to Mia'], [12, 'connector_write', 'Send an email to the dairy'], [13, 'bas_reminder', 'Your BAS is due soon']]) await db('POST', 'aria_autopilot_actions', '', { id: uid(n), business_id: BIZ, kind, title, status: 'pending', domain: 'money', priority: 'important', requires_stepup: false, created_by: 'aria', amount_cents: n === 11 ? 1800 : null, action_data: {}, created_at: new Date().toISOString() })
  await go('/dashboard/approvals', 'Send an email to the dairy'); is('two of three', await p.getByText('This cannot be undone.').count(), 2); await wide('approvals'); await tall('approvals')
})
await finish()
