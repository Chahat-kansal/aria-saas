// TRY-OUT — the whole life of one: nothing to learn from, choose, start, running, two weeks up, keep. Real page, real routes, pretend database.
//   node scripts/phone-pass/try-outs-flow.mjs --out <dir> --theme light [--width 390]     (start.sh must be running)
import { existsSync, readFileSync } from 'node:fs'
import { p, FAKE, BASE, step, see, rows, until, is, finish, out, width } from './till-browser.mjs'
const H = { apikey: 'stub', authorization: 'Bearer stub', 'content-type': 'application/json', prefer: 'return=representation' }
const api = async (m, path, body) => { const r = await fetch(`${FAKE}/rest/v1/${path}`, { method: m, headers: H, body: body && JSON.stringify(body) }); if (!r.ok) throw new Error(path + ': ' + await r.text()) }
const cron = async () => { const r = await fetch(BASE + '/api/cron/timed-prices', { headers: { authorization: 'Bearer stub' } }); if (!r.ok) throw new Error('job: ' + await r.text()) }
const day = n => new Date(Date.now() + n * 864e5).toLocaleDateString('en-CA', { timeZone: 'Australia/Melbourne' })
const id = (a, n) => `${a}-0000-4000-8000-${String(n).padStart(12, '0')}`
const [juice, shake, choc] = await rows('pos_products', '&order=id&limit=3'), biz = juice.business_id, CAT = id('6aaaaaaa', 1)
await api('DELETE', 'pos_sale_items?id=not.is.null'); await api('DELETE', 'pos_sales?id=not.is.null')
for (const t of ['scheduled_price_changes', 'pos_scheduled_price_changes', 'pos_future_prices']) await api('DELETE', t + '?id=not.is.null')
await api('DELETE', 'agent_settings?agent_type=eq.try_outs')
await api('PATCH', 'pos_products?id=not.is.null', { gst_exempt: false, tax_rate: 10 })
for (const [x, b] of [[juice, { name: 'Orange Juice', description: 'Fresh squeezed, with ice and mint', price: 6, cost_price: 2.4 }], [shake, { name: 'Chocolate Milkshake', description: null, price: 8.5, cost_price: 2.9 }], [choc, { name: 'Iced Mocha', description: null, price: 7.5, cost_price: 2.2 }]]) await api('PATCH', 'pos_products?id=eq.' + x.id, { ...b, category_id: CAT, image_url: `${BASE}/try-out-photo/${b.name.replace(/ /g, '-')}.jpg` })
let n = 0
const sell = async (list, ago) => { // list: [product, how many, price]
  const sale = id('7aaaaaaa', ++n), at = new Date(Date.now() - ago * 864e5).toISOString(), total = list.reduce((s, x) => s + x[1] * x[2], 0)
  await api('POST', 'pos_sales', { id: sale, business_id: biz, status: 'completed', created_at: at, sale_number: 'T' + n, total_amount: total })
  await api('POST', 'pos_sale_items', list.map(([x, q, price], i) => ({ id: id('8aaaaaaa', n * 10 + i), business_id: biz, sale_id: sale, product_id: x.id, product_name: x.name, quantity: q, returned_quantity: 0, unit_price: price, line_total: q * price })))
}
const doc = async () => (await rows('agent_settings', '&agent_type=eq.try_outs'))[0].config
const item = async () => { const x = (await rows('pos_products', '&id=eq.' + juice.id))[0]; return [x.name, Number(x.price)] }
const pics = process.env.PICS ?? '' // a folder with Orange-Juice.jpg and so on, for pictures of the page
await p.route('**/try-out-photo/*', r => { const f = pics + '/' + r.request().url().split('/').pop(); return existsSync(f) ? r.fulfill({ contentType: 'image/jpeg', body: readFileSync(f) }) : r.abort() })
await p.route('**/api/try-outs/names', r => r.fulfill({ json: { names: [{ name: 'Fresh Orange & Mint', line: 'Squeezed orange over ice, with a slice and mint.', claims: ['The orange is squeezed here', 'The mint is real'] }, { name: 'Iced Orange', line: 'Squeezed orange in a tall glass, over ice.', claims: ['The orange is squeezed here'] }, { name: 'Large Fresh Orange', line: 'A tall glass of squeezed orange.', claims: ['The orange is squeezed here'] }] } }))
await p.addLocatorHandler(p.getByRole('button', { name: 'Dismiss for today' }), async x => { await x.click() })
await p.addLocatorHandler(p.getByText('Skip tour', { exact: true }), async x => { await x.click() }, { noWaitAfter: true })
const main = p.locator('#main-content'), snap = async name => { await main.evaluate(e => e.scrollTo(0, 0)); await p.waitForTimeout(700); const h = await main.evaluate(e => e.scrollHeight + innerHeight - e.clientHeight); await p.setViewportSize({ width, height: Math.max(812, h) }); await p.waitForTimeout(300); await p.screenshot({ path: `${out}/${name}.png` }); await p.setViewportSize({ width, height: 812 }) }
const open = () => p.goto(BASE + '/dashboard/try-outs', { waitUntil: 'domcontentloaded', timeout: 240000 })

