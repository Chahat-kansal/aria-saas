// POS-1 — the real app as each kind of business, against the pretend database (scripts/phone-pass). No real data.
//   node scripts/pos/type-sweep.mjs --part types|flows --out <dir> [--base http://127.0.0.1:3399] [--fake http://127.0.0.1:54599] [--only cafe,liquor]
// Needs the fake database and `next dev` pointed at it (see scripts/phone-pass/start.sh). Stops itself after 9 minutes.
import { mkdirSync, writeFileSync, existsSync, readFileSync } from 'node:fs'
import chromiumPack from '@sparticuz/chromium'
import { chromium } from 'playwright-core'

const argv = process.argv.slice(2), opt = (k, d) => { const i = argv.indexOf('--' + k); return i < 0 ? d : argv[i + 1] }
const BASE = opt('base', 'http://127.0.0.1:3399'), FAKE = opt('fake', 'http://127.0.0.1:54599'), out = opt('out', '/tmp/type-sweep'), part = opt('part', 'types')
const TYPES = opt('only', 'cafe,restaurant,bakery,liquor,grocery,retail').split(',')
const DEADLINE = Date.now() + 9 * 60_000
mkdirSync(out, { recursive: true })
const MENU = ['Laybys', 'Split Groups', 'Kitchen (Expo)', 'Recipes & Costing', 'Waste Log', 'Expiry Tracking', 'Shelf Tickets', 'Sale Keys', 'Modifiers', 'Kitchen Stations', 'Surcharging', 'Future Prices', 'EOD Markdown', 'Production Plan', 'Fitting Rooms', 'Mobile Scanner']
const SECTIONS = ['Register', 'Inventory', 'Customers', 'Marketing', 'Reporting', 'AI Agents', 'Setup', 'Utilities']

const rest = async (path, method = 'GET', body) => {
  const r = await fetch(FAKE + path, { method, headers: { 'Content-Type': 'application/json', Prefer: 'return=representation', apikey: 'stub', Authorization: 'Bearer stub' }, body: body === undefined ? undefined : JSON.stringify(body) })
  const t = await r.text(); try { return { status: r.status, data: JSON.parse(t) } } catch { return { status: r.status, data: t } }
}
const business = async () => (await rest('/rest/v1/businesses?select=id,name,industry,industry_subtype,enterprise_policies,pos_enabled')).data?.[0]
const session = (await rest('/__session')).data

let browser
async function open(width, height) {
  await browser?.close().catch(() => {})
  browser = await chromium.launch({ executablePath: await chromiumPack.executablePath(), args: chromiumPack.args.filter(a => !/disable-web-security|single-process|no-zygote/.test(a)), headless: true })
  const c = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, hasTouch: width < 800, isMobile: width < 800, timezoneId: 'Australia/Melbourne', locale: 'en-AU', reducedMotion: 'reduce', serviceWorkers: 'block', bypassCSP: true })
  await c.addCookies([{ name: 'sb-127-auth-token', value: 'base64-' + Buffer.from(JSON.stringify(session)).toString('base64url'), url: BASE }])
  await c.addInitScript(() => { try {
    for (const k of ['aria_tour_done', 'aria_tour_completed', 'aria-tour-seen', 'pwa-install-dismissed', 'aria_install_dismissed']) localStorage.setItem(k, '1')
    localStorage.setItem('aria_pos_user', JSON.stringify({ id: 'owner', name: 'Sam Owner', role: 'owner', loginAt: Date.now() }))
  } catch { /* first paint of about:blank */ } })
  await c.route('**/*', r => (/^(data|blob):/.test(r.request().url()) || r.request().url().startsWith(BASE) || r.request().url().startsWith(FAKE) ? r.continue() : r.abort()))
  const p = await c.newPage(); p.setDefaultTimeout(20_000)
  const errors = []; p.on('pageerror', e => errors.push(String(e.message).slice(0, 160)))
  return { p, errors }
}
const has = async (p, text, exact = true) => (await p.getByText(text, { exact }).count()) > 0
const till = async p => { await p.goto(BASE + '/pos/terminal', { waitUntil: 'domcontentloaded', timeout: 240_000 }); await p.getByText('Shiraz 750ml').first().waitFor({ timeout: 240_000 }) }

