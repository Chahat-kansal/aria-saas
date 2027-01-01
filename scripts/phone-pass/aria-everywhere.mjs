// ARIA-LIVE-1 — is Aria really on every screen? Opens each place at phone and computer size and looks for her, drawn and on the screen.
//   CHROME=<chrome> node scripts/phone-pass/aria-everywhere.mjs --out <dir>   (the app on 3199 and the pretend database must be running)
import { mkdirSync } from 'node:fs'
import chromiumPack from '@sparticuz/chromium'
import { chromium } from 'playwright-core'
const i = process.argv.indexOf('--out'), out = i < 0 ? '/tmp/aria-everywhere' : process.argv[i + 1], BASE = 'http://127.0.0.1:3199', FAKE = 'http://127.0.0.1:54399'
mkdirSync(out, { recursive: true }); await fetch(FAKE + '/__reset', { method: 'POST', body: '{}' })
const s = await (await fetch(FAKE + '/__session')).json(), day = new Date().toLocaleDateString('en-CA', { timeZone: 'Australia/Melbourne' })
const b = await chromium.launch({ executablePath: process.env.CHROME || await chromiumPack.executablePath(), args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'], headless: true })
let bad = 0
for (const [w, h] of [[390, 800], [1440, 900]]) for (const who of ['wizard', 'puppy']) {
  const c = await b.newContext({ viewport: { width: w, height: h }, hasTouch: w < 600, isMobile: w < 600, timezoneId: 'Australia/Melbourne', locale: 'en-AU', bypassCSP: true, serviceWorkers: 'block' })
  await c.addCookies([{ name: 'sb-127-auth-token', value: 'base64-' + Buffer.from(JSON.stringify(s)).toString('base64url'), url: BASE }])
  await c.addInitScript(([who, day]) => { try { localStorage.setItem('aria_dress', JSON.stringify({ who })); for (const k of ['aria_tour_done', 'aria_tour_completed', 'aria-tour-seen', 'pwa-install-dismissed', 'aria_install_dismissed']) localStorage.setItem(k, '1'); localStorage.setItem('aria_briefing_dismissed_' + day, '1') } catch { /* no storage */ } }, [who, day])
  const p = await c.newPage(); p.setDefaultTimeout(90000)
  const seen = async (name, root) => {
    try { await p.locator(`${root}[data-drawn]`).first().waitFor({ state: 'attached' }); await p.waitForTimeout(4500); const r = await p.locator(`${root} .al-hit`).first().evaluate(e => { const q = e.getBoundingClientRect(); return [q.left + q.width / 2, q.top + q.height / 2] }); if (r[0] < 0 || r[0] > w || r[1] < 0 || r[1] > h) throw new Error('off the screen at ' + r.map(Math.round)); console.log('ok  ', w, who, name) } catch (e) { bad++; console.log('FAIL', w, who, name, '::', String(e.message ?? e).slice(0, 160)) }
    await p.screenshot({ path: `${out}/${w}-${who}-${name}.png` })
  }
  if (who === 'wizard') { await p.goto(BASE + '/dashboard'); await seen('dashboard', '.al-dashboard'); await p.goto(BASE + '/dashboard/inventory'); await seen('stock', '.al-dashboard'); if (w < 600) { await p.goto(BASE + '/owner/sip-test'); await seen('phone-app', '.al-stand') } }
  await p.goto(BASE + '/canopy'); await seen('canopy', '.al-canopy')
  if (!(await p.locator('.os-orb-btn .os-face').isVisible())) { bad++; console.log('FAIL', w, who, 'not on her button') }
  await p.getByRole('button', { name: /^Lock/ }).first().click(); await seen('canopy-locked', '.al-stand')
  await c.close()
}
await b.close(); console.log(bad ? bad + ' failed' : 'she is everywhere'); process.exit(bad ? 1 : 0)
