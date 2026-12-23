// TEAM-3 — press the real buttons at 384px against the pretend database: leave that builds up, the calendar, manager
// permissions, the roster's award check, the timesheet rule, the award level card, the manager's page and the wall print.
//   node scripts/phone-pass/team3-flow.mjs --out <dir> [--only leave,perms,…] [--base …] [--fake …]   (fake-supabase + next dev must be running)
import { mkdirSync } from 'node:fs'
import chromiumPack from '@sparticuz/chromium'
import { chromium } from 'playwright-core'
const opt = (k, d) => { const i = process.argv.indexOf('--' + k); return i < 0 ? d : process.argv[i + 1] }
const out = opt('out', '/tmp/team3-flow'), BASE = opt('base', 'http://127.0.0.1:3199'), FAKE = opt('fake', 'http://127.0.0.1:54399'), only = opt('only', '').split(',').filter(Boolean)
mkdirSync(out, { recursive: true })
const hash = s => { let h = 2166136261; for (const c of s) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619) } return h >>> 0 }
const uuid = (t, i) => `${hash(t).toString(16).padStart(8, '0')}-0000-4000-8000-${String(i + 1).padStart(12, '0')}`
const rest = (table, q, method, body) => fetch(`${FAKE}/rest/v1/${table}${q}`, { method, headers: { 'content-type': 'application/json', apikey: 'stub', authorization: 'Bearer stub', prefer: 'return=representation' }, body: JSON.stringify(body) }).then(r => r.text())
if (!process.argv.includes('--keep')) {
  await fetch(FAKE + '/__reset', { method: 'POST', body: '{}' })
  // One full-timer and one part-timer, so leave has someone to build up for (the made-up team is all casual, like Sip).
  console.log('set up', (await rest('staff_members', `?id=eq.${uuid('staff_members', 4)}`, 'PATCH', { employment_type: 'full_time', start_date: '2026-11-02' })).slice(0, 60))
  await rest('staff_members', `?id=eq.${uuid('staff_members', 5)}`, 'PATCH', { employment_type: 'part_time' })
}
const s = await (await fetch(FAKE + '/__session')).json()
let b, p
async function open() {
  await b?.close().catch(() => {})
  b = await chromium.launch({ executablePath: await chromiumPack.executablePath(), args: chromiumPack.args.filter(a => !/disable-web-security|single-process|no-zygote/.test(a)), headless: true })
  const c = await b.newContext({ viewport: { width: 384, height: 812 }, deviceScaleFactor: 1.5, hasTouch: true, isMobile: true, timezoneId: 'Australia/Melbourne', locale: 'en-AU', reducedMotion: 'reduce', serviceWorkers: 'block', bypassCSP: true })
  await c.addInitScript(() => { try { for (const k of ['aria_tour_done', 'aria_tour_completed', 'aria-tour-seen', 'pwa-install-dismissed', 'aria_install_dismissed']) localStorage.setItem(k, '1'); for (let d = -1; d < 2; d++) localStorage.setItem('aria_briefing_dismissed_' + new Date(Date.now() + d * 86400000).toLocaleDateString('en-CA', { timeZone: 'Australia/Melbourne' }), '1') } catch { /* no storage */ } })
  await c.addCookies([{ name: 'sb-127-auth-token', value: 'base64-' + Buffer.from(JSON.stringify(s)).toString('base64url'), url: BASE }])
  await c.route('**/*', r => (/^(data|blob):/.test(r.request().url()) || r.request().url().startsWith(BASE) || r.request().url().startsWith(FAKE) ? r.continue() : r.abort()))
  p = await c.newPage(); p.setDefaultTimeout(60000)
  p.on('dialog', d => d.dismiss().catch(() => {}))
}
let n = 0, bad = 0
const shot = async name => { await p.waitForTimeout(400); await p.screenshot({ path: `${out}/${String(++n).padStart(2, '0')}-${name}.png`, fullPage: true }) }
const wide = async () => p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
const step = async (name, f) => { try { await f(); const over = await wide(); console.log(over > 2 ? 'WIDE' : 'ok  ', name, over > 2 ? `(page scrolls sideways by ${over}px)` : '') ; if (over > 2) bad++ } catch (e) { bad++; console.log('FAIL', name, '::', String(e.message).split('\n')[0]) } await shot(name.replace(/\W+/g, '-').slice(0, 40)).catch(() => {}) }
const tap = async (text, nth = 0) => { const l = p.getByRole('button', { name: text }).nth(nth); await l.scrollIntoViewIfNeeded(); await l.click() }
const see = t => p.getByText(t).first().waitFor()
const go = async path => { await open(); await p.goto(BASE + path, { waitUntil: 'domcontentloaded', timeout: 240000 }) }
const run = k => !only.length || only.includes(k)