async function setType(type) {
  await rest('/__reset', 'POST', {})
  const b = await business()
  const set = await rest(`/rest/v1/businesses?id=eq.${b.id}`, 'PATCH', { industry: type === 'none' ? null : type, enterprise_policies: null, terminal_layout: null })
  const items = (await rest('/rest/v1/pos_products?select=id&order=id&limit=3')).data
  await rest(`/rest/v1/pos_products?id=eq.${items[0].id}`, 'PATCH', { name: 'Loose Almonds', is_weight_based: true, price_per_kg: 12.5, is_age_restricted: false, is_active: true, status: 'active', stock_quantity: 50 })
  await rest(`/rest/v1/pos_products?id=eq.${items[1].id}`, 'PATCH', { name: 'Shiraz 750ml', is_age_restricted: true, is_weight_based: false, is_active: true, status: 'active', stock_quantity: 50 })
  await rest(`/rest/v1/pos_products?id=eq.${items[2].id}`, 'PATCH', { name: 'Scan Me Biscuits', barcode: '9300000000017', is_age_restricted: false, is_weight_based: false, is_active: true, status: 'active', stock_quantity: 50 })
  return set.status
}
const results = existsSync(out + '/result.json') ? JSON.parse(readFileSync(out + '/result.json', 'utf8')) : {}
const save = () => writeFileSync(out + '/result.json', JSON.stringify(results, null, 1))
const step = async (bag, name, f) => { try { bag[name] = await f() } catch (e) { bag[name] = 'FAILED: ' + String(e.message).split('\n')[0].slice(0, 200) } save() }

