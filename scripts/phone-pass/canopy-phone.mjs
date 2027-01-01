// Canopy at phone size with the Till's offline helper (service worker) ON, as on a real device: every other Canopy test blocks it.
import { mkdirSync } from 'node:fs'
import { p as q, b, BASE, FAKE } from './till-browser.mjs'
const out = process.argv[process.argv.indexOf('--out') + 1]; mkdirSync(out, { recursive: true })
const c = await b.newContext({ viewport: { width: 393, height: 768 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, timezoneId: 'Australia/Melbourne', serviceWorkers: 'allow', bypassCSP: true }); await c.addCookies(await q.context().cookies())
await c.addInitScript(() => { localStorage.setItem('aria_pos_user', JSON.stringify({ id: 'owner', name: 'Owner', role: 'owner', loginAt: Date.now() })); localStorage.setItem('aria_tour_done', '1') })
const p = await c.newPage(), W = ms => p.waitForTimeout(ms); let bad = 0, n = 0
const shot = async k => p.screenshot({ path: `${out}/${String(++n).padStart(2, '0')}-${k}.png` }), ok = (k, v) => { console.log(v ? 'ok  ' : 'FAIL', k); if (!v) bad++ }
const inner = t => p.evaluate(t => { try { return document.querySelector(`iframe[title="${t}"]`)?.contentDocument?.body?.innerText ?? 'REFUSED' } catch { return 'REFUSED' } }, t)
await p.goto(BASE + '/canopy'); await W(6000); await shot('home'); const x = p.getByText('Just look around'); if (await x.count()) { await x.click(); await W(1500) } await shot('desk')
const open = async k => { await p.locator('.os-dock').getByRole('button', { name: k, exact: true }).click(); await W(8000) }
await open('Till'); await shot('till'); ok('the Till opens', /Almond Croissant/.test(await inner('Till')))
for (let i = 0; i < 3; i++) { await p.reload(); await W(9000) } await shot('till-again'); ok('the Till opens again with the offline helper in charge', /Almond Croissant/.test(await inner('Till'))); console.log('     helper in charge:', await p.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).map(r => r.scope + ' ' + !!r.active)))
await c.setOffline(true); await p.evaluate(() => { const f = document.querySelector('iframe[title="Till"]'); f.contentWindow?.location.reload() }).catch(() => {}); await W(9000); ok('and with no internet, from the saved copy', !/REFUSED/.test(await inner('Till'))); await c.setOffline(false); await W(1500)
for (const k of ['Today', 'Orders', 'Stock', 'Team', 'Money']) { await open(k); await shot(k) }
await p.locator('.os-dock button').last().click(); await W(1200); await shot('all-apps')
// nothing on the home screen may lie on anything else
await p.reload(); await W(5000); for (let i = 0; i < 9 && await p.locator('.os-win:not(.away)').count(); i++) { await p.locator('.os-win.front button[aria-label^="Close "], .os-win:not(.away) button[aria-label^="Close "]').last().click(); await W(500) } await W(1500); await shot('home-again')
const laps = await p.evaluate(() => { const l = [...document.querySelectorAll('.air-home :is(.os-card,.os-needs,.air-ask,.air-chips,header)')].filter(e => e.offsetWidth).map(e => [e.className || e.tagName, e.getBoundingClientRect()]), out = []; l.forEach(([a, x], i) => l.slice(i + 1).forEach(([b, y]) => { if (x.left < y.right - 2 && y.left < x.right - 2 && x.top < y.bottom - 2 && y.top < x.bottom - 2) out.push(a + ' / ' + b) })); return [l.length, out] }); ok('home: nothing overlaps ' + JSON.stringify(laps), laps[0] > 4 && !laps[1].length)
const bars = await p.evaluate(() => [...document.querySelectorAll('.os *')].filter(e => { const s = getComputedStyle(e); return e.offsetWidth && s.scrollbarWidth !== 'none' && ((e.scrollWidth > e.clientWidth + 1 && /auto|scroll/.test(s.overflowX) && e.offsetHeight - e.clientHeight > 4) || (e.scrollHeight > e.clientHeight + 1 && /auto|scroll/.test(s.overflowY) && e.offsetWidth - e.clientWidth > 4)) }).map(e => e.className)); ok('no thick scroll bars ' + bars, bars.length === 0)
console.log(bad ? bad + ' failed' : 'all steps passed'); process.exit(bad ? 1 : 0)
