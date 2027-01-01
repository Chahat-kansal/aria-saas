// MS-BRAND — the shop's logo and name everywhere a customer looks, against the pretend database.
//   node scripts/phone-pass/brand-flow.mjs --out <dir> [--base …] [--fake …]     (start.sh must be running)
import { createRequire } from 'module'
import fs from 'fs'
const require = createRequire(import.meta.url), sharp = require('sharp')
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d }
const out = arg('out', '/tmp/brand'), BASE = arg('base', 'http://127.0.0.1:3199'), FAKE = arg('fake', 'http://127.0.0.1:54399')
fs.mkdirSync(out, { recursive: true })
const { chromium } = require('playwright-core'), pack = (await import('@sparticuz/chromium')).default
const b = await chromium.launch({ executablePath: await pack.executablePath(), args: pack.args.filter(a => !/disable-web-security|single-process|no-zygote/.test(a)), headless: true })
let bad = 0
const check = (what, ok, seen = '') => { if (!ok) bad++; console.log((ok ? 'ok   ' : 'BAD  ') + what + (ok ? '' : ' ' + seen)) }
const session = await (await fetch(FAKE + '/__session')).json()
async function open(width, height) {
  const c = await b.newContext({ viewport: { width, height }, bypassCSP: true, deviceScaleFactor: width < 700 ? 2 : 1, isMobile: width < 700, hasTouch: width < 700 })
  const host = new URL(FAKE).hostname.split('.')[0]
  await c.addCookies([{ name: `sb-${host}-auth-token`, value: 'base64-' + Buffer.from(JSON.stringify(session)).toString('base64url'), url: BASE }])
  await c.addInitScript(() => addEventListener('DOMContentLoaded', () => { const x = document.createElement('style'); x.textContent = 'nextjs-portal{display:none} canvas:not([data-logo-crop]):not([data-logo-paper]){display:none!important} *,*::before,*::after{backdrop-filter:none!important;animation:none!important;transition:none!important}'; document.head.append(x) }))
  await c.addInitScript(() => { try { for (const k of ['aria_tour_done', 'aria_tour_completed', 'aria-tour-seen', 'pwa-install-dismissed', 'aria_install_dismissed']) localStorage.setItem(k, '1'); localStorage.setItem('aria_pos_user', JSON.stringify({ id: 'owner', name: 'Owner', role: 'owner', loginAt: Date.now(), permissions: {} })) } catch { /* fine */ } })
  return c
}
const go = async (p, path) => { await p.goto(BASE + path, { waitUntil: 'domcontentloaded', timeout: 240000 }) }
const wide = await sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="900" height="260"><text x="450" y="170" font-family="DejaVu Serif" font-style="italic" font-weight="700" font-size="170" text-anchor="middle" fill="#2D5240">Savour</text><rect x="120" y="215" width="660" height="14" fill="#7FB897"/></svg>')).png().toBuffer()
fs.writeFileSync(out + '/logo-in.png', wide)
const biz = async () => (await (await fetch(FAKE + '/rest/v1/businesses?select=*', { headers: { apikey: 'stub' } })).json())[0]
const PAGES = slug => ({ hub: '/' + slug, menu: '/' + slug + '/menu', store: '/store/' + slug, book: '/book/' + slug, loyalty: '/loyalty/' + slug, signin: '/loyalty/' + slug + '/signin', kiosk: '/kiosk/' + slug })
async function tour(tag, withLogo) {
  const shop = await biz(), c = await open(384, 832), p = await c.newPage()
  for (const [name, path] of Object.entries(PAGES(shop.slug))) {
    await go(p, path); await p.getByText('Savour').first().waitFor({ timeout: 25000 }).catch(() => {}); await p.waitForTimeout(1500)
    await p.screenshot({ path: `${out}/${tag}-${name}.png` })
    const text = await p.evaluate(() => document.body.innerText), broken = await p.evaluate(() => [...document.images].filter(i => i.complete && !i.naturalWidth && i.getClientRects().length).length)
    check(`${tag} ${name}: names the shop`, text.includes('Savour'), text.slice(0, 120)); check(`${tag} ${name}: no broken picture`, broken === 0, String(broken))
    check(`${tag} ${name}: Aria only in "powered by"`, !/\baria/i.test(text.replace(/powered by aria|follow on aria/ig, '')), (text.match(/.*\baria.*/i) ?? [''])[0])
    if (withLogo) check(`${tag} ${name}: shows the logo`, await p.evaluate(u => document.documentElement.outerHTML.includes(u), shop.logo_url))
    const og = await p.evaluate(() => document.querySelector('meta[property="og:image"]')?.content ?? '')
    if (name !== 'kiosk') check(`${tag} ${name}: preview picture`, withLogo ? og === shop.logo_url : /share-card/.test(og), og)
  }
  await c.close()
  await stage(tag + ' customer screen', async () => {
  const d = await open(1280, 800); await d.addInitScript(() => { let n = 0; const real = requestAnimationFrame.bind(window); window.requestAnimationFrame = f => (++n < 40 ? real(f) : setTimeout(() => f(performance.now()), 1500)) }) // the moving background never lets this machine take a picture
  const q = await d.newPage()
  await d.addInitScript(id => { localStorage.setItem('aria_active_business_id', id) }, shop.id)
  await go(q, '/pos/display'); await q.waitForTimeout(3500); await q.screenshot({ path: `${out}/${tag}-screen-idle.png` })
  await q.evaluate(() => localStorage.setItem('aria_display_state', JSON.stringify({ status: 'active', business_name: 'AriaPOS', items: [{ name: 'Flat white', price: 5, quantity: 2 }], total: 10, timestamp: Date.now() })))
  await q.waitForTimeout(1500); await q.screenshot({ path: `${out}/${tag}-screen-order.png` })
  const t = await q.evaluate(() => document.body.innerText + document.title)
  await q.evaluate(() => new BroadcastChannel('aria-pos-display').postMessage({ type: 'sale_completed', items: [{ name: 'Pale Ale beer can', category: 'beer', price: 9, quantity: 1 }], total: 9 }))
  await q.waitForTimeout(1200); await q.screenshot({ path: `${out}/${tag}-screen-thanks.png` })
  check(`${tag} customer screen: the shop, and not us`, t.includes('Savour') && !/\baria/i.test(t), t.slice(0, 200)); await d.close()
  })
}
const put = (t, v) => fetch(`${FAKE}/rest/v1/${t}?id=not.is.null`, { method: 'PATCH', headers: { apikey: 'stub', 'content-type': 'application/json' }, body: JSON.stringify(v) })
await put('businesses', { logo_url: null, loyalty_program_name: 'Aria Rewards' }); await put('pos_online_settings', { store_name: (await biz()).name }); await put('pos_settings', { loyalty_program_name: 'Rewards', receipt_logo_url: null })
const stage = async (name, f) => { try { await f() } catch (e) { bad++; console.log('STOPPED', name, e.stack.slice(0, 500)) } }
{
  await stage('no logo', () => tour('none', false))
  await stage('share card', async () => {
  const card = await fetch(BASE + '/api/public/share-card/' + (await biz()).slug); fs.writeFileSync(out + '/share-card.png', Buffer.from(await card.arrayBuffer()))
  check('share card is a picture', card.status === 200 && card.headers.get('content-type') === 'image/png', String(card.status)); check('share card for no shop', (await fetch(BASE + '/api/public/share-card/no-such-shop')).status === 404)
  })
  for (const [w, h] of [[384, 832], [1280, 900]]) await stage('editor ' + w, async () => {
    const c = await open(w, h), p = await c.newPage(); p.on('pageerror', e => console.log('PAGE ERROR', e.message.slice(0, 200)))
    await go(p, '/dashboard/settings#logo'); const box = p.locator('[data-logo-editor]')
    await box.getByRole('button', { name: /Add your logo|Change logo/ }).waitFor({ timeout: 120000 }); await box.screenshot({ path: `${out}/edit-${w}-before.png` })
    await box.locator('input[type=file]').setInputFiles({ name: 'l.png', mimeType: 'image/png', buffer: wide })
    await box.getByRole('button', { name: 'Save logo' }).waitFor(); await p.waitForTimeout(500); await box.screenshot({ path: `${out}/edit-${w}-crop.png` })
    const over = await p.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1); check(`editor ${w}: fits the screen`, !over)
    const small = await box.evaluate(e => [...e.querySelectorAll('button')].filter(x => x.getBoundingClientRect().height < 44).map(x => x.innerText)); check(`editor ${w}: every button 44px`, small.length === 0, small.join())
    const pad = box.getByRole('group'), r = await pad.boundingBox(); await p.mouse.move(r.x + 100, r.y + 100); await p.mouse.down(); await p.mouse.move(r.x + 130, r.y + 110, { steps: 4 }); await p.mouse.up(); await pad.focus(); for (let i = 0; i < 3; i++) await p.keyboard.press('ArrowLeft')
    await box.getByRole('button', { name: 'Save logo' }).click(); await box.getByText(/^Saved\./).waitFor({ timeout: 60000 }); await box.locator('[data-shop-logo]').waitFor(); await box.screenshot({ path: `${out}/edit-${w}-saved.png` })
    check(`editor ${w}: saved on the shop`, /business-logos\/.+\.png$/.test((await biz()).logo_url ?? ''), (await biz()).logo_url); await c.close()
  })
  await stage('stored files', async () => {
  const logo = (await biz()).logo_url
  for (const [n, u] of [['square', logo], ['receipt', logo.replace(/\.png$/, '-receipt.png')]]) { const f = Buffer.from(await (await fetch(u)).arrayBuffer()); fs.writeFileSync(`${out}/stored-${n}.png`, f); const m = await sharp(f).metadata(); console.log('     stored', n, m.width + 'x' + m.height, f.length, 'bytes') }
  })
  await stage('with a logo', () => tour('logo', true))
  const c = await open(384, 832), p = await c.newPage(); p.setDefaultTimeout(60000)
  await stage('staff', async () => {
  await go(p, '/staff/portal/more'); await p.locator('[data-shop]').waitFor({ timeout: 120000 }).catch(() => {}); await p.screenshot({ path: out + '/staff-more.png' }); check('staff app: shop at the top of More', await p.locator('[data-shop] img').count() === 1)
  })
  // The record links: each opens the chat with the record named and sends nothing.
  let asked = 0; p.on('request', r => { if (r.method() === 'POST' && /\/api\/aria\/ask$/.test(r.url())) asked++ })
  const first = async t => (await (await fetch(`${FAKE}/rest/v1/${t}?select=*&limit=1`, { headers: { apikey: 'stub' } })).json())[0]
  const at = { product: '/pos/products/' + (await first('pos_products')).id, customer: '/pos/customers/' + (await first('pos_customers')).id, supplier: '/pos/suppliers', sale: '/pos/sales-history/' + (await first('pos_sales')).id, crm_customer: '/dashboard/customers/' + ((await first('customers')) ?? {}).id }
  for (const [type, path] of Object.entries(at)) await stage('ask ' + type, async () => {
    await go(p, path); const l = p.locator(`[data-ask-about="${type}"]`).first()
    if (!await l.waitFor({ timeout: 90000 }).then(() => true, () => false)) { check('ask: ' + type, false, 'no link on ' + path); await p.screenshot({ path: `${out}/ask-${type}-missing.png` }); return }
    await l.scrollIntoViewIfNeeded(); await p.screenshot({ path: `${out}/ask-${type}.png` }); const href = await l.getAttribute('href')
    await go(p, href); await p.waitForFunction(() => [...document.querySelectorAll('textarea')].some(t => t.value.startsWith('Tell me about')), null, { timeout: 60000 }).catch(() => {}); await p.waitForTimeout(800); const v = await p.evaluate(() => [...document.querySelectorAll('textarea')].map(t => t.value).join('|'))
    check(`ask: ${type} is named in the box`, /Tell me about @/.test(v), v); if (type === 'sale') await p.screenshot({ path: out + '/ask-box.png' })
  })
  await stage('report', async () => { await go(p, '/pos/reports/inventory'); await p.locator('[data-ask-line]').first().waitFor({ timeout: 90000 }).then(() => check('ask: report rows', true), () => check('ask: report rows', false)); await p.screenshot({ path: out + '/ask-report.png' }) })
  check('ask: nothing was sent', asked === 0, String(asked)); await c.close()
  // Taking it off again.
  await stage('receipt', async () => { const s = await first('pos_sales'); await put('pos_sales', { receipt_token: 'tok', status: 'completed' }); const r = await open(384, 832), q = await r.newPage(); await go(q, '/receipt/' + s.id + '?t=tok'); await q.locator('[data-shop-logo]').waitFor({ timeout: 60000 }); await q.screenshot({ path: out + '/receipt-link.png' }); check('receipt link: shows the logo', true); await go(q, '/pos/history'); await q.waitForTimeout(6000); await q.screenshot({ path: out + '/history.png' }); await r.close() })
  await stage('remove', async () => {
  const e = await open(384, 832), q = await e.newPage(); await go(q, '/dashboard/settings'); const box = q.locator('[data-logo-editor]')
  await box.getByRole('button', { name: 'Remove' }).click({ timeout: 120000 }); await box.getByRole('button', { name: 'Yes, remove it' }).click(); await box.getByText(/^Removed\./).waitFor(); check('removed', (await biz()).logo_url === null); await e.close() })
}
await b.close(); console.log(bad ? bad + ' BAD' : 'ALL OK'); process.exit(bad ? 1 : 0)
