// FEAT-186 — press the real buttons at 384px against the pretend database: tool permissions, the owner's daily AI limit, memory off
// and tags on a chat, and "you and shops like yours".
//   node scripts/phone-pass/feat186-flow.mjs --out <dir> [--only tools,limit,compare,chat,jobs,customer] [--base …] [--fake …]   (start.sh must be running)
import { mkdirSync } from 'node:fs'
import chromiumPack from '@sparticuz/chromium'
import { chromium } from 'playwright-core'
const opt = (k, d) => { const i = process.argv.indexOf('--' + k); return i < 0 ? d : process.argv[i + 1] }
const out = opt('out', '/tmp/feat186-flow'), BASE = opt('base', 'http://127.0.0.1:3199'), FAKE = opt('fake', 'http://127.0.0.1:54399'), only = opt('only', '').split(',').filter(Boolean), width = Number(opt('width', '384'))
mkdirSync(out, { recursive: true })
await fetch(FAKE + '/__reset', { method: 'POST', body: '{}' })
const s = await (await fetch(FAKE + '/__session')).json()
let b, p
const api = []
async function go(path) {
  await b?.close().catch(() => {})
  b = await chromium.launch({ executablePath: await chromiumPack.executablePath(), args: chromiumPack.args.filter(a => !/disable-web-security|single-process|no-zygote/.test(a)), headless: true })
  const c = await b.newContext({ viewport: { width, height: 832 }, deviceScaleFactor: 1.5, hasTouch: true, isMobile: width < 500, timezoneId: 'Australia/Melbourne', locale: 'en-AU', reducedMotion: 'reduce', serviceWorkers: 'block', bypassCSP: true })
  await c.addInitScript(() => { try { localStorage.setItem('aria_pos_user', JSON.stringify({ id: 'owner', name: 'Owner', role: 'owner', loginAt: Date.now(), permissions: {} })); for (const k of ['aria_tour_done', 'aria_tour_completed', 'aria-tour-seen', 'pwa-install-dismissed', 'aria_install_dismissed']) localStorage.setItem(k, '1'); for (let d = -1; d < 2; d++) localStorage.setItem('aria_briefing_dismissed_' + new Date(Date.now() + d * 86400000).toLocaleDateString('en-CA', { timeZone: 'Australia/Melbourne' }), '1') } catch { /* no storage */ } })
  await c.addCookies([{ name: 'sb-127-auth-token', value: 'base64-' + Buffer.from(JSON.stringify(s)).toString('base64url'), url: BASE }])
  await c.route('**/*', r => (/^(data|blob):/.test(r.request().url()) || r.request().url().startsWith(BASE) || r.request().url().startsWith(FAKE) ? r.continue() : r.abort()))
  p = await c.newPage(); p.setDefaultTimeout(60000)
  p.on('response', x => { if (x.url().includes('/api/') && x.status() >= 400) api.push(x.status() + ' ' + x.request().method() + ' ' + x.url().replace(BASE, '').slice(0, 90)) })
  // The dev server is started again when it runs out of memory; wait for it.
  for (let i = 0; ; i++) try { await p.goto(BASE + path, { waitUntil: 'domcontentloaded', timeout: 240000 }); break } catch (e) { if (i > 20 || !/REFUSED|RESET|EMPTY|SOCKET|chrome-error/.test(e.message)) throw e; await new Promise(z => setTimeout(z, 4000)) }
}
const rest = (table, q, method, body) => fetch(`${FAKE}/rest/v1/${table}${q}`, { method, headers: { 'content-type': 'application/json', apikey: 'stub', authorization: 'Bearer stub', prefer: 'return=representation' }, body: body && JSON.stringify(body) }).then(r => r.json())
let n = 0, bad = 0
const step = async (name, f) => {
  try { await f(); const over = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); console.log(over > 2 ? 'WIDE' : 'ok  ', name); if (over > 2) bad++ } catch (e) { bad++; console.log('FAIL', name, '::', String(e.message).split('\n')[0]) }
  await p.waitForTimeout(500); await p.screenshot({ path: `${out}/${String(++n).padStart(2, '0')}-${name.replace(/\W+/g, '-').slice(0, 40)}.png` }).catch(() => {})
}
/** The Ask page is the heaviest to build: open it again until its box is there. */
async function ask() { for (let i = 0; i < 6; i++) { await go('/dashboard/ask-aria'); if (await p.locator('textarea').first().waitFor({ timeout: 45000 }).then(() => true, () => false)) { await p.getByText('Made for you', { exact: true }).first().click(); await p.getByText('Ask', { exact: true }).first().click(); await p.waitForTimeout(800); return } } throw new Error('Ask did not open') }
const run = k => !only.length || only.includes(k)
const small = () => p.evaluate(() => [...document.querySelectorAll('main button, main a, main input, main select, .ax-tools-sheet button, .ax-tagrow button')].filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.height < 40 }).map(e => (e.textContent || e.id).trim().slice(0, 30) + ' ' + Math.round(e.getBoundingClientRect().height)))