if (part === 'types') {
  for (const type of TYPES) {
    if (Date.now() > DEADLINE - 70_000) { console.log('out of time before', type); break }
    const r = results[type] = { patched: await setType(type) }
    // Tablet: the menu, and what the till shows.
    let { p, errors } = await open(1024, 768)
    await step(r, 'till_opens', async () => { await till(p); return true })
    await step(r, 'asks_type', async () => (await p.locator('[data-added="pos-1-type"]').count()) > 0)
    await step(r, 'kitchen_button_on_till', async () => (await p.getByRole('button', { name: /Kitchen/ }).count()) > 0)
    await step(r, 'layout', async () => { for (const l of ['Search-First', 'Fast Grid', 'Shelf', 'Carousel', 'Masonry']) if (await p.getByText(l, { exact: false }).count()) return l; return 'not seen' })
    await step(r, 'online_orders_bell', async () => (await p.getByText('Incoming online orders').count()) > 0)
    await p.screenshot({ path: `${out}/${type}-1024.png` }).catch(() => {})
    await step(r, 'menu', async () => {
      const shown = new Set(); const look = async () => { for (const m of MENU) if (await has(p, m)) shown.add(m) }
      await look()
      for (const s of SECTIONS) { const b = p.getByText(s, { exact: true }).first(); if (await b.count()) { await b.click({ timeout: 3000 }).catch(() => {}); await p.waitForTimeout(250); await look() } }
      return MENU.filter(m => shown.has(m))
    })
    await step(r, 'order_type_once_an_item_is_rung_up', async () => {
      await p.getByText('Shiraz 750ml').first().click(); await p.waitForTimeout(1200)
      const add = p.getByRole('button', { name: /^Add( to (order|cart))?/ }).first(); if (await add.count()) await add.click({ timeout: 2000 }).catch(() => {})
      await p.waitForTimeout(600); return (await p.getByText(/Takeaway|Dine-in/).count()) > 0
    })
    if (r.order_type_once_an_item_is_rung_up === true) await step(r, 'dine_in_opens_floor_plan', async () => { await p.getByText('Dine-in').first().click(); await p.getByText('Floor Plan — Select Table').waitFor({ timeout: 8000 }); return true })
    await p.keyboard.press('Escape').catch(() => {})
    const fresh = async () => { await p.evaluate(() => sessionStorage.clear()); await till(p) }
    await step(r, 'id_prompt_for_an_18_plus_item', async () => {
      await fresh(); await p.getByText('Shiraz 750ml').first().click(); await p.waitForTimeout(1200)
      const add = p.getByRole('button', { name: /^Add( to (order|cart))?/ }).first(); if (await add.count()) await add.click({ timeout: 2000 }).catch(() => {})
      // Not Escape here: on the till it asks to clear the cart.
      await p.getByRole('button', { name: /Charge A\$/ }).first().click({ timeout: 8000 }); await p.keyboard.press('F9')
      await p.getByRole('button', { name: /Confirm Payment|Complete \(Training\)/ }).first().click({ timeout: 8000 }).catch(async e => { await p.screenshot({ path: `${out}/${type}-id-step.png` }); throw e })
      await p.getByText('Age verification required').waitFor({ timeout: 8000 }); return true
    })
    await step(r, 'barcode_adds_the_item', async () => {
      await fresh(); const before = await p.getByText('Scan Me Biscuits').count()
      await p.locator('body').click({ position: { x: 5, y: 5 } }).catch(() => {}); await p.keyboard.type('9300000000017'); await p.keyboard.press('Enter'); await p.waitForTimeout(1500)
      const add = p.getByRole('button', { name: /^Add( to (order|cart))?/ }).first(); if (await add.count()) await add.click({ timeout: 2000 }).catch(() => {})
      await p.waitForTimeout(500); return (await p.getByText('Scan Me Biscuits').count()) > before
    })
    await fresh()
    await step(r, 'weighed_item_asks_weight', async () => { await p.getByText('Loose Almonds').first().click(); await p.getByText('Enter weight').waitFor({ timeout: 8000 }); return true })
    await step(r, 'new_item_18_plus', async () => p.evaluate(async t => {
      const res = await fetch('/api/pos/products', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Sweep item ' + t, price: 5 }) })
      const d = await res.json(); return res.ok ? !!d.product?.is_age_restricted : 'refused ' + res.status + ' ' + (d.error ?? d.message ?? '')
    }, type))
    r.page_errors_tablet = errors.slice(0, 3)
    // Phone: does it fit, and what does it start on.
    ;({ p, errors } = await open(384, 800))
    await step(r, 'phone_opens', async () => { await till(p); return true })
    await step(r, 'phone_wider_than_screen_px', async () => p.evaluate(() => Math.max(0, document.documentElement.scrollWidth - window.innerWidth)))
    await step(r, 'phone_bottle_pictures', async () => p.evaluate(() => document.querySelectorAll('[data-redrawn="item-picture"] svg').length))
    r.page_errors_phone = errors.slice(0, 3)
    await p.screenshot({ path: `${out}/${type}-384.png` }).catch(() => {})
    console.log(type, JSON.stringify(r).slice(0, 900))
  }
}

if (part === 'flows') {
  const r = results.flows = {}
  await setType('none')
  let { p, errors } = await open(384, 800)
  await step(r, 'no_type_till_asks', async () => { await till(p); await p.locator('[data-added="pos-1-type"]').waitFor({ timeout: 10_000 }); return true })
  await step(r, 'answer_saved_and_banner_gone', async () => {
    await p.getByRole('button', { name: 'Liquor / Bottle shop' }).click()
    await p.locator('[data-added="pos-1-type"]').waitFor({ state: 'detached', timeout: 15_000 })
    return (await business()).industry
  })
  await step(r, 'switch_kitchen_on_for_a_bottle_shop', async () => {
    await p.goto(BASE + '/pos/settings/business-type', { waitUntil: 'domcontentloaded', timeout: 240_000 })
    const sw = p.getByRole('switch', { name: /Kitchen screen/ }); await sw.waitFor({ timeout: 240_000 })
    const before = await sw.getAttribute('aria-checked'); await sw.click()
    await p.waitForFunction(() => document.querySelector('[role=switch][aria-checked=true]') && [...document.querySelectorAll('[role=switch]')].some(e => /Kitchen screen/.test(e.textContent) && e.getAttribute('aria-checked') === 'true'), null, { timeout: 15_000 })
    return { before, stored: (await business()).enterprise_policies }
  })
  await step(r, 'settings_page_wider_than_screen_px', async () => p.evaluate(() => Math.max(0, document.documentElement.scrollWidth - window.innerWidth)))
  await p.screenshot({ path: `${out}/flows-switches-384.png`, fullPage: false }).catch(() => {})
  await step(r, 'change_type_on_settings_page', async () => {
    await p.getByText('Convenience store', { exact: true }).first().click(); await p.getByRole('button', { name: 'Save business type' }).click()
    await p.waitForTimeout(2500); return (await business()).industry
  })
  r.page_errors_phone = errors.slice(0, 3)
  ;({ p, errors } = await open(1024, 768))
  await step(r, 'kitchen_on_shows_on_menu_and_till', async () => {
    await rest(`/rest/v1/businesses?id=eq.${(await business()).id}`, 'PATCH', { industry: 'liquor' })
    await till(p)
    // The menu learns the business a moment after the items arrive: wait for it rather than look once.
    const menu = await p.getByText('Kitchen (Expo)', { exact: true }).first().waitFor({ timeout: 15_000 }).then(() => true, () => false)
    const laybysStill = await has(p, 'Laybys')
    await p.getByText('Shiraz 750ml').first().click(); await p.waitForTimeout(1200)
    const add = p.getByRole('button', { name: /^Add( to (order|cart))?/ }).first(); if (await add.count()) await add.click({ timeout: 2000 }).catch(() => {})
    await p.waitForTimeout(600)
    return { kitchen_on_menu: menu, laybys_still_on_menu: laybysStill, kitchen_button_on_till: (await p.getByRole('button', { name: /Kitchen/ }).count()) > 0, order_type_on_till: await p.getByText(/Takeaway|Dine-in/).first().waitFor({ timeout: 25_000 }).then(() => true, async () => { await p.screenshot({ path: `${out}/flows-liquor-kitchen.png` }); return false }) }
  })
  await step(r, 'setup_screen_saves', async () => {
    await p.goto(BASE + '/pos/setup/welcome', { waitUntil: 'domcontentloaded', timeout: 240_000 })
    await p.getByRole('button', { name: /Get started/ }).click({ timeout: 240_000 })
    await p.getByPlaceholder('Business name *').fill('Sweep Grocer'); await p.locator('select').first().selectOption('grocery')
    await p.getByRole('button', { name: /Continue/ }).click(); await p.getByRole('button', { name: 'Skip for now' }).click()
    await p.getByText('Start blank').click(); await p.getByRole('button', { name: /Open Aria/ }).click()
    await p.waitForURL(/\/pos\/terminal/, { timeout: 60_000 }); const b = await business(); return { industry: b.industry, name: b.name }
  })
  await step(r, 'service_sign_up_is_accepted', async () => {
    const res = await p.evaluate(async () => {
      const form = { trading_name: 'Sweep Swim School', legal_name: 'Sweep Swim School Pty Ltd', owner_name: 'Sam Owner', email: 'sam@example.com', phone: '', entity_type: 'company', abn: '', acn: '', gst_registered: 'no', industry: 'swim school', industry_subtype: '', address: '', city: '', business_state: 'VIC', postcode: '3000', year_established: '', staff_count: 'Just me', monthly_revenue: 'Under $10k', website: '', google_business_url: '', biggest_challenge: [], business_model: 'service' }
      const r = await fetch('/api/onboarding/submit', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ form, abn_valid: false }) })
      return { status: r.status, body: (await r.text()).slice(0, 200) }
    })
    const b = await business(); return { ...res, industry: b.industry, industry_subtype: b.industry_subtype }
  })
  r.page_errors_tablet = errors.slice(0, 3)
  console.log(JSON.stringify(r, null, 1))
}
await browser?.close().catch(() => {})
save()
