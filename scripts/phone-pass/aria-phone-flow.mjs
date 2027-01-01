// ARIA-PHONE-1 — the phone's home screen with a real thumb: touches are sent to the browser as touches, so what scrolls here scrolls on a phone.
//   CHROME=<chrome> node scripts/phone-pass/aria-phone-flow.mjs --out <dir>   (start.sh must be running)
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright-core'
const i = process.argv.indexOf('--out'), out = i < 0 ? '/tmp/aria-phone' : process.argv[i + 1], BASE = 'http://127.0.0.1:3199', FAKE = 'http://127.0.0.1:54399'
mkdirSync(out, { recursive: true }); await fetch(FAKE + '/__reset', { method: 'POST', body: '{}' })
const s = await (await fetch(FAKE + '/__session')).json()
const b = await chromium.launch({ executablePath: process.env.CHROME, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'], headless: true })
// start.sh restarts the dev server when it fills its memory; a page asked for in that moment is asked for again
const go = async (p, u) => { for (let k = 0; ; k++) try { return await p.goto(u, { timeout: 400000 }) } catch (e) { if (k > 4) throw e; await p.waitForTimeout(8000) } }
let bad = 0; const ok = (name, yes, more = '') => { if (!yes) bad++; console.log(yes ? 'ok  ' : 'FAIL', name, more) }
for (const [w, h] of [[390, 800], [360, 640]]) {
  const c = await b.newContext({ viewport: { width: w, height: h }, hasTouch: true, isMobile: true, timezoneId: 'Australia/Melbourne', locale: 'en-AU', bypassCSP: true, serviceWorkers: 'block' })
  await c.addCookies([{ name: 'sb-127-auth-token', value: 'base64-' + Buffer.from(JSON.stringify(s)).toString('base64url'), url: BASE }])
  await c.addInitScript(() => { try { for (const k of ['aria_tour_done', 'aria_tour_completed', 'aria-tour-seen', 'pwa-install-dismissed', 'aria_install_dismissed']) localStorage.setItem(k, '1') } catch { /* no storage */ } })
  const p = await c.newPage(); p.setDefaultTimeout(180000); const errs = []; p.on('pageerror', e => errs.push(String(e).slice(0, 200)))
  const cdp = await c.newCDPSession(p), shot = n => p.screenshot({ path: `${out}/${w}x${h}-${n}.png` })
  const drag = async (x, y, X, Y, n = 12) => { await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] }); for (let k = 1; k <= n; k++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + (X - x) * k / n, y: y + (Y - y) * k / n }] }); await p.waitForTimeout(12) } await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await p.waitForTimeout(900) }
  const top = sel => p.locator(sel).evaluate(e => e.scrollTop), left = sel => p.locator(sel).evaluate(e => e.scrollLeft)
  await go(p, BASE + '/owner/sip-test/phone'); await p.locator('.ap-glance').waitFor()
  await p.locator('.ap-nt > div').first().waitFor({ timeout: 60000 }).catch(() => {}); ok('nothing on the lock screen runs off the side', await p.locator('.ap-nt > div').evaluateAll((l, w) => l.length > 0 && l.every(e => e.getBoundingClientRect().right <= w), w)); await shot('1-lock')
  await drag(w / 2, h * .6, w / 2, h * .25); await p.locator('.ap-glance').waitFor({ state: 'detached', timeout: 8000 }).catch(() => {}); ok('swipe up opens', await p.locator('.ap-glance').count() === 0)
  await p.waitForTimeout(800); await shot('2-home')
  const grid = await p.locator('.ap-board').evaluate(e => { const x = [...e.querySelectorAll('[data-p="0"] .ap-ic')].map(i => Math.round(i.getBoundingClientRect().left)); return [new Set(x).size, x.length] }); ok('icons stand in four straight columns', grid[0] === 4, grid.join(' of '))
  const small = await p.locator('.ap-home button:visible').evaluateAll(l => l.filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && !e.closest('.ap-dots') && (r.width < 44 || (r.height < 44 && !e.classList.contains('ap-find'))) }).map(e => e.className)); ok('everything is big enough to tap', !small.length, small.join())
  const icon = await p.locator('.ap-board .ap-app').nth(5).boundingBox()
  await drag(w - 40, icon.y + 20, 30, icon.y + 20); ok('sideways from an icon turns the page', await left('.ap-pages') > w * .8, String(await left('.ap-pages'))); await shot('3-page2')
  const cut = await p.locator('.ap-board').evaluate(e => { const b = e.getBoundingClientRect().bottom; return [...e.children].filter(c => c.getBoundingClientRect().bottom > b + 1).map(c => c.dataset.k) }); ok('no icon row is cut off', !cut.length, cut.join())
  await drag(30, h * .4, w - 30, h * .4)
  const lib = '[data-panel=library]', isOpen = n => p.locator(`.ap[data-layer=${n}]`).count().then(c => c === 1)
  await drag(w / 2, icon.y + 30, w / 2, icon.y - 190); ok('up from an icon opens search and all apps', await isOpen('library'))
  const t = await p.locator(lib + ' .ap-app').nth(5).boundingBox(); await drag(t.x + 30, Math.min(t.y + 20, h - 60), t.x + 30, 40); const s1 = await top(lib); ok('a thumb ON an icon scrolls all apps', s1 > 60, String(s1)); await shot('4-all-apps')
  for (let k = 0; k < 40; k++) await drag(w / 2, h * .9, w / 2, 40, 5).catch(() => {}); ok('the last app can be reached', await p.locator(lib).evaluate(e => e.scrollHeight - e.clientHeight - e.scrollTop < 3)); await shot('5-all-apps-end')
  await p.locator(lib).evaluate(e => e.scrollTo(0, 0)); await p.locator(lib + ' input').fill('oat'); await p.getByText('Products').waitFor({ timeout: 60000 }).catch(() => {}); ok('search finds a product in the shop', await p.locator(lib + ' .ap-r', { hasText: 'Oat Milk' }).count() > 0); await p.locator(lib + ' input').fill('count'); ok('search finds something to do', await p.locator(lib + ' .ap-r', { hasText: 'Count stock' }).count() > 0); await shot('5-search')
  await p.locator(lib + ' input').blur(); await drag(w / 2, 40, w / 2, h * .7); ok('pulling it down closes it', !await isOpen('library'))
  // panels follow the thumb, and can be sent back half way
  const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] })
  await touch('touchStart', 60, 30); for (let y = 40; y <= h * .5; y += 20) { await touch('touchMove', 60, y); await p.waitForTimeout(12) } await p.waitForTimeout(200)
  const y1 = await p.locator('[data-panel=shade]').evaluate(e => e.getBoundingClientRect().bottom); ok('the panel is under the thumb, not ahead of it', Math.abs(y1 - h * .45) < h * .12, Math.round(y1) + ' of ' + h)
  for (let y = h * .5; y >= 40; y -= 24) { await touch('touchMove', 60, y); await p.waitForTimeout(12) } await touch('touchEnd'); await p.waitForTimeout(900); ok('and goes back with it', !await isOpen('shade'))
  await drag(60, 20, 60, h * .5); ok('down from the top shows what is waiting', await isOpen('shade')); await shot('6-shade')
  const sw = await p.locator('.ap-sw').first().boundingBox(); await drag(w - 60, sw.y + 30, w - 260, sw.y + 30); await p.locator('.ap-sw').first().getByRole('button', { name: 'Later' }).tap(); await p.waitForTimeout(900); ok('pushed aside, a decision can be put off', await p.getByText('Put off for later').count() === 1); await shot('6-later')
  await p.locator('.ap-ls .ap-r', { hasText: 'Comes back at' }).click(); await p.waitForTimeout(400); ok('and brought back', await p.getByText('Put off for later').count() === 0)
  for (let k = 0; k < 6; k++) { await drag(w / 2, h * .75, w / 2, h * .1, 8); if (!await isOpen('shade')) break } ok('pushing it up closes it', !await isOpen('shade'))
  const settle = async (x, y, ms) => { await touch('touchStart', x, y); await p.waitForTimeout(ms) }
  const st = await p.locator('[data-k=stock]').boundingBox(); await settle(st.x + 20, st.y + 20, 900); await touch('touchEnd'); await p.waitForTimeout(400)
  ok('holding an icon shows what it can do', await p.locator('.ap-cm').getByText('Count stock').isVisible()); await shot('7-hold'); await p.locator('.ap-cm').getByText('Cancel').click(); await p.waitForTimeout(300)
  const order = () => p.locator('.ap-board [data-p="0"]').evaluateAll(l => l.map(e => [e.dataset.k, e.offsetTop * 1000 + e.offsetLeft]).sort((a, b) => a[1] - b[1]).map(x => x[0]))
  const was = await order(), lo = await p.locator('[data-k=messages]').boundingBox(); await settle(st.x + 20, st.y + 20, 600); for (let k = 1; k <= 12; k++) { await touch('touchMove', st.x + 20 + (lo.x - st.x) * k / 12, st.y + 20 + (k % 2)); await p.waitForTimeout(30) } for (let k = 0; k < 12; k++) { await touch('touchMove', lo.x + 20 + (k % 2), st.y + 22); await p.waitForTimeout(50) }
  ok('a held icon comes up with the thumb', await p.locator('.ap-ghost').count() === 1); await shot('7-drag'); await touch('touchEnd'); await p.waitForTimeout(700)
  const now = await order(); ok('and is put down where it was taken', now.indexOf('stock') !== was.indexOf('stock') && now.length === was.length, now.slice(2, 7).join()); ok('nothing is left floating', await p.locator('.ap-ghost,[data-lifted]').count() === 0)
  await p.getByRole('button', { name: 'Undo' }).click(); await p.waitForTimeout(500); ok('undo puts it back', (await order()).join() === was.join()); await p.getByRole('button', { name: 'Done', exact: true }).click()
  const control = async f => { await drag(w - 40, 20, w - 40, h * .7); await f(); await p.keyboard.press('Escape'); await p.waitForTimeout(800) }
  await control(async () => { ok('down from the top right is the control panel', await isOpen('control')); await shot('8-control'); await p.locator('.ap-looks button', { hasText: 'Tiles' }).click() })
  ok('tiles do not run off the side', await p.locator('.ap-tiles [data-k]').evaluateAll((l, w) => l.length > 10 && l.every(e => { const r = e.getBoundingClientRect(); return r.left >= 0 && r.right <= w }), w)); await drag(w / 2, h * .6, w / 2, h * .25); ok('tiles scroll', await top('.ap-tiles') > 50); await shot('8-tiles')
  await control(() => p.locator('.ap-looks button', { hasText: 'List' }).click()); await shot('8-list'); await drag(w / 2, h * .6, w / 2, h * .3); ok('the list scrolls', await top('.ap-list') > 50); await p.locator('.ap-list').evaluate(e => e.scrollTo(0, 0))
  const row = await p.locator('.ap-lr').first().boundingBox(); await drag(70, row.y + 30, w - 60, row.y + 30); ok('pushing a name to the right shows what it can do', await p.locator('.ap-cm').isVisible()); await p.keyboard.press('Escape'); await p.waitForTimeout(300)
  const az = await p.locator('.ap-az i').evaluateAll(l => l.map(e => { const r = e.getBoundingClientRect(); return [e.textContent, r.top + r.height / 2] })), S = az.find(x => x[0] === 'S'); await drag(w - 12, az[0][1], w - 12, S[1]); ok('the letter under the thumb is the letter shown', (await p.locator('.ap-letter').textContent()) === 'S'); await shot('8-letters')
  await control(() => p.locator('.ap-seg button', { hasText: 'Dark' }).click()); ok('dark can be chosen', await p.locator('.ap').evaluate(e => getComputedStyle(e).getPropertyValue('--wi').trim()) === '#f6f3ff'); await control(async () => { await p.locator('.ap-seg button', { hasText: 'Auto' }).click(); await p.locator('.ap-looks button', { hasText: 'Grid' }).click() })
  for (const [n, k] of [['Green', 'aqua'], ['Canopy', 'canopy'], ['Lilac', 'pearl']]) { await control(() => p.locator('.ap-wears button', { hasText: n }).click()); const over = await p.locator('.ap-board').evaluate(e => { const r = [...e.querySelectorAll('[data-p="0"]')].map(x => [x.dataset.k, x.getBoundingClientRect()]), b = e.getBoundingClientRect().bottom; return r.flatMap(([a, x], i) => [...(x.bottom > b + 1 ? [a + ' cut'] : []), ...r.slice(i + 1).filter(([, y]) => Math.min(x.right, y.right) - Math.max(x.left, y.left) > 2 && Math.min(x.bottom, y.bottom) - Math.max(x.top, y.top) > 8).map(([c]) => a + ' over ' + c)]) }); ok(n + ' is worn, and nothing on it overlaps', await p.locator(`.ap[data-design=${k}]`).count() === 1 && !over.length, over.slice(0, 4).join()); await shot('c-' + k) }
  if (w === 390) {
    // open apps: live windows. Out of the icon, home and back without asking the server, across to the last one, and all of them at once
    const win = path => p.locator(`.ap-win[data-app="${path}"]`), mode = m => p.locator(`.ap[data-apps=${m}]`).waitFor().then(() => p.waitForTimeout(700)), up = path => p.locator(`.ap-win[data-app="${path}"][data-up]`).waitFor()
    await p.waitForTimeout(4000); await p.locator('[data-k=stock] button').tap(); await up('/dashboard/inventory'); await p.waitForTimeout(2500); await shot('9-app')
    const inside = p.frameLocator('.ap-win[data-app="/dashboard/inventory"] iframe'); ok('an app opens out of its icon', await win('/dashboard/inventory').evaluate(e => { const r = e.getBoundingClientRect(); return r.left === 0 && Math.round(r.width) === innerWidth }) && await inside.locator('h1').first().isVisible())
    await win('/dashboard/inventory').locator('iframe').evaluate(f => { f.contentWindow.__same = 1 })
    await drag(w / 2, h - 12, w / 2, h * .45, 6); await mode('home'); ok('thrown up, it goes home', await p.locator('.ap-home').evaluate(e => getComputedStyle(e).visibility === 'visible' && Number(getComputedStyle(e).opacity) > .98)); await shot('9-home')
    await p.locator('[data-k=stock] button').tap(); await p.waitForTimeout(700); ok('opened again, it is the same page, left as it was', await win('/dashboard/inventory').locator('iframe').evaluate(f => f.contentWindow.__same === 1)); await p.locator('.ap-win[data-on] .ap-bar').tap(); await mode('home'); ok('a tap on the bar goes home too', true)
    await p.locator('[data-k=today] button').tap(); await up('/owner/sip-test'); await p.waitForTimeout(2500); ok('no phone inside the phone', await p.frameLocator('.ap-win[data-app="/owner/sip-test"] iframe').locator('.ap-bar,.ap').count() === 0)
    await drag(w * .75, h - 12, w * .2, h - 12, 8); await p.waitForTimeout(900); ok('slid left, the bar goes to the last app', await win('/dashboard/inventory').evaluate(e => Math.round(e.getBoundingClientRect().left) === 0 && e.hasAttribute('data-on')))
    ok('a page behind stands still', await win('/owner/sip-test').locator('iframe').evaluate(f => new Promise(r => { let n = 0; const t = () => { n++; f.contentWindow.requestAnimationFrame(t) }; f.contentWindow.requestAnimationFrame(t); setTimeout(() => r(n === 0), 400) })))
    await touch('touchStart', w / 2, h - 12); for (let k = 1; k <= 14; k++) { await touch('touchMove', w / 2, h - 12 - k * 24); await p.waitForTimeout(14) } await p.waitForTimeout(400); await touch('touchMove', w / 2, h - 12 - 14 * 24 - 1); await touch('touchEnd'); await mode('deck'); ok('held half way, it shows every open app', await p.locator('.ap-win[data-app][data-on]').count() === 2); await shot('9-open-apps')
    await drag(w / 2, h * .5, w / 2, h * .08, 8); ok('pushed up, one closes', await p.locator('.ap-win[data-app]').count() === 1); await p.touchscreen.tap(w / 2, h * .4); await mode('app'); ok('a card opens where it was left', await p.locator('.ap-win[data-on]').count() === 1)
    await p.evaluate(() => window.ariaBack()); await mode('home'); ok('back leaves the app', true); await p.locator('[data-k=stock] button').tap(); await mode('app'); await p.goBack(); await mode('home'); ok('and so does the browser’s own back', /phone$/.test(p.url()))
    await p.reload(); await p.waitForTimeout(5000); ok('a saved home screen comes back whole', await p.locator('.ap-board [data-k]').count() > 15)
  }
  if (w === 390) for (const [name, url, sel] of [['aria', '/owner/sip-test/aria', null], ['stock', '/dashboard/inventory', 'main#main-content'], ['today', '/owner/sip-test', null]]) {
    await go(p, BASE + url); await p.locator('.ap-bar').waitFor(); await p.waitForTimeout(6000); await p.getByText('Dismiss for today').click({ timeout: 1500 }).catch(() => {}); await p.waitForTimeout(500); await shot('a-' + name)
    const get = () => p.evaluate(q => { const e = q && document.querySelector(q); return [e ? e.scrollTop : 0, window.scrollY, e ? e.scrollHeight - e.clientHeight : 0, document.documentElement.scrollHeight - innerHeight] }, sel), was = await get(); await drag(120, h * .7, 120, h * .2); const now = await get(); ok(name + ' page scrolls', now[0] > was[0] || now[1] > was[1] || (was[2] < 2 && was[3] < 2), JSON.stringify([was, now])); for (let k = 0; k < 15; k++) await drag(120, h * .7, 120, h * .1, 5); await shot('b-' + name + '-end')
    await p.locator('.ap-bar').click(); await p.waitForURL(/phone/); ok(name + ' strip goes back to the phone', true)
  }
  ok('no page errors', !errs.length, errs.slice(0, 3).join(' | ')); await c.close()
}
await b.close(); console.log(bad ? bad + ' failed' : 'the phone works under a thumb'); process.exit(bad ? 1 : 0)
