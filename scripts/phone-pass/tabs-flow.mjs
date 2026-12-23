// POS-2 — open tables and tabs at 384px, real buttons, against the pretend database.
//   node scripts/phone-pass/tabs-flow.mjs --out <dir> [--base …] [--fake …] [--theme light] [--width 384]     (start.sh must be running)
import { mkdirSync } from 'node:fs'
import chromiumPack from '@sparticuz/chromium'
import { chromium } from 'playwright-core'
const opt = (k, d) => { const i = process.argv.indexOf('--' + k); return i < 0 ? d : process.argv[i + 1] }
const out = opt('out', '/tmp/tabs-flow'), BASE = opt('base', 'http://127.0.0.1:3199'), FAKE = opt('fake', 'http://127.0.0.1:54399'), theme = opt('theme', 'dark'), width = Number(opt('width', '384'))
mkdirSync(out, { recursive: true })
await fetch(FAKE + '/__reset', { method: 'POST', body: '{}' })
for (const t of ['pos_online_orders', 'pos_product_modifier_groups', 'pos_variant_groups', 'pos_product_variants', 'pos_product_modifiers', 'pos_modifiers']) await fetch(FAKE + `/rest/v1/${t}?id=not.is.null`, { method: 'DELETE', headers: { apikey: 'stub' } })
await fetch(FAKE + '/rest/v1/pos_products?id=not.is.null', { method: 'PATCH', headers: { apikey: 'stub', 'content-type': 'application/json' }, body: JSON.stringify({ serial_tracked: false, is_weight_based: false, is_age_restricted: false, is_schedule_drug: false, requires_script: false, agent_bundle_product_id: null, agent_upsell_product_id: null, status: 'active', stock_quantity: 40, kds_station: 'kitchen', gst_exempt: false, tax_code_id: null }) })
const s = await (await fetch(FAKE + '/__session')).json()
const b = await chromium.launch({ executablePath: await chromiumPack.executablePath(), args: chromiumPack.args.filter(a => !/disable-web-security|single-process|no-zygote/.test(a)), headless: true })
const c = await b.newContext({ viewport: { width, height: 812 }, deviceScaleFactor: 1, hasTouch: true, isMobile: width < 600, timezoneId: 'Australia/Melbourne', locale: 'en-AU', reducedMotion: 'reduce', serviceWorkers: 'block', bypassCSP: true })
await c.addCookies([{ name: 'sb-127-auth-token', value: 'base64-' + Buffer.from(JSON.stringify(s)).toString('base64url'), url: BASE }])
await c.addInitScript(t => { localStorage.setItem('pos_theme', t); localStorage.setItem('aria-theme', t); localStorage.setItem('aria_pos_user', JSON.stringify({ id: 'owner', name: 'Owner', role: 'owner', loginAt: Date.now(), permissions: { can_void: true, can_refund: true } })) }, theme)
await c.route('**/*', r => (/^(data|blob):/.test(r.request().url()) || r.request().url().startsWith(BASE) || r.request().url().startsWith(FAKE) ? r.continue() : r.abort()))
await c.route('**/api/pos/variants**', r => r.fulfill({ json: { variants: [], modifiers: [], variantGroups: [] } })) // the made-up options would stand in front of every tap
await c.route('**/api/pos/products/*/modifiers', r => r.fulfill({ json: { groups: [] } }))
await c.route('**/api/pos/product-modifier-groups/bulk**', r => r.fulfill({ json: { cache: Object.fromEntries((new URL(r.request().url()).searchParams.get('product_ids') ?? '').split(',').map(i => [i, { hasModifiers: false, hasVariants: false }])), modifierGroups: {} } }))
const p = await c.newPage(); p.setDefaultTimeout(20000)
p.on('pageerror', e => console.log('     page error:', String(e.message).slice(0, 200)))
await p.addInitScript(() => addEventListener('DOMContentLoaded', () => { const x = document.createElement('style'); x.textContent = 'nextjs-portal{display:none} *,*::before,*::after{backdrop-filter:none!important;-webkit-backdrop-filter:none!important;animation:none!important;transition:none!important;filter:none!important}'; document.head.append(x) }))
p.on('dialog', d => { console.log('     dialog:', d.message().slice(0, 160)); d.accept() })
let n = 0, bad = 0
const shot = async name => { await p.waitForTimeout(400); await p.screenshot({ path: `${out}/${String(++n).padStart(2, '0')}-${name}.png` }) }
const step = async (name, f) => { try { await f(); console.log('ok  ', name) } catch (e) { bad++; console.log('FAIL', name, '::', String(e.message).split('\n').slice(0, 14).join(' ')); await shot('FAILED').catch(() => {}); if (!process.argv.includes('--all')) process.exit(1) } await shot(name.replace(/\W+/g, '-').slice(0, 40)).catch(() => {}) }
const tap = async (text, nth = 0) => { const l = p.getByRole('button', { name: text }).nth(nth); await l.scrollIntoViewIfNeeded(); await l.click() }
const see = t => p.getByText(t).first().waitFor()
const rows = async (t, q = '') => (await fetch(`${FAKE}/rest/v1/${t}?select=*${q}`, { headers: { apikey: 'stub' } })).json()
const until = async (what, get, want) => { for (let i = 0; i < 40; i++) { if (JSON.stringify(await get()) === JSON.stringify(want)) return; await p.waitForTimeout(500) } is(what, await get(), want) }
const is = (what, got, want) => { if (JSON.stringify(got) !== JSON.stringify(want)) throw new Error(`${what}: ${JSON.stringify(got)}, wanted ${JSON.stringify(want)}`) }
const small = () => p.evaluate(() => [...document.querySelectorAll('[data-added="pos-2"] button, [data-added="pos-2"] input')].filter(e => e.offsetParent && e.getBoundingClientRect().height < 43.5).map(e => e.textContent + ' ' + Math.round(e.getBoundingClientRect().height)))
const add = async k => { if (width < 768) await tap(/Products/); await p.locator('[data-product-id]').nth(k).click(); await p.waitForTimeout(900); const go = p.getByRole('button', { name: /Add to (cart|order)/i }); if (await go.count()) await go.first().click(); if (width < 768) await tap(/Cart \(/) }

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
console.log(bad ? bad + ' failed' : 'all steps passed'); await b.close(); process.exit(bad ? 1 : 0)
