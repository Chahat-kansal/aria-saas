// TEAM-2 — press the real buttons at 384px against the pretend database: notices in the inbox, the clock with no signal, availability,
// the owner's set-up page, the wall tablet, and the location check with its notice.
//   node scripts/phone-pass/team2-flow.mjs --out <dir> [--base …] [--fake …]     (scripts/phone-pass/start.sh must be running)
// Service workers are blocked here, so "sent when back" is the app's own send, not the browser's background sync.
import { mkdirSync } from 'node:fs'
import chromiumPack from '@sparticuz/chromium'
import { chromium } from 'playwright-core'
const opt = (k, d) => { const i = process.argv.indexOf('--' + k); return i < 0 ? d : process.argv[i + 1] }
const out = opt('out', '/tmp/team2-flow'), BASE = opt('base', 'http://127.0.0.1:3199'), FAKE = opt('fake', 'http://127.0.0.1:54399')
mkdirSync(out, { recursive: true })
await fetch(FAKE + '/__reset', { method: 'POST', body: '{}' })
const s = await (await fetch(FAKE + '/__session')).json()
const rows = async (table, q = '') => (await fetch(`${FAKE}/rest/v1/${table}?select=*${q}`, { headers: { apikey: 'stub', authorization: 'Bearer stub' } })).json()
let b, c, p
async function open(viewport = { width: 384, height: 832 }) {
  await b?.close().catch(() => {})
  b = await chromium.launch({ executablePath: await chromiumPack.executablePath(), args: chromiumPack.args.filter(a => !/disable-web-security|single-process|no-zygote/.test(a)), headless: true })
  c = await b.newContext({ viewport, deviceScaleFactor: 1.5, hasTouch: true, isMobile: true, timezoneId: 'Australia/Perth', locale: 'en-AU', reducedMotion: 'reduce', serviceWorkers: 'block', permissions: ['geolocation'], geolocation: { latitude: -37.8136, longitude: 144.9631, accuracy: 10 } })
  await c.addCookies([{ name: 'sb-127-auth-token', value: 'base64-' + Buffer.from(JSON.stringify(s)).toString('base64url'), url: BASE }])
  await c.route('**/*', r => (/^(data|blob):/.test(r.request().url()) || r.request().url().startsWith(BASE) || r.request().url().startsWith(FAKE) ? r.continue() : r.abort()))
  p = await c.newPage(); p.setDefaultTimeout(90000)
}
let n = 0, bad = 0
const shot = async name => { await p.waitForTimeout(400); await p.screenshot({ path: `${out}/${String(++n).padStart(2, '0')}-${name}.png` }) }
const step = async (name, f) => { try { await f(); console.log('ok  ', name) } catch (e) { bad++; console.log('FAIL', name, '::', String(e.message).split('\n')[0]) } await shot(name.replace(/\W+/g, '-').slice(0, 44)).catch(() => {}) }
const tap = async (text, nth = 0) => { const l = p.getByRole('button', { name: text }).nth(nth); await l.scrollIntoViewIfNeeded(); await l.click() }
const see = t => p.getByText(t).first().waitFor()
const go = path => p.goto(BASE + path, { waitUntil: 'domcontentloaded', timeout: 180000 })
const wide = async () => { const w = await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth); if (w > 1) throw new Error(`page is ${w}px wider than the phone`) }
const me = (await rows('staff_members', '&portal_enabled=eq.true'))[0]

