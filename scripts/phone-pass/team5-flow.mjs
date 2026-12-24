// TEAM-5 — press the real buttons for the eight fixes and "one of everything", against the pretend database.
//   node scripts/phone-pass/team5-flow.mjs --part phone|wide --out <dir>   (scripts/phone-pass/start.sh must be running; same helpers as team2-flow.mjs)
import { mkdirSync } from 'node:fs'
import chromiumPack from '@sparticuz/chromium'
import { chromium } from 'playwright-core'
const opt = (k, d) => { const i = process.argv.indexOf('--' + k); return i < 0 ? d : process.argv[i + 1] }
const part = opt('part', 'phone'), out = opt('out', '/tmp/team5-flow'), BASE = opt('base', 'http://127.0.0.1:3199'), FAKE = opt('fake', 'http://127.0.0.1:54399')
mkdirSync(out, { recursive: true })
await fetch(FAKE + '/__reset', { method: 'POST', body: '{}' })
const s = await (await fetch(FAKE + '/__session')).json()
const H = { apikey: 'stub', authorization: 'Bearer stub', 'content-type': 'application/json', prefer: 'return=representation,resolution=merge-duplicates' }
const rows = async (table, q = '') => (await fetch(`${FAKE}/rest/v1/${table}?select=*${q}`, { headers: H })).json()
const put = async (table, body, conflict = '') => { const r = await fetch(`${FAKE}/rest/v1/${table}${conflict ? '?on_conflict=' + conflict : ''}`, { method: 'POST', headers: H, body: JSON.stringify(body) }); if (!r.ok) throw new Error(`set-up write to ${table} refused: ${await r.text()}`) }
const patch = async (table, q, body) => { const r = await fetch(`${FAKE}/rest/v1/${table}?${q}`, { method: 'PATCH', headers: H, body: JSON.stringify(body) }); if (!r.ok) throw new Error(`set-up change to ${table} refused: ${await r.text()}`) }
let b, c, p
// bypassCSP: the app's security header lets a page talk to *.supabase.co only, so the pretend database is refused without it and the dashboard
// has no business to draw. The staff pages read through our own server, which is why they always worked.
async function open(viewport = part === 'wide' ? { width: 1280, height: 860 } : { width: 384, height: 832 }, bypassCSP = true) {
  await b?.close().catch(() => {})
  b = await chromium.launch({ executablePath: await chromiumPack.executablePath(), args: chromiumPack.args.filter(a => !/disable-web-security|single-process|no-zygote/.test(a)), headless: true })
  c = await b.newContext({ viewport, deviceScaleFactor: 1.5, hasTouch: true, isMobile: true, timezoneId: 'Australia/Perth', locale: 'en-AU', reducedMotion: 'reduce', serviceWorkers: 'block', bypassCSP, permissions: ['geolocation'], geolocation: { latitude: -37.8136, longitude: 144.9631, accuracy: 10 } })
  await c.addCookies([{ name: 'sb-127-auth-token', value: 'base64-' + Buffer.from(JSON.stringify(s)).toString('base64url'), url: BASE }])
  await c.route('**/*', r => (/^(data|blob):/.test(r.request().url()) || r.request().url().startsWith(BASE) || r.request().url().startsWith(FAKE) ? r.continue() : r.abort()))
  p = await c.newPage(); p.setDefaultTimeout(45000)
  // The daily brief opens over the dashboard at its own moment; close it the way an owner does, whenever it turns up.
  await p.addLocatorHandler(p.getByRole('button', { name: 'Dismiss for today' }), async b => { await b.click() })
}
let n = 0, bad = 0
const shot = async name => { await p.waitForTimeout(400); await p.screenshot({ path: `${out}/${part}-${String(++n).padStart(2, '0')}-${name}.png` }) }
const onPage = () => p.evaluate(() => document.body.innerText.replace(/\s+/g, ' ').slice(0, 260)).catch(() => '(page gone)')
const step = async (name, f) => { try { await f(); console.log('ok  ', name) } catch (e) { bad++; console.log('FAIL', name, '::', String(e.message).split('\n')[0], '|| on the page:', await onPage()) } await shot(name.replace(/\W+/g, '-').slice(0, 44)).catch(() => {}) }
const btn = (text, exact = false) => p.getByRole('button', { name: text, exact })
const tap = async (text, nth = 0, exact = false) => { const l = btn(text, exact).nth(nth); await l.scrollIntoViewIfNeeded(); await l.click() }
const see = t => p.getByText(t).first().waitFor()
const gone = t => p.getByText(t).first().waitFor({ state: 'detached' })
const go = path => p.goto(BASE + path, { waitUntil: 'domcontentloaded', timeout: 240000 })
const wide = async () => { const w = await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth); if (w > 1) throw new Error(`page is ${w}px wider than the screen`) }
const small = async () => { const s = await p.evaluate(() => [...document.querySelectorAll('main button, main a[href], main [role=switch]')].filter(e => e.offsetParent && e.getBoundingClientRect().height < 43.5).map(e => `${(e.innerText || e.getAttribute('aria-label') || '?').slice(0, 24)} ${Math.round(e.getBoundingClientRect().height)}px`)); if (s.length) throw new Error('controls under 44px: ' + s.join('; ')) }

