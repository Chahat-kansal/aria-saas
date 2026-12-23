// POS-2 — open tables and tabs at 384px, real buttons, against the pretend database.
//   node scripts/phone-pass/tabs-flow.mjs --out <dir> [--base …] [--fake …] [--theme light] [--width 384]     (start.sh must be running)
import { p, c, b, out, width, theme, BASE, FAKE, shot, step, tap, see, rows, until, is, small, add, finish } from './till-browser.mjs'

await p.goto(BASE + '/pos/terminal', { waitUntil: 'domcontentloaded', timeout: 240000 })
await step('till opens', async () => { await p.getByRole('button', { name: /Tables and tabs/ }).waitFor({ timeout: 90000 }); await p.waitForTimeout(2500); const stay = p.getByRole('button', { name: 'Stay' }); if (await stay.count()) await stay.click(); await p.evaluate(t => document.documentElement.setAttribute('data-theme', t), theme) }) // the dev server mounts twice, which resets the theme
if (width < 768) await p.locator('div.h-16.grid-cols-3').first().screenshot({ path: `${out}/tab-bar.png` }).catch(() => {})
await step('order for a table', async () => { await add(1); await add(2); await tap('Table or tab'); await see('Free tables'); is('small controls', await small(), []) })
await step('table 3 chosen', async () => { await tap(/^Table 3/); await see('For'); is('small controls', await small(), []) })
await step('course set', async () => { await p.getByRole('button', { name: 'Line options' }).nth(1).click(); await tap('Seat and course'); await tap(/^2$/); /* the first line has no course, so course 2 waits */; is('small controls', await small(), []); await tap('Done') })
await step('course 1 sent, rest held', async () => { await tap('Send now, hold course 2'); await see(/Table 3: sent/); await until('orders', async () => (await rows('pos_kds_orders')).length, 1); is('bill', (await rows('pos_sales', '&source=eq.open_bill')).map(x => x.status), ['draft']) })
await step('list', async () => { await tap(/Tables and tabs/); await see(/Unpaid: 1/) })
await step('the bill', async () => { await tap(/Table 3.*items/); await see('More'); is('small controls', await small(), []) })
await step('send the held course', async () => { const h = p.getByRole('button', { name: /Send course 2|Send everything/ }).first(); await h.click(); await see(/Sent \d/); await until('tickets', async () => (await rows('pos_kds_tickets')).length, 2) })
await step('part payment', async () => { await tap('Pay part of it'); await p.getByLabel('Amount').fill('5'); await tap(/Taken in cash/); await see(/Paid .*cash/) })
await step('bill to print', async () => { await tap('Show or print bill'); await see('Not paid yet'); await tap('Cancel') })
await step('move to table 5', async () => { await tap('Move'); await tap(/^Table 5/); await until('tables', async () => (await rows('pos_tables')).filter(t => t.current_sale_id).map(t => t.name), ['5']); await see('Send everything').catch(() => {}); await p.waitForTimeout(1500) })
await step('pay the rest', async () => { await tap(/^Pay A\$/); await see('is already paid'); is('small controls', await small(), []) })
await step('rest by card', async () => { await tap(/Rest by card/); await until('sale', async () => (await rows('pos_sales', '&sale_number=eq.POS-0121')).map(x => [x.status, x.payment_method, x.source, x.split_cash]), [['completed', 'split', null, 5]]); is('left open', (await rows('pos_sales', '&source=eq.open_bill&status=in.(draft,partial_paid)')).length, 0); await until('tables', async () => (await rows('pos_tables')).filter(t => t.current_sale_id).length, 0); is('payments', (await rows('pos_sale_payments')).length, 2) })
await step('a tab while offline', async () => {
  await p.reload(); await p.getByRole('button', { name: /Tables and tabs/ }).waitFor(); await p.waitForTimeout(6000) // every part of the page is on the device before the connection goes
  await add(1); await tap('Table or tab'); await p.getByLabel('Name on the tab').fill('Priya'); await tap('Start'); await c.setOffline(true); await tap('Send to kitchen'); await see('has not reached the kitchen') })
await step('back online', async () => { await c.setOffline(false); await tap('Try now').catch(() => {}); await until('tab', async () => (await rows('pos_sales', '&source=eq.open_bill&status=eq.draft')).map(x => x.customer_name), ['Priya']) })
await step('close of day says so', async () => { await p.goto(BASE + '/pos/end-of-day', { waitUntil: 'domcontentloaded', timeout: 240000 }); await see(/1 table or tab is not paid/) })
await step('tables page', async () => { await p.goto(BASE + '/pos/tables', { waitUntil: 'domcontentloaded', timeout: 240000 }); await see('Table Management') })
await finish()
