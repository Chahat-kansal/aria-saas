// MS-BOOK — customer accounts, the waitlist and booking deposits in the real app on the pretend database. No key is set: nothing is texted, emailed or charged.
// Start with start.sh, then: node scripts/phone-pass/book-flow.mjs --all --base … --fake … --width 384 (and 1280)
import { p, BASE, FAKE, shot, step, tap, see, rows, until, is, add, finish, width } from './till-browser.mjs'
const db = (m, t, q, b) => fetch(`${FAKE}/rest/v1/${t}${q}`, { method: m, headers: { apikey: 'stub', 'content-type': 'application/json' }, body: b && JSON.stringify(b) })
const fits = async what => is(what + ' fits', await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true)
const go = async (path, text) => { await p.goto(BASE + path, { waitUntil: 'domcontentloaded', timeout: 240000 }); await p.getByText(text).first().waitFor({ timeout: 120000 }); await p.waitForTimeout(1500) }
const who = (await rows('pos_customers'))[0], BIZ = who.business_id
await db('DELETE', 'pos_customer_transactions', '?id=not.is.null'); await db('PATCH', 'pos_customers', '?id=not.is.null', { current_balance_cents: 0, credit_limit_cents: 0, deleted_at: null, merged_into: null })
await db('DELETE', 'agent_settings', '?agent_type=in.(house_accounts,booking_deposits,booking_waitlist)')
// The made-up booking hours have several rows for one day, which the real table does not allow.
await db('DELETE', 'booking_availability', '?id=not.is.null'); await db('DELETE', 'business_hours', '?id=not.is.null'); for (let d = 0; d < 7; d++) await db('POST', 'booking_availability', '', { business_id: BIZ, day_of_week: d, start_time: '09:00:00', end_time: '17:00:00', buffer_minutes: 0, is_available: true })
await db('DELETE', 'bookings', '?id=not.is.null'); p.setDefaultTimeout(60000)
await step('open an account', async () => { await go('/dashboard/customer-tabs', 'No customer has an account yet.'); await shot('accounts-empty'); await tap('Open an account'); await p.getByLabel('Which customer?').fill(who.name.slice(0, 5)); await tap(new RegExp('^' + who.name)); await p.getByLabel('The most they may owe').fill('20'); await shot('accounts-add'); await p.getByRole('button', { name: 'Open the account' }).click(); await see('The account is open.'); await see('Limit A$20.00'); await fits('accounts') })
if (width > 900) await step('a till sale goes on it', async () => {
  await go('/pos/terminal', /Close reg\.|Register is closed/); await p.waitForTimeout(8000); await add(2); await see(/^Charge A\$/); const box = p.getByPlaceholder('+ Cust.'); await box.fill(who.name.slice(0, 5)); await p.getByRole('button', { name: new RegExp(who.name) }).first().dispatchEvent('mousedown'); await p.waitForTimeout(2500)
  await tap(/^Charge A\$/); await tap('On account'); await see(/owes A\$0\.00 now/); await shot('till-account'); await tap(/^Put A\$/)
  await until('one line', async () => (await rows('pos_customer_transactions')).map(r => r.transaction_type), ['charge']); await shot('till-account-receipt')
})
if (width <= 900) await db('POST', 'pos_customer_transactions', '', { business_id: BIZ, customer_id: who.id, transaction_type: 'charge', amount_cents: 1250, description: 'Sale POS-0009', created_at: new Date(Date.now() - 40 * 86400e3).toISOString() })
await step('payment, credit, the lines', async () => {
  const owed = (await rows('pos_customer_transactions'))[0].amount_cents; await go('/dashboard/customer-tabs', who.name); await tap(new RegExp(who.name)); await see('Every line'); await p.getByLabel('Amount received').fill('1.00'); await p.getByLabel('How they paid').selectOption('cash'); await tap('Save payment'); await see(/A\$1\.00 received/)
  await until('drawer', async () => (await rows('pos_cash_movements', '&note=eq.Account payment')).map(r => [r.type, Number(r.amount)]), [['cash_in', 1]]); await p.getByLabel('Amount', { exact: true }).fill('0.50'); await p.getByLabel('Why').fill('Broken lid'); await tap('Add the line'); await see('Credit note: Broken lid'); await see(new RegExp(`Owes A\\$${((owed - 150) / 100).toFixed(2)}`)); await shot('accounts-one'); await fits('one account')
})
await step('the waitlist at the door', async () => {
  await go('/dashboard/bookings?tab=waitlist', 'At the door'); await p.getByLabel('Name').fill('Kim'); await p.getByLabel('Mobile').fill('0400 000 111'); await tap('Add'); await see('Kim is on the list.'); await see(/A table is free/); await shot('waitlist'); await fits('waitlist'); await p.getByLabel(/Guests can join on the booking page/).click(); await until('on', async () => (await rows('agent_settings', '&agent_type=eq.booking_waitlist'))[0]?.config.on, true)
})
await step('deposits say why they are not active', async () => { await go('/dashboard/bookings?tab=deposits', 'Who pays a deposit?'); await see(/Not active yet/); await p.getByLabel('Only bigger groups').check(); await p.getByRole('button', { name: 'Save', exact: true }).click(); await see('What a guest reads before paying'); await shot('deposits'); await fits('deposits') })
await step('a guest joins for a taken time, and still books without a deposit', async () => {
  const slug = (await rows('businesses'))[0].slug; await go('/book/' + slug, /online/i); const skip = p.getByRole('button', { name: /No preference/ }); if (await skip.count()) await skip.click(); await tap('Month after'); await p.locator('button[aria-pressed]').nth(14).click(); await p.getByRole('button', { name: 'See times' }).click(); await see('Choose a time'); await p.waitForTimeout(3000); await shot('book-times')
  // Take one time at every table.
  const time = await p.locator('button[aria-label$="am"], button[aria-label$="pm"]').first().getAttribute('aria-label'); console.log('     first time:', time)
  const day = (await p.evaluate(() => performance.getEntriesByType('resource').map(r => r.name).filter(n => n.includes('/availability?')).pop())), q = new URL(day).searchParams, a = await (await fetch(day)).json(), first = a.availability.find(x => x.available).time
  for (const t of await rows('pos_tables')) await db('POST', 'bookings', '', { business_id: BIZ, customer_name: 'Full', booking_date: q.get('date'), booking_time: first + ':00', duration_minutes: 60, party_size: 2, status: 'confirmed', table_id: t.id, source: 'manual' })
  await p.getByRole('button', { name: '← Back' }).click(); await p.getByRole('button', { name: 'See times' }).click(); await p.waitForTimeout(3000); await tap('Join the waitlist'); await p.getByLabel('Which time?').selectOption(first); await p.getByLabel('Your name').fill('Sam'); await p.getByLabel('Your mobile').fill('0400 000 222'); await shot('book-join'); await fits('join'); await tap(/^Join for/); await see('You are on the waitlist'); await shot('book-joined')
  await p.getByRole('link', { name: /See your place/ }).click(); await see('You are first in line'); await shot('place'); await fits('place'); await tap('Leave the list'); await see('You have left the waitlist.')
})
await finish()
