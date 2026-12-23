// POS-2 — the settings page asked twice (React does that in development); the second answer came after the owner's tap. Usage: like till-flow.mjs; --runs N repeats "turn on, save, choices on the till".
import { p, c, BASE, FAKE, step, tap, see, is, add, finish } from './till-browser.mjs'
const runs = Number(process.argv[process.argv.indexOf('--runs') + 1]) || 1
let n = 0
await c.route('**/api/pos/till-options', async r => { if (r.request().method() === 'GET' && ++n % 2 === 0) await new Promise(x => setTimeout(x, 1500)); await r.continue() })
for (let i = 1; i <= runs; i++) await step('run ' + i, async () => {
  await fetch(FAKE + '/rest/v1/businesses?id=not.is.null', { method: 'PATCH', headers: { apikey: 'stub', 'content-type': 'application/json' }, body: JSON.stringify({ enterprise_policies: null }) })
  await p.goto(BASE + '/pos/settings/tips', { waitUntil: 'domcontentloaded', timeout: 240000 }); const sw = p.getByRole('switch'); await sw.waitFor({ timeout: 60000 }); await sw.click(); await p.waitForTimeout(2200)
  is('still on', await sw.getAttribute('aria-checked'), 'true'); await tap(/^Save$/); await see('Saved.')
  await p.goto(BASE + '/pos/terminal', { waitUntil: 'domcontentloaded', timeout: 240000 }); await p.getByRole('button', { name: /Tables and tabs/ }).waitFor({ timeout: 90000 }); await p.waitForTimeout(2500)
  await add(2); await tap(/^Charge A\$/); await see('Tip (optional)'); await tap('Back'); await p.evaluate(() => sessionStorage.clear())
})
await finish()
