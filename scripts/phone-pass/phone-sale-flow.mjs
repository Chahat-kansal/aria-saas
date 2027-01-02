// TILL-STALL — the phone till when the server does not answer, in the real app on the pretend database. Run like till-flow.mjs.
import { p, BASE, FAKE, shot, step, see, rows, until, is, finish } from './till-browser.mjs'
const db = (m, t, q, b) => fetch(`${FAKE}/rest/v1/${t}${q}`, { method: m, headers: { apikey: 'stub', 'content-type': 'application/json' }, body: b && JSON.stringify(b) })
const product = (await rows('pos_products'))[2]
await db('PATCH', 'pos_products', '?id=not.is.null', { builder_type: null }); await db('DELETE', 'pos_sales', '?id=not.is.null')
const sales = async () => (await rows('pos_sales', '&status=eq.completed')).length, kept = () => p.evaluate(() => JSON.parse(localStorage.getItem('aria_pos_offline_queue') ?? '[]').length)
// The made-up shop is a new one, so the welcome tour comes up over the page whenever it is ready.
await p.addLocatorHandler(p.getByText('Skip tour'), async l => { await l.click() })
const open = async () => { await p.goto(BASE + '/pos/mobile', { waitUntil: 'domcontentloaded', timeout: 240000 }); await p.getByText('Aria POS').first().waitFor({ timeout: 90000 }); await p.waitForTimeout(2500)
  await p.evaluate(() => { const v = document.createElement('canvas'); v.getContext('2d'); Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: async () => v.captureStream(1), enumerateDevices: async () => [] } }) }) }
const ring = async () => { await p.getByRole('button', { name: 'Scan', exact: true }).click(); const box = p.locator('input').last(); await box.waitFor({ timeout: 60000 }); await box.fill(product.barcode || product.sku); await box.press('Enter'); await p.waitForTimeout(1200)
  await p.getByRole('button', { name: /Charge →/ }).click(); await p.waitForTimeout(500) }
const pay = async () => { await p.getByRole('button', { name: 'Charge EFTPOS' }).click() }
await step('a normal sale', async () => { await open(); await ring(); await shot('pay'); await pay(); await see('Sale complete'); await until('one sale', sales, 1); is('nothing kept', await kept(), 0) })
await step('no answer at all: 8 seconds, then on with the next customer', async () => {
  await p.route('**/api/pos/sale', () => {}); await open(); await ring(); const t = Date.now(); await pay(); await p.waitForTimeout(600); is('already on the phone', await kept(), 1)
  await see('Sale saved offline'); const s = (Date.now() - t) / 1000; is('waited 7 to 11 seconds', s > 7 && s < 11, true); await shot('kept'); is('not on the server', await sales(), 1)
})
await step('the page is closed and opened again: it goes, once', async () => { await p.unroute('**/api/pos/sale'); await open(); await until('two sales', sales, 2); await until('nothing kept', kept, 0) })
await step('saved, but the answer is late: it turns to complete, once', async () => {
  await p.route('**/api/pos/sale', async r => { const a = await r.fetch(); await new Promise(d => setTimeout(d, 13000)); await r.fulfill({ response: a }).catch(() => {}) }); await ring(); await pay(); await see('Sale saved offline'); await see('Sale complete'); is('nothing kept', await kept(), 0); is('three sales', await sales(), 3); await p.unroute('**/api/pos/sale')
})
await step('kept sales go by themselves, with the page left open', async () => {
  await p.route('**/api/pos/sale', r => r.abort()); await p.getByRole('button', { name: 'New sale' }).click(); await ring(); await pay(); await see('Sale saved offline'); await p.unroute('**/api/pos/sale'); await until('four sales', sales, 4, 60000); await until('nothing kept', kept, 0)
})
await finish()
