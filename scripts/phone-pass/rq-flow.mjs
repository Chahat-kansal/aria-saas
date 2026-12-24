// M23 REACT-QUERY — count what a screen asks the server for, and press the real buttons the founder complained about, at 384px.
//   node scripts/phone-pass/rq-flow.mjs --part count|flows --out <dir> [--base …] [--fake …]   (scripts/phone-pass/start.sh must be running)
// Start the app with RQ_NO_STRICT=1 for `count`: the dev server otherwise mounts everything twice, which production never does.
import { mkdirSync, writeFileSync } from 'node:fs'
import chromiumPack from '@sparticuz/chromium'
import { chromium } from 'playwright-core'
const opt = (k, d) => { const i = process.argv.indexOf('--' + k); return i < 0 ? d : process.argv[i + 1] }
const part = opt('part', 'count'), out = opt('out', '/tmp/rq-flow'), BASE = opt('base', 'http://127.0.0.1:3199'), FAKE = opt('fake', 'http://127.0.0.1:54399'), settle = Number(opt('settle', '12000'))
mkdirSync(out, { recursive: true })
await fetch(FAKE + '/__reset', { method: 'POST', body: '{}' })
const s = await (await fetch(FAKE + '/__session')).json()
const b = await chromium.launch({ executablePath: await chromiumPack.executablePath(), args: chromiumPack.args.filter(a => !/disable-web-security|single-process|no-zygote/.test(a)), headless: true })
const c = await b.newContext({ viewport: { width: 384, height: 832 }, hasTouch: true, isMobile: true, timezoneId: 'Australia/Melbourne', locale: 'en-AU', reducedMotion: 'reduce', serviceWorkers: 'block', bypassCSP: true })
await c.addCookies([{ name: 'sb-127-auth-token', value: 'base64-' + Buffer.from(JSON.stringify(s)).toString('base64url'), url: BASE }])
await c.route('**/*', r => (/^(data|blob):/.test(r.request().url()) || r.request().url().startsWith(BASE) || r.request().url().startsWith(FAKE) ? r.continue() : r.abort()))
const p = await c.newPage(); p.setDefaultTimeout(60000)
await p.addLocatorHandler(p.getByRole('button', { name: 'Dismiss for today' }), async x => { await x.click() })
let asked = []
p.on('request', r => { const u = r.url(); if (u.startsWith(BASE + '/api/')) asked.push(r.method() + ' ' + u.slice(BASE.length) + (/daily-briefing/.test(u) ? ' ' + r.postData() : '')); else if (u.startsWith(FAKE)) asked.push(r.method() + ' db:' + u.slice(FAKE.length).split('?')[0]) })
const quiet = async () => { for (let i = 0; !asked.length && i < 180; i++) await p.waitForTimeout(1000); let n = -1; while (n !== asked.length) { n = asked.length; await p.waitForTimeout(settle) } }
// The dev server is restarted by start.sh when it runs out of memory: wait for it instead of giving up.
const go = async path => { for (let i = 0; ; i++) { try { return await p.goto(BASE + path, { waitUntil: 'domcontentloaded', timeout: 240000 }) } catch (e) { if (i > 5) throw e; await new Promise(r => setTimeout(r, 6000)) } } }

if (part === 'count') {
  const report = {}
  const tally = (name, list) => {
    const by = {}; for (const a of list) { const k = a.replace(/(from|to|date|since)=[^&]*/g, '$1=…'); by[k] = (by[k] ?? 0) + 1 }
    report[name] = { total: list.length, api: list.filter(a => !/ db:/.test(a)).length, repeated: Object.values(by).reduce((n, v) => n + v - 1, 0), by }
    console.log(name, '| total', list.length, 'api', report[name].api, 'repeated', report[name].repeated)
    for (const [k, v] of Object.entries(by).sort((x, y) => y[1] - x[1])) console.log('  ', v, k)
  }
  const push = async path => { await p.waitForFunction(() => window.next?.router, null, { timeout: 180000, polling: 500 }); await p.evaluate(x => window.next.router.push(x), path) }
  const visit = async route => { for (let i = 0; i < 3; i++) { asked = []; await go(route); await quiet(); if (asked.length) return } }   // a restart of the dev server mid-load draws nothing
  for (const route of opt('routes', '/dashboard').split(',')) {
    await visit(route); await visit('/dashboard/settings/sharing')   // compiles every route it needs, so the counted visits are not cold ones
    await p.evaluate(() => { localStorage.clear(); sessionStorage.clear() })
    await visit(route); tally(route + ' first opening of the day', asked)
    await visit(route); tally(route + ' opened again', asked)
    await p.screenshot({ path: `${out}/count${route.replace(/\W+/g, '_')}.png`, fullPage: false })
    asked = []; await push('/dashboard/settings/sharing'); await quiet()
    asked = []; await push(route); await quiet(); tally(route + ' come back to, from another screen', asked)
  }
  writeFileSync(out + '/count.json', JSON.stringify(report, null, 2))
}

