// ARIA-PHONE-1 — the phone's home screen with a real thumb: touches are sent to the browser as touches, so what scrolls here scrolls on a phone.
//   CHROME=<chrome> node scripts/phone-pass/aria-phone-flow.mjs --out <dir>   (start.sh must be running)
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright-core'
const i = process.argv.indexOf('--out'), out = i < 0 ? '/tmp/aria-phone' : process.argv[i + 1], BASE = 'http://127.0.0.1:3199', FAKE = 'http://127.0.0.1:54399'
mkdirSync(out, { recursive: true }); await fetch(FAKE + '/__reset', { method: 'POST', body: '{}' })
const s = await (await fetch(FAKE + '/__session')).json()
const b = await chromium.launch({ executablePath: process.env.CHROME, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'], headless: true })
let bad = 0; const ok = (name, yes, more = '') => { if (!yes) bad++; console.log(yes ? 'ok  ' : 'FAIL', name, more) }
for (const [w, h] of [[390, 800], [360, 640]]) {
  const c = await b.newContext({ viewport: { width: w, height: h }, hasTouch: true, isMobile: true, timezoneId: 'Australia/Melbourne', locale: 'en-AU', bypassCSP: true, serviceWorkers: 'block' })
  await c.addCookies([{ name: 'sb-127-auth-token', value: 'base64-' + Buffer.from(JSON.stringify(s)).toString('base64url'), url: BASE }])
  await c.addInitScript(() => { try { for (const k of ['aria_tour_done', 'aria_tour_completed', 'aria-tour-seen', 'pwa-install-dismissed', 'aria_install_dismissed']) localStorage.setItem(k, '1') } catch { /* no storage */ } })
  const p = await c.newPage(); p.setDefaultTimeout(180000); const errs = []; p.on('pageerror', e => errs.push(String(e).slice(0, 200)))
  const cdp = await c.newCDPSession(p), shot = n => p.screenshot({ path: `${out}/${w}x${h}-${n}.png` })
  const drag = async (x, y, X, Y, n = 12) => { await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] }); for (let k = 1; k <= n; k++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + (X - x) * k / n, y: y + (Y - y) * k / n }] }); await p.waitForTimeout(12) } await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await p.waitForTimeout(900) }
  const top = sel => p.locator(sel).evaluate(e => e.scrollTop), left = sel => p.locator(sel).evaluate(e => e.scrollLeft)
  await p.goto(BASE + '/owner/sip-test/phone', { timeout: 400000 }); await p.locator('.ap-glance').waitFor()
  await p.locator('.ap-glance .al-stand[data-drawn]').waitFor({ state: 'attached' }).catch(() => {}); ok('Aria is on the lock screen', await p.locator('.ap-glance .al-stand').isVisible()); await p.waitForTimeout(2500); await shot('1-lock')
  await drag(w / 2, h * .6, w / 2, h * .25); await p.locator('.ap-glance').waitFor({ state: 'detached', timeout: 8000 }).catch(() => {}); ok('swipe up opens', await p.locator('.ap-glance').count() === 0)
  await p.locator('.al-phone[data-drawn]').waitFor({ state: 'attached', timeout: 60000 }).catch(() => {}); await p.waitForFunction(() => { const a = document.querySelector('.al-phone .al-hit'), d = document.querySelector('.ap-dock'); return a && Math.abs(a.getBoundingClientRect().bottom - d.getBoundingClientRect().top) < 16 }, null, { timeout: 40000 }).catch(() => {}); await p.waitForTimeout(6000)
  const at = await p.locator('.al-phone .al-hit').first().evaluate(e => { const q = e.getBoundingClientRect(); return [q.left + q.width / 2, q.bottom] }).catch(() => null), dock = await p.locator('.ap-dock').evaluate(e => e.getBoundingClientRect().top)
  ok('Aria stands on the dock', !!at && at[0] > 0 && at[0] < w && Math.abs(at[1] - dock) < 16, JSON.stringify(at) + ' dock ' + Math.round(dock)); ok('her face is on her icon', await p.locator('.ap-dock .ap-face').isVisible()); await shot('2-home')
  const icon = await p.locator('.ap-page .ap-app').nth(5).boundingBox()
  await drag(w - 40, icon.y + 20, 30, icon.y + 20); ok('sideways from an icon turns the page', await left('.ap-pages') > w * .8, String(await left('.ap-pages'))); await shot('3-page2')
  const cut = await p.locator('.ap-page').evaluateAll(l => l.map(e => e.scrollHeight - e.clientHeight)); ok('no icon row is cut off', cut.every(x => x <= 1), cut.join())
  await drag(30, h * .4, w - 30, h * .4)
  await drag(w / 2, icon.y + 30, w / 2, icon.y - 190); ok('up from an icon opens all apps', await p.locator('[aria-label="All apps"][role=dialog]').isVisible())
  const t = await p.locator('.ap-layer .ap-app').nth(9).boundingBox(); await drag(t.x + 30, Math.min(t.y + 20, h - 60), t.x + 30, 90); const s1 = await top('.ap-layer'); ok('a thumb ON an icon scrolls all apps', s1 > 60, String(s1)); await shot('4-all-apps')
  for (let k = 0; k < 30; k++) await drag(w / 2, h * .9, w / 2, 40, 5).catch(() => {}); ok('the last app can be reached', await p.locator('.ap-layer').evaluate(e => e.scrollHeight - e.clientHeight - e.scrollTop < 3)); await shot('5-all-apps-end')
  await p.getByRole('button', { name: 'Close' }).click(); await p.waitForTimeout(400)
  await drag(w / 2, 20, w / 2, h * .5); ok('down from the top shows what is waiting', await p.locator('[aria-label="What needs you"][role=dialog]').isVisible()); await shot('6-shade'); await drag(w / 2, h * .8, w / 2, h * .2); ok('that list scrolls or fits', await p.locator('.ap-layer').evaluate(e => e.scrollTop > 0 || e.scrollHeight <= e.clientHeight + 1)); await p.keyboard.press('Escape'); await p.waitForTimeout(500)
  const hit = p.locator('.al-phone .al-hit').first(); if (await hit.count()) { const q = await hit.boundingBox(); await p.touchscreen.tap(q.x + q.width / 2, q.y + q.height / 2) } else await p.locator('.al-phone .al-still').click()
  await p.locator('.al-phone .al-daybox').waitFor().catch(() => {}); ok('tapping her opens her day', await p.locator('.al-daybox').isVisible()); await p.waitForTimeout(3500); await shot('7-day')
  if (w === 390) for (const [name, url, sel] of [['stock', '/dashboard/inventory', 'main#main-content'], ['today', '/owner/sip-test', null]]) {
    await p.goto(BASE + url, { timeout: 400000 }); await p.locator('.ap-bar').waitFor(); await p.waitForTimeout(6000); await shot('8-' + name)
    const get = () => p.evaluate(q => { const e = q && document.querySelector(q); return [e ? e.scrollTop : 0, window.scrollY, e ? e.scrollHeight - e.clientHeight : 0, document.documentElement.scrollHeight - innerHeight] }, sel), was = await get(); await drag(120, h * .7, 120, h * .2); const now = await get(); ok(name + ' page scrolls', now[0] > was[0] || now[1] > was[1] || (was[2] < 2 && was[3] < 2), JSON.stringify([was, now])); for (let k = 0; k < 15; k++) await drag(120, h * .7, 120, h * .1, 5); await shot('9-' + name + '-end')
    await p.locator('.ap-bar').click(); await p.waitForURL(/phone/); ok(name + ' strip goes back to the phone', true)
  }
  ok('no page errors', !errs.length, errs.slice(0, 3).join(' | ')); await c.close()
}
await b.close(); console.log(bad ? bad + ' failed' : 'the phone works under a thumb'); process.exit(bad ? 1 : 0)
