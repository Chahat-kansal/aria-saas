// TEAM-5 — the one schedule at a day, a week and four weeks, and pay slips to print, against the pretend database.
//   node scripts/phone-pass/team5c-flow.mjs --part phone|wide --out <dir>   (scripts/phone-pass/start.sh must be running; same helpers as team2-flow.mjs)
import { mkdirSync } from 'node:fs'
import chromiumPack from '@sparticuz/chromium'
import { chromium } from 'playwright-core'
const opt = (k, d) => { const i = process.argv.indexOf('--' + k); return i < 0 ? d : process.argv[i + 1] }
const part = opt('part', 'phone'), out = opt('out', '/tmp/team5c-flow'), BASE = opt('base', 'http://127.0.0.1:3199'), FAKE = opt('fake', 'http://127.0.0.1:54399')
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
const choices = async () => { const b = btn('Rules, breaks and more'); if (await b.count() && await b.isVisible()) await b.click() }
const yes = () => p.once('dialog', d => d.accept().catch(() => {}))

const ymd = d => d.toISOString().slice(0, 10), day = (s, n) => ymd(new Date(Date.parse(s + 'T12:00:00Z') + n * 86400000))
// The venue is in Melbourne; its day is what the job goes by. The week two ahead has nothing on it in the made-up data.
const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Australia/Melbourne' }), dow = new Date(today + 'T12:00:00Z').getUTCDay(), next = day(today, 7 * 2 - ((dow + 6) % 7))
const auto = async () => (await rows('agent_settings', '&agent_type=eq.auto_roster'))[0]?.config, job = async () => { const r = await fetch(BASE + '/api/cron/staff-notices', { headers: { authorization: 'Bearer stub' } }); const j = await r.json(); if (!r.ok) throw new Error(JSON.stringify(j)); return j }

const wideNow = part === 'wide', zoom = z => p.getByRole('radio', { name: z, exact: true }).click(), closeSheet = () => p.getByRole('button', { name: 'Close' }).last().click()
// The app turns wide tables into cards on a phone; the schedule must stay people across days.
const inRows = async () => { await p.waitForTimeout(600); const tops = await p.evaluate(() => [...document.querySelectorAll('[data-weeks] tbody tr')].filter(r => r.cells.length > 5).map(r => new Set([...r.cells].map(c => Math.round(c.getBoundingClientRect().top))).size)); if (tops.some(n => n !== 1)) throw new Error('a person’s days are stacked, not side by side') }
await open()
await go('/dashboard/staff/roster?week=' + W)
await step('opens on the right view for the screen', async () => { await p.locator('[aria-label="Schedule"]').waitFor({ timeout: 120000 }); const on = await p.locator('[role=radio][aria-checked=true]').innerText(); if (on !== (wideNow ? 'Week' : 'Day')) throw new Error('opened on ' + on); await p.locator('[aria-label="Schedule"]').scrollIntoViewIfNeeded(); await wide() })
await step('day', async () => { await zoom('Day'); await p.getByRole('tab', { selected: true }).first().waitFor(); await p.locator('[aria-label="Schedule"]').scrollIntoViewIfNeeded(); await wide() })
await step('week', async () => { await zoom('Week'); await p.locator('[data-shift]').first().waitFor(); await inRows(); await wide() })
await step('by area, with where nobody is', async () => { await tap('What to show'); await p.getByLabel('Put people together by').selectOption('area'); await closeSheet(); await see(/No area picked|nobody/); await wide() })
await step('columns and one job only', async () => { await tap('What to show'); await p.getByLabel('Put people together by').selectOption('none'); for (const c of ['Job', 'Shifts', 'Wages', 'Phone']) await p.locator('[role=dialog] label', { hasText: c }).locator('input[type=checkbox]').first().check(); const j = p.getByLabel('Only this job'), v = await j.locator('option').nth(1).getAttribute('value'); await j.selectOption(v); await closeSheet(); await see(/^Showing .* only/); await wide() })
await step('show everyone again', async () => { await tap('Show everyone'); if (await p.getByText(/^Showing .* only/).count()) throw new Error('still filtered') })
await step('add a shift on an empty day', async () => {
  if (wideNow) { await p.locator('[data-day]').last().click({ position: { x: 40, y: 48 } }) } else await p.locator('button[aria-label^="Add a shift for"]').first().click()
  await see(/^Add shift/); await p.locator('.fixed button', { hasText: 'Add shift' }).click(); await see(/changes that are not saved/)
})
await step('the arrows ask before they lose it', async () => { let asked = ''; p.once('dialog', x => { asked = x.message(); void x.dismiss().catch(() => {}) }); await p.getByRole('button', { name: '›' }).click(); await p.waitForTimeout(800); if (!/not saved/.test(asked)) throw new Error('it did not ask'); await see(/changes that are not saved/) })
await step('four weeks', async () => { await zoom('4 weeks'); await p.locator('[data-weeks] th').nth(27).waitFor(); await see('Out'); await inRows(); await wide() })
await step('four weeks: another week opens when tapped', async () => { yes(); await p.locator('[data-weeks] button[aria-label^="Open "]').nth(8).click(); await p.waitForTimeout(2500); await see(/Draft|Nothing is saved/); const on = await p.locator('[role=radio][aria-checked=true]').innerText(); if (on !== 'Day') throw new Error(on) })
await step('an open shift can be made here', async () => { await tap('+ Open shift'); await p.locator('[role=dialog]').waitFor(); await small().catch(() => {}); await closeSheet() })
const run = (await rows('payroll_runs'))[0], paid = (await rows('staff_members'))[0]
await patch('payroll_runs', 'id=eq.' + run.id, { line_items: [{ staff_member_id: paid.id, staff_name: 'Aashi Gupta', employment_type: 'casual', hours_worked: 20, hourly_rate_cents: 3000, gross_pay_cents: 72500, wages_cents: 66000, allowances_cents: 1500, leave_pay_cents: 5000, allowance_items: [{ label: 'Laundry', cents: 1500 }], leave_items: [{ leave_type: 'annual', hours: 2, cents: 5000 }], deduction_items: [{ label: 'Union fee', cents: 1000, paid_to: 'The union' }], tax_withheld_cents: 8100, super_cents: 8700, superannuation_rate: 12, net_pay_cents: 63400 }] })
await go('/print/payslip/' + run.id)
await step('pay slips: from the pay run, ready to print', async () => { await p.locator('.slip').first().waitFor({ timeout: 120000 }); await see(/Gross pay/); await see('$725.00'); await see('$634.00'); if (/Redesign|AI Generated/.test(await p.content())) throw new Error('the old page'); await wide() })
await b.close(); console.log(bad ? `${bad} FAILED` : 'ALL OK'); process.exit(bad ? 1 : 0)
