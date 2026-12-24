// TEAM-5 — the roster that builds itself: switch it on, let the real job run, read the reasons, and see what staff see, against the pretend database.
//   node scripts/phone-pass/team5b-flow.mjs --part phone|wide --out <dir>   (scripts/phone-pass/start.sh must be running; same helpers as team2-flow.mjs)
import { mkdirSync } from 'node:fs'
import chromiumPack from '@sparticuz/chromium'
import { chromium } from 'playwright-core'
const opt = (k, d) => { const i = process.argv.indexOf('--' + k); return i < 0 ? d : process.argv[i + 1] }
const part = opt('part', 'phone'), out = opt('out', '/tmp/team5b-flow'), BASE = opt('base', 'http://127.0.0.1:3199'), FAKE = opt('fake', 'http://127.0.0.1:54399')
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
// A switch is a 24px box inside a 44px label: the label is the target.
const small = async () => { const s = await p.evaluate(() => [...document.querySelectorAll('main button, main a[href]:not([role=switch])')].filter(e => e.offsetParent && e.getBoundingClientRect().height < 43.5).map(e => `${(e.innerText || e.getAttribute('aria-label') || '?').slice(0, 24)} ${Math.round(e.getBoundingClientRect().height)}px`)); if (s.length) throw new Error('controls under 44px: ' + s.join('; ')) }

const W = (await rows('pos_rosters', '&published=eq.true'))[0].week_start, week = async () => (await rows('pos_rosters', '&week_start=eq.' + W))[0], state = () => p.locator('[data-seen]').first()
// On a phone the views and the rarer buttons open from one button (TEAM-5B).
const choices = async () => { const b = btn('Views, rules and more'); if (await b.count() && await b.isVisible()) await b.click() }
const yes = () => p.once('dialog', d => d.accept().catch(() => {}))

const ymd = d => d.toISOString().slice(0, 10), day = (s, n) => ymd(new Date(Date.parse(s + 'T12:00:00Z') + n * 86400000))
// The venue is in Melbourne; its day is what the job goes by. The week two ahead has nothing on it in the made-up data.
const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Australia/Melbourne' }), dow = new Date(today + 'T12:00:00Z').getUTCDay(), next = day(today, 7 * 2 - ((dow + 6) % 7))
const auto = async () => (await rows('agent_settings', '&agent_type=eq.auto_roster'))[0]?.config, job = async () => { const r = await fetch(BASE + '/api/cron/staff-notices', { headers: { authorization: 'Bearer stub' } }); const j = await r.json(); if (!r.ok) throw new Error(JSON.stringify(j)); return j }
await open()
await go('/dashboard/staff/rules?tab=build')
await step('settings: everything starts off', async () => { const again = p.getByText(/could not be loaded/); await p.getByText('Build the roster by itself').or(again).first().waitFor({ timeout: 90000 }).catch(() => {}); if (!(await p.getByText('Build the roster by itself').count())) await p.reload(); await see('Build the roster by itself'); const on = await p.locator('main [role=switch]:checked').count(); if (on) throw new Error(on + ' switches are on'); await wide(); await small() })
await step('settings: add cleaning after closing', async () => { await p.getByPlaceholder('Cleaning').fill('Cleaning'); await tap('Add job'); await see(/15:00 to 16:00, 1 person/) })
await step('settings: twenty contracted hours', async () => { const f = p.locator('section', { hasText: 'Contracted hours a week' }).locator('input[inputmode=decimal]').first(); await f.fill('20'); await p.locator('section', { hasText: 'Contracted hours a week' }).getByRole('button', { name: 'Save' }).first().click(); for (let i = 0; i < 12 && !Object.values((await auto())?.contract ?? {}).includes(20); i++) await p.waitForTimeout(1000); if (!Object.values((await auto()).contract).includes(20)) throw new Error('not kept') })
await step('settings: switch it on, today, for the week after next', async () => {
  await p.getByText('Aria builds the week on a day I pick').click(); await see(/^Next: /); await p.locator('select').nth(0).selectOption(String(dow)); await p.waitForTimeout(1200); await p.locator('select').nth(1).selectOption('2'); for (let i = 0; i < 12 && (await auto()).ahead !== 2; i++) await p.waitForTimeout(1000)
  const a = await auto(); if (!a.on || a.publish || a.build_dow !== dow || a.ahead !== 2) throw new Error(JSON.stringify(a)); await wide(); await small()
})
const hour = Number(new Date().toLocaleString('en-AU', { timeZone: 'Australia/Melbourne', hour: 'numeric', hourCycle: 'h23' }))
await step('the job builds it as a draft', async () => { if (hour < 5) throw new Error('it is before 5 am at the venue, so the job rightly waits: run this later'); const j = await job(), a = await auto(); console.log('    ', JSON.stringify(j), '|', a.last?.said); const r = (await rows('pos_rosters', '&week_start=eq.' + next))[0]; if (!r || r.published || !r.shifts.length) throw new Error('no draft for ' + next) })
await go('/dashboard/staff')
await step('today: it says a roster is waiting', async () => { const more = btn(/^Show \d+ more/); await see(/Needs you/); if (await more.count()) await more.click(); await see(/Aria built the roster/); await p.getByText(/Aria built the roster/).first().scrollIntoViewIfNeeded(); await wide() })
await go('/dashboard/staff/roster?week=' + next)
await step('roster: the top of the page, short', async () => { await see(/Your staff can.t see this week yet/); await p.evaluate(() => scrollTo(0, 0)); await wide() })
await step('roster: Aria built it, and why there are gaps', async () => { await see(/Aria built this week by itself/); if (await p.getByText(/^Add shift/).count()) throw new Error('add form'); const w = btn('See why'); if (await w.count()) await w.click(); await p.locator('[aria-label="What Aria built"]').scrollIntoViewIfNeeded() })
await step('roster: a shift says why it is there', async () => { await choices(); if (await btn('See the grid').count()) await tap('See the grid'); await p.locator('[aria-label^="Take "]').first().locator('xpath=..').click(); await p.locator('[data-why]').waitFor(); if (!(await p.getByText(/^Edit shift/).count())) throw new Error('not the edit form'); console.log('    ', await p.locator('[data-why]').innerText()) })
// Staff: the first person's own shifts, published this week, marked as Aria's.
const me = (await rows('staff_members', '&portal_enabled=eq.true'))[0]
const r0 = await week(), me2 = r0.shifts.map(s => (s.start_time.slice(0, 10) >= today && s.staff_member_id === me.id ? { ...s, staff_member_id: me.id, ai_generated: true, why: 'Costs least of the 4 people free.' } : s)); await patch('pos_rosters', 'id=eq.' + r0.id, { shifts: me2 })
await go('/staff/portal/schedule')
await step('staff: the shift says Aria drafted it, and nothing about why', async () => { await see(/Aria, the roster software, drafted this/); if (/Costs least/.test(await p.content())) throw new Error('the reason reached staff'); await wide() })
await step('staff: ask someone about it starts a message', async () => { await p.getByText('Ask someone about it').first().click(); await see('New chat'); await p.locator('[role=dialog] button').nth(1).click(); await p.waitForTimeout(1500); const v = await p.locator('textarea, input').evaluateAll(e => e.map(x => x.value).join('|')); if (!/About my shift on/.test(v)) throw new Error('message not started: ' + v) })
await b.close(); console.log(bad ? `${bad} FAILED` : 'ALL OK'); process.exit(bad ? 1 : 0)