if (run('tools')) {
  await go('/dashboard/aria/toolkit')
  await step('toolkit: every switch can be used', async () => { await p.getByRole('radiogroup', { name: 'Search the web' }).waitFor(); if (await p.getByText(/isn.t switched on yet/).count()) throw new Error('still says it is not switched on') })
  await step('toolkit: never is saved', async () => { const g = p.getByRole('radiogroup', { name: 'Search the web' }); await g.scrollIntoViewIfNeeded(); await g.getByRole('radio', { name: 'Never' }).click(); await p.getByText('changed by you').waitFor() })
  await step('toolkit: still never after a reload', async () => { await p.reload({ waitUntil: 'domcontentloaded' }); const g = p.getByRole('radiogroup', { name: 'Search the web' }); await g.waitFor(); await g.scrollIntoViewIfNeeded(); if (await g.getByRole('radio', { name: 'Never' }).getAttribute('aria-checked') !== 'true') throw new Error('the choice was lost') })
}
if (run('limit')) {
  await go('/dashboard/settings/ai-usage')
  await step('limit: read with today beside it', async () => { const h = p.getByRole('heading', { name: 'Your daily limit' }); await h.scrollIntoViewIfNeeded(); await p.getByText(/Today so far/).waitFor(); await p.getByText('No limit set.').waitFor() })
  await step('limit: a wrong amount is refused in words', async () => { await p.locator('#daily-limit').fill('lots'); await p.getByRole('button', { name: 'Save limit' }).click(); await p.getByText(/Type an amount/).waitFor() })
  await step('limit: saved, and there after a reload', async () => { await p.locator('#daily-limit').fill('1.50'); await p.getByRole('button', { name: 'Save limit' }).click(); await p.getByText(/stops at US\$1\.50/).waitFor(); await p.reload({ waitUntil: 'domcontentloaded' }); const t = p.getByText(/Your limit: US\$1\.50/); await t.waitFor(); await t.scrollIntoViewIfNeeded() })
}
if (run('compare')) {
  // The made-up shop has traded 27 days: give it one sale from before that, and its rent.
  const [sale] = await rest('pos_sales', '?status=eq.completed&limit=1', 'GET')
  const { id: _id, sale_number: _n, ...rowOf } = sale
  console.log('     seeded', JSON.stringify(await rest('pos_sales', '', 'POST', { ...rowOf, total_amount: 60000, tax_amount: 5000, created_at: new Date(Date.now() - 120 * 86400000).toISOString() })).slice(0, 60), JSON.stringify(await rest('business_expenses', '', 'POST', { business_id: rowOf.business_id, label: 'Rent', amount: 2600, sort_order: 0 })).slice(0, 60))
  await go('/dashboard/compare')
  await step('compare: three shares on the published range', async () => { await p.getByRole('heading', { name: 'You and shops like yours' }).waitFor(); await p.getByRole('region', { name: 'Wages' }).waitFor() })
  await step('compare: the rest of the page', async () => { await p.getByText(/Australian Taxation Office/).scrollIntoViewIfNeeded() })
  await step('compare: another kind of shop', async () => { await p.getByLabel('Compare with').selectOption('liquor'); await p.getByText(/Usual: (63|69|74)%/).waitFor() })
}
if (run('chat')) {
  await ask()
  await step('chat: memory can be switched off before the first question', async () => { await p.locator('button.ax-tools-btn').click(); await p.getByRole('button', { name: /Memory on/ }).click(); await p.getByRole('button', { name: /Memory off in this chat/ }).waitFor(); console.log('     small targets:', (await small()).join(' | ') || 'none') })
  await ask()
  await step('chat: open an old one', async () => { await p.getByRole('button', { name: 'Your threads' }).first().click(); await p.locator('.ax-thread-open').first().click(); await p.locator('.ax-threads').waitFor({ state: 'detached' }) })
  await step('chat: add tags', async () => { await p.locator('button.ax-tools-btn').click(); await p.getByRole('button', { name: /Add tags/ }).click(); await p.getByLabel(/Tags, with commas/).fill('Catering, #Christmas'); await p.keyboard.press('Enter'); await p.getByRole('button', { name: /#catering #christmas/ }).waitFor() })
  await step('chat: the list shows and filters by tag', async () => { await p.locator('button.ax-tools-btn').click(); await p.getByRole('button', { name: 'Your threads' }).first().click(); await p.getByRole('button', { name: '#catering', exact: true }).click(); if (await p.locator('.ax-thread').count() !== 1) throw new Error('the filter shows ' + await p.locator('.ax-thread').count()) })
}
if (run('jobs')) {
  const [t] = await rest('aria_user_tasks', '?limit=1', 'GET').catch(() => [{}])
  const made = await rest('aria_user_tasks', '', 'POST', { business_id: t?.business_id, title: 'Compare my top 3 suppliers', task_prompt: 'Compare my top 3 suppliers on price', status: 'running', steps: [{ label: 'Read your suppliers', state: 'done' }, { label: 'Checking every figure', state: 'active' }], progress_step: 1, started_at: new Date().toISOString(), created_by: 'owner', enabled: true })
  console.log('     job', JSON.stringify(made).slice(0, 90))
  await go('/owner/sip-test/jobs')
  await step('jobs: a running job can be changed or stopped', async () => { await p.getByText('Compare my top 3 suppliers').first().waitFor(); await p.getByRole('button', { name: 'Change' }).first().click(); await p.getByLabel(/What to change about/).first().fill('only the last two weeks') })
  await step('jobs: stop', async () => { const n0 = await p.getByRole('button', { name: 'Stop', exact: true }).count(); await p.getByRole('button', { name: 'Stop', exact: true }).first().click(); await p.waitForFunction(n => [...document.querySelectorAll('button')].filter(b => b.textContent === 'Stop').length < n, n0) })
}
if (run('customer')) {
  await go('/pos/customers')
  await step('customer: edit opens from the list', async () => { await p.getByText(/Edit/).first().click(); await p.getByRole('dialog', { name: 'Edit customer' }).waitFor() })
  await step('customer: a bad phone is refused in words', async () => { await p.getByLabel('Phone').fill('12'); await p.getByRole('button', { name: 'Save' }).click(); await p.getByText(/too short/).waitFor() })
  await step('customer: saved', async () => { await p.getByLabel('Phone').fill('0499 111 222'); await p.getByLabel('Name').fill('Priya Test'); await p.getByRole('button', { name: 'Save' }).click(); await p.getByRole('heading', { name: 'Priya Test' }).waitFor() })
}
await b?.close()
if (api.length) console.log('API', [...new Set(api)].join('\n    '))
console.log(bad ? bad + ' problem(s)' : 'all ok'); process.exit(bad ? 1 : 0)