if (run('leave')) {
  await go('/dashboard/staff/leave')
  await step('leave: a waiting request says what is in the way', async () => { await see(/is already off|also asking to be off/) })
  await step('leave: set a balance for the full-timer', async () => {
    await tap('Balances'); await see(/Type one real balance/)
    await p.getByLabel('Person').selectOption(uuid('staff_members', 4)); await p.getByLabel('Balance in days').fill('10')
    await p.getByLabel('Counts from').fill(new Date(Date.now() - 21 * 86400000).toISOString().slice(0, 10)); await tap('Save'); await see(/built up/)
  })
  await step('leave: the working, week by week', async () => { await tap('How this was worked out'); await see(/ordinary hours =/); await see(/38 h agreed/) })
  await step('leave: what unused leave would cost', async () => { await see(/Unused annual leave would cost today/); await tap('Show the working'); await see(/Leave loading is not included/) })
  await step('leave: calendar, block out dates', async () => {
    await tap('Calendar'); await see(/Dates you do not want leave taken/)
    const d = new Date(Date.now() + 9 * 86400000).toISOString().slice(0, 10)
    await p.getByLabel('First day').fill(d); await p.getByLabel('Last day').fill(d); await p.getByLabel(/Why/).fill('Stocktake'); await tap('Block these dates'); await see(/Stocktake/)
  })
  await step('leave: the request now warns about the blocked date', async () => { await tap('Requests'); await see(/Falls in a time you blocked out for leave: Stocktake/) })
}
if (run('perms')) {
  await go('/dashboard/staff/permissions')
  await step('permissions: everything starts off', async () => { await see(/What managers can do/); await see(/nothing switched on/) })
  await step('permissions: switch one on, see it recorded', async () => { await p.getByRole('button', { name: /nothing switched on/ }).first().click(); await p.getByRole('switch', { name: /Approve leave/ }).click(); await see(/You: Let .* approve leave/) })
}
if (run('roster')) {
  await go('/dashboard/staff/roster')
  await step('roster: the award check, in sentences', async () => { await p.getByRole('region', { name: 'Award and fatigue check' }).waitFor({ timeout: 120000 }); await see(/to look at before you publish|Nothing breaks the award rules/) })
  await step('roster: what it checks and what it does not', async () => { await tap('What this checks, and what it does not'); await see(/Not checked: under-18 hours/) })
  await step('roster: set a wage target', async () => { await p.getByLabel(/Wage target/).fill('30'); await tap('Save target'); await see(/30% target|wage target is 30%/) })
}
if (run('sheets')) {
  await go('/dashboard/staff/timesheets')
  await step('timesheets: the owner’s rule is there and off', async () => { const sw = p.getByRole('switch', { name: /Approve clean timesheets by themselves/ }); await sw.waitFor({ timeout: 120000 }); if (await sw.isChecked()) throw new Error('on by default') })
  await step('timesheets: switch it on and pick a tolerance', async () => { await p.getByRole('switch', { name: /Approve clean timesheets by themselves/ }).check(); await see(/Counts as on time within/); await see(/never trimmed to the roster/) })
}
if (run('person')) {
  await go('/dashboard/staff/' + uuid('staff_members', 4))
  await step('person: award level card says what is unknown', async () => { await p.getByRole('region', { name: 'Award level' }).waitFor({ timeout: 120000 }); await see(/Date of birth is not recorded|least for an ordinary hour|the lowest adult level is the minimum/) })
  await step('person: pay extras, super fund and final pay', async () => { await p.getByRole('region', { name: 'Pay extras and super' }).waitFor({ timeout: 120000 }); await tap('If they left today: final pay'); await see(/Check with your accountant/) })
}
if (run('pay')) {
  await go('/dashboard/staff/payroll')
  await step('pay: early pay is there and off', async () => { const sw = p.getByRole('switch', { name: /Offer early pay at this venue/ }); await sw.waitFor({ timeout: 120000 }); if (await sw.isChecked()) throw new Error('on by default') })
  await step('pay: switch early pay on, see the limits', async () => { await p.getByRole('switch', { name: /Offer early pay at this venue/ }).click(); await tap(/Limits: up to 50% of earned pay/); await see(/Closed this many days before pay day/) })
  await go('/dashboard/staff/payroll/' + uuid('payroll_runs', 0))
  await step('pay: pay slip check, super date and files on a run', async () => { await p.getByRole('region', { name: 'Pay slips, super and files' }).waitFor({ timeout: 120000 }); await see(/Files for other software/); await see(/Connect a lodging service|Send STP to the ATO|Sent to the lodging service/) })
  await go('/staff/payslips')
  await step('pay: a staff member’s own pay slips', async () => { await see(/My pay slips/); await see(/No pay slips yet|Net pay, to your bank|Paid /) })
}

if (run('manage')) {
  await go('/staff/manage')
  await step('manage: the manager page shows what is switched on', async () => { await see(/Manage/); await p.getByText(/Nobody is waiting on an answer|Decline/).first().waitFor({ timeout: 120000 }) })
}
if (run('print')) {
  const mon = new Date(); mon.setUTCDate(mon.getUTCDate() - ((mon.getUTCDay() + 6) % 7))
  await go('/print/roster/' + mon.toISOString().slice(0, 10))
  await step('print: the roster for the wall', async () => { await see(/Roster: week of/); await see(/your phone is right/) })
}
const log = (await (await fetch(FAKE + '/__log')).json()).filter(l => l.write)
console.log('writes', log.map(l => `${l.write} ${l.table} ${l.n}`).join(', '))
await b?.close(); console.log(bad ? bad + ' failed' : 'all passed'); process.exit(bad ? 1 : 0)