await step('too few sales: it says so and offers nothing', async () => { await sell([[juice, 1, 6]], 2); await open(); await see('Not enough sales to learn from yet'); await see('1 of 4'); await snap('1-not-yet') })
await step('four weeks of sales: juice comes first', async () => {
  for (let d = 28; d >= 1; d--) await sell([[juice, 6, 6], [shake, 5, 8.5], [choc, 5, 7.5]], d)
  await open(); await see(/Start with Orange Juice\. It sells steadily/); await p.getByRole('button', { name: 'Fresh Orange & Mint' }).waitFor(); await see('$7.50')
  is('break even', await main.locator('[class*=num]').innerText(), '30'); await snap('2-choose') })
await step('nothing starts until every claim is ticked; a slogan of the owner\'s own is theirs, a diet word is not', async () => {
  const go = main.getByRole('button', { name: /^Start on/ }); is('locked', await go.isDisabled(), true)
  await main.getByLabel('Or type your own').fill('Vegan orange'); await see(/allergen list/); await main.getByLabel('Or type your own').fill(''); await main.getByRole('button', { name: 'Fresh Orange & Mint' }).click()
  await main.getByLabel(/Extra cost/).fill('0.35'); is('break even with the extra cost', await main.locator('[class*=num]').innerText(), '32')
  await main.getByLabel('First day').fill(day(1)); await main.getByLabel('The orange is squeezed here').check(); is('still locked', await go.isDisabled(), true); await main.getByLabel('The mint is real').check(); await go.click()
  await see(/^Starts /); is('item not touched yet', await item(), ['Orange Juice', 6]); await snap('3-waiting') })
await step('the job starts it on its day and only then', async () => { await cron(); is('not yet', await item(), ['Orange Juice', 6]); const d = await doc(); d.list[0].start = day(-8); d.list[0].end = day(5); await api('PATCH', 'agent_settings?agent_type=eq.try_outs', { config: d }); await cron(); is('on', await item(), ['Fresh Orange & Mint', 7.5]) })
await step('while it runs', async () => {
  await api('DELETE', 'pos_sale_items?id=not.is.null'); await api('DELETE', 'pos_sales?id=not.is.null'); for (let d = 8; d >= 0; d--) await sell([[juice, d === 3 ? 7 : 5, 7.5], [shake, 5, 8.5], [choc, 4, 7.5]], d + 0.001)
  await open(); await see('17 more to break even'); await see(/Day 9 of 14/); await snap('4-running')
  await p.pdf({ path: `${out}/poster.pdf`, preferCSSPageSize: true, printBackground: true }) })
await step('two weeks are up: the old one is back, and the result adds up', async () => {
  const d = await doc(); d.list[0].start = day(-14); d.list[0].end = day(-1); await api('PATCH', 'agent_settings?agent_type=eq.try_outs', { config: d })
  await api('DELETE', 'pos_sale_items?id=not.is.null'); await api('DELETE', 'pos_sales?id=not.is.null'); for (let k = 14; k >= 1; k--) await sell([[juice, k > 8 ? 5 : 6, 7.5], [shake, 5, 8.5], [choc, k > 4 ? 4 : 5, 7.5]], k)
  await cron(); is('back', await item(), ['Orange Juice', 6]); await open(); await see('It looks like you made $77 more.'); await see('$317'); await snap('5-result') })
await step('keep it', async () => { await main.getByRole('button', { name: 'Keep the new one' }).click(); await until('kept', item, ['Fresh Orange & Mint', 7.5]); await see('Tried before') })
await step('a price changed by hand is left alone', async () => { const d = await doc(); d.list.unshift({ ...d.list[0], id: '9aaaaaaa-0000-4000-8000-000000000001', status: 'running', was: d.list[0].now, now: { ...d.list[0].now, price: 9 } }); await api('PATCH', 'agent_settings?agent_type=eq.try_outs', { config: d }); await api('PATCH', 'pos_products?id=eq.' + juice.id, { price: 8 }); await cron(); is('untouched', await item(), ['Fresh Orange & Mint', 8]); is('said so', (await doc()).list[0].by_hand, true) })
await finish()
