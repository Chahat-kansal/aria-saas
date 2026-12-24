// TEAM-4 — the merged team area at 384px against the pretend database: menu, today, one roster maker, people, timesheet downloads, old tab links.
import chromiumPack from '@sparticuz/chromium'
import { chromium } from 'playwright-core'
const opt = (k, d) => { const i = process.argv.indexOf('--' + k); return i < 0 ? d : process.argv[i + 1] }
const out = opt('out', '/tmp/t4b/shots'), BASE = opt('base'), FAKE = opt('fake'); let n = 0, bad = 0
await fetch(FAKE + '/__reset', { method: 'POST', body: '{}' })
const s = await (await fetch(FAKE + '/__session')).json()
const b = await chromium.launch({ executablePath: await chromiumPack.executablePath(), args: chromiumPack.args.filter(a => !/disable-web-security|single-process|no-zygote/.test(a)), headless: true })
const c = await b.newContext({ viewport: { width: 384, height: 832 }, deviceScaleFactor: 1.5, hasTouch: true, isMobile: true, timezoneId: 'Australia/Melbourne', locale: 'en-AU', reducedMotion: 'reduce', bypassCSP: true })
await c.addCookies([{ name: 'sb-127-auth-token', value: 'base64-' + Buffer.from(JSON.stringify(s)).toString('base64url'), url: BASE }])
await c.route('**/*', r => (/^(data|blob):/.test(r.request().url()) || r.request().url().startsWith(BASE) || r.request().url().startsWith(FAKE) ? r.continue() : r.abort()))
const p = await c.newPage(); p.setDefaultTimeout(60000)
p.on('response', x => { if (x.url().includes('/api/') && x.status() >= 400) console.log('  api', x.status(), x.url().replace(BASE, '').slice(0, 90)) })
const go = async x => { for (let i = 0; ; i++) try { await p.goto(BASE + x, { waitUntil: 'domcontentloaded', timeout: 240000 }); break } catch (e) { if (i > 15) throw e; await new Promise(r => setTimeout(r, 6000)) } }
const step = async (name, f) => { try { await f(); const over = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); console.log(over > 2 ? 'WIDE ' + over : 'ok  ', name); if (over > 2) bad++ } catch (e) { bad++; console.log('FAIL', name, String(e.message).split('\n')[0].slice(0, 200)) }
  await p.waitForTimeout(900); await p.screenshot({ path: `${out}/${++n}.png` }).catch(() => {}) }
const nav = () => p.getByRole('navigation', { name: 'Team' })
await go('/dashboard/staff'); await step('today', async () => { await p.getByRole('heading', { name: 'Today', exact: true }).waitFor(); await p.getByText('Rostered today').waitFor(); await p.getByText(/Nobody is rostered|to \d\d:\d\d/).first().waitFor() })
await step('more opens', async () => { await nav().getByRole('button').click(); await nav().getByText('Till logins').waitFor() })
await go('/dashboard/staff/roster'); await step('one draft panel', async () => { await p.getByRole('button', { name: /Draft with Aria/ }).click(); await p.getByText('What Aria will use for this week').waitFor() })
await step('drafts a week', async () => { p.on('dialog', d => d.accept()); const r = p.waitForResponse(x => x.url().includes('/ai-draft'), { timeout: 120000 }); r.catch(() => {}); await p.getByRole('button', { name: /Draft this week/ }).click(); const x = await r; if (!x.ok()) throw new Error('draft ' + x.status()); await p.waitForTimeout(2500) })
await go('/dashboard/staff/people'); await step('people list', async () => { await p.getByPlaceholder('Search name or position…').waitFor(); await p.getByText('Open pay runs').waitFor() })
await go('/dashboard/staff/timesheets'); await step('downloads', async () => { await p.getByText('Download hours').click(); await p.getByRole('button', { name: 'Payroll CSV' }).click(); await p.getByText('Choose a start and an end date first.').waitFor() })
for (const [t, to] of [['leave', 'leave'], ['performance', 'performance'], ['team', 'people']]) { await go('/dashboard/staff?tab=' + t); await step('old link ' + t, () => p.waitForURL('**/dashboard/staff/' + to)) }
console.log('BAD=' + bad); await b.close()