await open()
await go('/staff/portal')
await step('staff: a missed clock-out is asked about first', async () => { await see(/You didn't clock out on/); await p.getByLabel('Finish time').fill('16:00'); await tap('30m'); await tap('Save my finish time'); await p.getByRole('button', { name: 'Clock in' }).waitFor() })
await step('staff: no signal, clock in is kept on the phone', async () => { await c.setOffline(true); await tap('Clock in'); await see(/Saved on this phone with no signal/); await see(/Working since/); await wide() })
await step('staff: back in range, it is sent once and shown as offline', async () => {
  await c.setOffline(false); await p.evaluate(() => window.dispatchEvent(new Event('online')))
  await p.getByText(/Saved on this phone with no signal/).waitFor({ state: 'detached' }); await see(/Working since/)
  const open = (await rows('pos_timesheets', `&staff_member_id=eq.${me.id}&clock_out=is.null`))
  if (open.length !== 1) throw new Error(`expected 1 open timesheet, found ${open.length}`)
  const off = (open[0].allowances ?? []).filter(e => e.type === 'offline')
  if (off.length !== 1 || !off[0].device_at || !off[0].received_at) throw new Error('the offline entry with both times is missing: ' + JSON.stringify(open[0].allowances))
})
await step('staff: clock out', async () => { await tap('Clock out'); await see(/Clocked out at/) })
await go('/staff/portal/messages')
await step('staff: notices sit above messages in the inbox', async () => { await see(/^Notices/); await see(/Your roster for the week of/); await wide() })
await step('staff: a notice opens the screen it is about', async () => { await p.getByRole('button', { name: /Your roster/ }).first().click(); await p.waitForURL(/\/staff\/portal\/schedule/) })
await go('/staff/portal/availability')
await step("staff: a can't-work on a rostered day says so, and can be taken back", async () => {
  const shifts = (await rows('pos_rosters', '&published=eq.true')).flatMap(r => r.shifts).filter(x => x.staff_member_id === me.id).map(x => x.start_time.slice(0, 10)).sort()
  const day = shifts.find(d => d > new Date().toISOString().slice(0, 10)) ?? shifts.at(-1)
  await tap('+ Add date'); await p.locator('input[type="date"]').fill(day); await p.locator('button', { hasText: /^(Add|Save)( unavailability| date)?$/i }).last().click()
  await see(/You are already rostered on/); await wide(); await tap('Remove this date'); await see('Removed')
})
await go('/staff/portal/more')
await step('staff: set a tablet PIN', async () => { await p.getByLabel(/New PIN/).fill('4071'); await tap('Save'); await see(/Saved\. Use it on the tablet/) })

await open()
await go('/staff/setup')
await step('owner: the set-up page', async () => { await see('Staff app set-up'); await see(/Both are off unless you switch them on/); await wide() })
await step('owner: set the venue point and switch the location check on', async () => { await tap('Use where I am now'); await see('Saved. This spot is the venue.'); await p.getByRole('switch', { name: /Location check/ }).click(); await see(/Location check is on/); await see(/The location itself is not kept/) })
await step('owner: make this device the wall clock', async () => { await p.setViewportSize({ width: 820, height: 1180 }); await tap('Make this tablet the clock'); await p.waitForURL(/\/staff\/kiosk/); await see('Tap your name.') })
const first = me.preferred_name || me.first_name
await step('tablet: name, PIN, clock in', async () => { await p.getByRole('button', { name: new RegExp('^' + first) }).first().click(); for (const d of '4071') await tap(d, 0); await tap('OK'); await tap('Clock in'); await see(/Clocked in, /) })
await step('tablet: no connection, a break is kept on the tablet with no PIN asked', async () => {
  await c.setOffline(true)
  await p.getByRole('button', { name: new RegExp('^' + first) }).first().click(); for (const d of '4071') await tap(d, 0); await tap('OK'); await tap('Start break')
  await see(/Kept on this tablet until the connection is back/); await see(/No connection\. You can still clock/)
})
await step('tablet: connection back, the break is sent once', async () => {
  await c.setOffline(false); await p.evaluate(() => window.dispatchEvent(new Event('online')))
  await p.getByText(/waiting on this tablet to be sent/).waitFor({ state: 'detached' })
  const open = (await rows('pos_timesheets', `&staff_member_id=eq.${me.id}&clock_out=is.null`))
  const all = open[0]?.allowances ?? []
  if (open.length !== 1 || all.filter(e => e.type === 'break').length !== 1 || !all.some(e => e.type === 'offline' && e.pin_checked === false)) throw new Error('expected one open sheet with one break and "PIN not checked": ' + JSON.stringify(all))
})

await open()
await go('/staff/portal')
await step('staff: the notice is read and agreed to before the first tap that takes a location', async () => { await tap('Back to work'); await see('Before you clock'); await see(/Only how far that is from work is kept/); await wide(); await tap('I agree'); await p.getByRole('button', { name: 'Clock out' }).waitFor() })
await step('staff: a distance was kept, the place was not', async () => {
  const open = (await rows('pos_timesheets', `&staff_member_id=eq.${me.id}&clock_out=is.null`))
  const w = (open[0]?.allowances ?? []).find(e => e.type === 'where')
  if (!w || w.inside !== true || 'lat' in w || 'lng' in w || !(w.distance_m <= 50)) throw new Error('where entry wrong: ' + JSON.stringify(w))
})
await b.close()
console.log(bad ? `${bad} step(s) failed` : 'all steps passed', '· screenshots in', out)
process.exit(bad ? 1 : 0)
