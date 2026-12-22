// TEAM-1 — press the real buttons, at 375px, against the pretend database: a staff member answers, the owner sees it and fills the gap.
//   node scripts/phone-pass/team-flow.mjs --out <dir> [--base …] [--fake …]     (scripts/phone-pass/start.sh must be running)
import { mkdirSync } from 'node:fs'
import chromiumPack from '@sparticuz/chromium'
import { chromium } from 'playwright-core'
const opt = (k, d) => { const i = process.argv.indexOf('--' + k); return i < 0 ? d : process.argv[i + 1] }
const out = opt('out', '/tmp/team-flow'), BASE = opt('base', 'http://127.0.0.1:3199'), FAKE = opt('fake', 'http://127.0.0.1:54399')
mkdirSync(out, { recursive: true })
if (!process.argv.includes('--keep')) await fetch(FAKE + '/__reset', { method: 'POST', body: '{}' })
const s = await (await fetch(FAKE + '/__session')).json()
let b, p
// A fresh browser per side: a small box runs out of memory on the dashboard otherwise.
async function open() {
  await b?.close().catch(() => {})
  b = await chromium.launch({ executablePath: await chromiumPack.executablePath(), args: chromiumPack.args.filter(a => !/disable-web-security|single-process|no-zygote/.test(a)), headless: true })
  const c = await b.newContext({ viewport: { width: 375, height: 812 }, deviceScaleFactor: 1.5, hasTouch: true, isMobile: true, timezoneId: 'Australia/Perth', locale: 'en-AU', reducedMotion: 'reduce', serviceWorkers: 'block', bypassCSP: true })
  await c.addCookies([{ name: 'sb-127-auth-token', value: 'base64-' + Buffer.from(JSON.stringify(s)).toString('base64url'), url: BASE }])
  await c.route('**/*', r => (/^(data|blob):/.test(r.request().url()) || r.request().url().startsWith(BASE) || r.request().url().startsWith(FAKE) ? r.continue() : r.abort()))
  p = await c.newPage(); p.setDefaultTimeout(90000)
}
await open()
let n = 0, bad = 0
const shot = async name => { await p.waitForTimeout(500); await p.screenshot({ path: `${out}/${String(++n).padStart(2, '0')}-${name}.png` }) }
const step = async (name, f) => { try { await f(); console.log('ok  ', name) } catch (e) { bad++; console.log('FAIL', name, '::', String(e.message).split('\n')[0]) } await shot(name.replace(/\W+/g, '-').slice(0, 40)).catch(() => {}) }
const tap = async (text, nth = 0) => { const l = p.getByRole('button', { name: text }).nth(nth); await l.scrollIntoViewIfNeeded(); await l.click() }
const see = t => p.getByText(t).first().waitFor()
const ownerOnly = process.argv.includes('--owner') // skip the staff half: the made-up roster already holds one "can't"
if (!ownerOnly) {
await p.goto(BASE + '/staff/portal', { waitUntil: 'domcontentloaded', timeout: 180000 })
await step('staff: a missed clock-out is asked about', async () => { await see(/You didn't clock out on/); await p.getByLabel('Finish time').fill('16:00'); await tap('30m'); await tap('Save my finish time'); await p.getByRole('button', { name: 'Clock in' }).waitFor() })
await step('staff: clock in', async () => { await tap('Clock in'); await see(/Working since/) })
await step('staff: start a break and come back', async () => { await tap('Start break'); await see(/On a break since/); await tap('Back to work'); await p.getByRole('button', { name: 'Clock out' }).waitFor() })
await step('staff: clock out', async () => { await tap('Clock out'); await see(/Clocked out at/) })
await step('staff: ask for an open shift', async () => { await tap('I want it'); await see(/Asked\. Waiting for/) })
await step('staff: open the I can\'t sheet, see who is free', async () => { await tap("I can't"); await p.getByText(/Offer it to everyone free/).waitFor() })
await step('staff: say why', async () => { await tap("I'm sick"); await tap("Tell my manager I can't"); await see(/You told your manager you can't do this one: I'm sick/) })
await step('staff: leave a handover note', async () => { await tap('Leave a note for the next shift'); await p.getByLabel('Handover for the next shift').fill('Two cartons of oat milk left.'); await tap('Leave it for the team'); await see('Two cartons of oat milk left.') })
}
await open()
await p.goto(BASE + '/dashboard/staff', { waitUntil: 'domcontentloaded', timeout: 180000 })
await step('owner: sees who can\'t work and why', () => see(/can't work/))
if (!ownerOnly) await step('owner: approve the claimed open shift', async () => { const all = p.getByRole('button', { name: /^Show \d+ more$/ }); if (await all.count()) await all.click(); const row = p.locator('li', { hasText: 'wants the open shift' }); await row.getByRole('button', { name: 'Approve' }).click(); await see(/Approved\. The roster is updated/) })
await step('owner: who is free and what they cost', async () => { await p.locator('li', { hasText: "can't work" }).last().getByRole('button', { name: 'Find cover' }).click(); await p.getByRole('button', { name: 'Put on' }).first().waitFor() })
await step('owner: put someone on', async () => { await tap('Put on'); await see(/Aria has not messaged them/) })
await step('owner: open shift form', async () => { await tap('Done'); await tap('+ Open shift'); await p.getByLabel('Day', { exact: true }).fill(new Date(Date.now() + 6 * 86400000).toISOString().slice(0, 10)); await tap('Offer it'); await see(/Open shift added/) })
await open()
await p.goto(BASE + '/dashboard/staff/timesheets', { waitUntil: 'domcontentloaded', timeout: 180000 })
await step('owner: timesheet problems in words', () => see(/typed the finish time later|to look at/))
await p.goto(BASE + '/staff/portal/schedule', { waitUntil: 'domcontentloaded', timeout: 180000 })
await step('staff: the shift is gone from their list', async () => { await see(/Week of/); if (!ownerOnly && await p.getByText(/I'm sick/).count()) throw new Error('still theirs') })
const log = (await (await fetch(FAKE + '/__log')).json()).filter(l => l.write)
console.log('writes', log.map(l => `${l.write} ${l.table} ${l.n}`).join(', '))
await b.close(); console.log(bad ? bad + ' failed' : 'all passed'); process.exit(bad ? 1 : 0)