const W = (await rows('pos_rosters', '&published=eq.true'))[0].week_start, week = async () => (await rows('pos_rosters', '&week_start=eq.' + W))[0], state = () => p.locator('[data-seen]').first()
// On a phone the views and the rarer buttons open from one button (TEAM-5B).
const choices = async () => { const b = btn('Views, rules and more'); if (await b.count() && await b.isVisible()) await b.click() }
const yes = () => p.once('dialog', d => d.accept().catch(() => {}))
await open()
await go('/dashboard/staff/roster?week=' + W)
await step('roster: says staff can see this week', async () => { await see(/Your staff can see this week/); await wide() })
await step('roster: change a shift and save, staff keep the week', async () => {
  await choices(); if (await btn('See the grid').count()) await tap('See the grid')   // a phone opens on the Day line
  const was = JSON.stringify((await week()).shifts)
  await p.getByRole('button', { name: /^Delete|^Remove|^Take .* off/ }).first().click(); await see(/changes that are not saved/)
  await tap('Save draft'); await see(/changes your staff can.t see yet/)
  const now = await week(); if (!now.published || JSON.stringify(now.shifts) !== was) throw new Error('the published row moved')
})
await step('roster: open it again, the changes are still there', async () => { await p.reload(); await see(/changes your staff can.t see yet/) })
await step('roster: a week that cannot be read says so, and is not shown as empty', async () => {
  await p.route('**/api/staff/roster?*', x => x.abort()); await p.reload(); await see(/could not be loaded/); if (await p.getByText(/Nothing is saved for this week/).count()) throw new Error('shown as an empty week')
  await p.unroute('**/api/staff/roster?*'); await tap('Try again'); await see(/changes your staff can.t see yet/)
})
await step('roster: drop my changes', async () => { await choices(); yes(); await tap('Drop my changes'); await see(/Your staff can see this week/) })
await step('roster: wages by day, one figure', async () => { await p.locator('[aria-label="The week by day"]').scrollIntoViewIfNeeded(); await see(/Hours, wages at award rates/) })
await step('roster: take it back from staff', async () => { await choices(); yes(); await tap('Take it back from staff'); await see(/Your staff can.t see this week yet/); if ((await week()).published) throw new Error('still published') })
const before = (await rows('staff_messages')).length
await go('/dashboard/staff/messages')
await step('messages: nothing can be sent until somebody is picked', async () => { await p.getByText('Who is it for?').waitFor(); if (await btn(/^Send/).count()) throw new Error('a send button is on screen'); await wide(); await small() })
await step('messages: everyone by text says how many and asks again', async () => { await p.getByRole('radio', { name: 'Everyone, in the app and by text' }).click(); await p.locator('#staff-message-body').fill('Fridge is fixed, thanks all.'); await see(/by text message \(SMS\) as well/); await tap('Send and text everyone'); await see(/can.t be taken back/); await tap('Not yet'); if ((await rows('staff_messages')).length !== before) throw new Error('it was sent') })
await step('messages: to one person in the app', async () => { await p.getByRole('radio', { name: 'One person' }).click(); await p.locator('select').first().selectOption({ index: 1 }); await tap(/^Send to /); await see(/^Sent to/); const all = await rows('staff_messages'); if (all.length !== before + 1 || !all.some(m => /Fridge/.test(m.body) && m.recipient_id && !m.is_broadcast)) throw new Error('not stored as one person: ' + before + ' then ' + JSON.stringify(all.map(m => [m.body.slice(0, 12), m.recipient_id, m.is_broadcast]))) })
await step('announcements opens messages with notice picked', async () => { await go('/dashboard/staff/announcements'); await p.waitForURL(/messages\?to=pin/); await see(/stays at the top/) })
await go('/dashboard/staff')
await step('today: one wage figure', async () => { await see(/Wages this week/); if (await p.getByText(/Labour cost/i).count()) throw new Error('the second wage figure is back'); await wide() })
await go('/dashboard/staff/timesheets')
await step('timesheets: one place to approve', async () => { await p.locator('#timesheet-check').waitFor({ state: 'attached' }); await gone('Loading…').catch(() => {}); await p.waitForTimeout(6000); if (await btn('Approve all').count()) throw new Error('a second approve button'); await wide() })
await go('/dashboard/staff/people?tab=logins')
await step('people: one list of logins', async () => { await p.locator('a[href="/dashboard/staff/pos-users"]').first().waitFor(); await wide(); await small() })
await go('/dashboard/staff/performance')
await step('performance: 90 days', async () => { await tap('90 days'); await see(/same days/); await wide() })
await go('/dashboard/staff/payroll')
await step('payroll: the run opens its own page', async () => { await p.getByText(/staff · /).first().click(); await p.getByText('Pay slip check, super, STP').first().click(); await p.waitForURL(/payroll\/[0-9a-f-]{36}/) })
for (const [from, to] of [['/pos/timesheets/roster', /dashboard\/staff\/roster/], ['/staff-portal', /staff\/portal/], ['/staff/portal/loyalty', /staff\/portal$/]]) await step('old page ' + from, async () => { await go(from); await p.waitForURL(to) })
await step('download: the hours file', async () => { const d = new Date(), f = n => new Date(d - n * 86400000).toISOString().slice(0, 10), r = await p.request.get(`${BASE}/api/pos/timesheets/export?format=csv&start_date=${f(14)}&end_date=${f(0)}`), t = await r.text(); if (!r.ok() || !/award rates/.test(t)) throw new Error(r.status() + ' ' + t.slice(0, 200)); console.log(t.split('\n').slice(0, 9).join('\n')) })
await b.close(); console.log(bad ? `${bad} FAILED` : 'ALL OK'); process.exit(bad ? 1 : 0)