if (part === 'flows') {
  let n = 0, bad = 0
  const step = async (name, f) => { try { await f(); console.log('ok  ', name) } catch (e) { bad++; console.log('FAIL', name, '::', String(e.message).split('\n')[0], '|| on the page:', await p.evaluate(() => document.body.innerText.replace(/\s+/g, ' ').slice(0, 300)).catch(() => '')) } await p.screenshot({ path: `${out}/flow-${String(++n).padStart(2, '0')}.png` }).catch(() => {}) }
  const fits = async () => { const w = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth); if (w > 1) throw new Error(`page is ${w}px wider than the screen`) }
  const push = async path => { await p.waitForFunction(() => window.next?.router, null, { timeout: 180000, polling: 500 }); await p.evaluate(x => window.next.router.push(x), path) }
  const DRAFT = /Draft with Aria|AI Draft|Aria draft/i, week = new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10)   // next week, so no day is already over
  const H = { apikey: 'stub', authorization: 'Bearer stub' }, rows = async t => (await fetch(`${FAKE}/rest/v1/${t}?select=*`, { headers: H })).json()
  // TEAM-4 moved this from the Staff page to the roster page, behind its draft button.
  const openPanel = async () => { await p.getByText('What Aria will use for this week').or(p.getByRole('button', { name: DRAFT })).first().waitFor({ timeout: 240000 }); if (!await p.getByText('What Aria will use for this week').count()) await p.getByRole('button', { name: DRAFT }).first().click() }
  await go('/dashboard/staff/roster?week=' + week); await openPanel(); await quiet()   // the first visit only builds the routes: that can take longer than a read is given (30 s)
  await go('/dashboard/staff/roster?week=' + week)
  await step('roster page: what Aria will use, from the saved hours', async () => { await openPanel(); await p.getByText('What Aria will use for this week').waitFor({ timeout: 240000 }); await fits() })
  const open = () => p.locator('p', { hasText: /^Open:/ }).first().innerText()
  const before = await open().catch(() => '')
  await push('/dashboard/settings')
  const sel = p.getByLabel('Monday opening time'), days = ['Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
  await step('settings: every day opens at 10:15, saved', async () => {
    await p.getByRole('button', { name: 'Save trading hours' }).waitFor({ timeout: 240000 })
    for (const d of ['Monday', ...days]) { const box = p.locator('[data-hours-row]', { hasText: d }).locator('input[type=checkbox]'); if (await box.isChecked()) await box.uncheck(); await p.getByLabel(`${d} opening time`).selectOption('10:15'); await p.getByLabel(`${d} closing time`).selectOption('16:45') }
    await p.getByRole('button', { name: 'Save trading hours' }).click(); await p.getByText('Trading hours saved').waitFor(); await fits()
  })
  await push('/dashboard/staff/roster?week=' + week)
  await step('back on the roster page, no reload: the new hours', async () => { await openPanel(); await p.getByText(/10:15.16:45/).first().waitFor({ timeout: 60000 }); const now = await open(); if (now === before) throw new Error('unchanged: ' + now); console.log('     was:', before, '\n     now:', now) })
  await push('/dashboard/approvals')
  await step('approvals: approve one, the list and the database agree', async () => {
    await p.getByText(/\d+ waiting/).waitFor({ timeout: 240000 }); await fits()
    const decided = async () => [...await rows('aria_autopilot_actions'), ...await rows('aria_actions')].filter(r => r.status === 'approved').length, had = await decided()
    asked = []; await p.locator('main li').filter({ hasNotText: 'confirm it’s you' }).filter({ hasText: 'Raised' }).first().getByRole('button', { name: 'Approve', exact: true }).click()   // one with no password step, raised more than once
    await p.waitForFunction(() => !/Saving/.test(document.querySelector('main').innerText), null, { timeout: 60000 }); await p.waitForTimeout(1500)
    const now = await decided(); if (now <= had) throw new Error('nothing was approved in the database: ' + had + ' then ' + now + ' | ' + (await p.innerText('main')).slice(0, 500))
    console.log('     approved in the database:', had, 'then', now, '| the page:', (/\d+ waiting/.exec(await p.innerText('main')) ?? [''])[0], '| asked:', asked.join(' ; '), '| said:', (await p.locator('main [role=status]').allInnerTexts()).join(' / '))
  })
  for (const r of ['/dashboard', '/dashboard/staff', '/dashboard/staff/people', '/dashboard/staff/performance', '/dashboard/staff/timesheets', '/dashboard/orders', '/dashboard/inventory', '/dashboard/staff/roster', '/dashboard/autopilot']) await step('fits 384px and shows no error: ' + r, async () => { asked = []; await push(r); await quiet(); await fits(); if (await p.getByText(/Application error|Something went wrong/).count()) throw new Error('error on the page') })
  console.log(bad ? `${bad} FAILED` : 'all steps passed')
}
await b.close()
