// TEAM-5 — shift tools, repeating weeks and time off from the roster, against the pretend database.
//   node scripts/phone-pass/team5d-flow.mjs --part phone|wide --out <dir>   (scripts/phone-pass/start.sh must be running; same helpers as team2-flow.mjs)
import { mkdirSync } from 'node:fs'
import chromiumPack from '@sparticuz/chromium'
import { chromium } from 'playwright-core'
const opt = (k, d) => { const i = process.argv.indexOf('--' + k); return i < 0 ? d : process.argv[i + 1] }
const part = opt('part', 'phone'), out = opt('out', '/tmp/team5d-flow'), BASE = opt('base', 'http://127.0.0.1:3199'), FAKE = opt('fake', 'http://127.0.0.1:54399')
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

const DRAFT = day(W, 7), wk = async w => (await rows('pos_rosters', '&week_start=eq.' + w))[0], live = async w => ((await wk(w))?.shifts ?? []).filter(x => x.start_time)
const zoom = z => p.getByRole('radio', { name: z, exact: true }).click(), sheet = () => p.locator('[role=dialog]').last(), inSheet = (t, k = 0) => sheet().getByRole('button', { name: t }).nth(k).click()
const load = async w => { await go('/dashboard/staff/roster?week=' + w); await p.locator('[aria-label="Schedule"]').waitFor({ timeout: 120000 }); await zoom('Week'); await p.locator('[data-shift]').first().waitFor() }
const openShift = async id => { const l = p.locator(`[data-shift="${id}"]`).first(); await l.scrollIntoViewIfNeeded(); await l.click(); await sheet().waitFor() }
const save = async () => { await tap('Save draft'); await see(/Roster saved as draft|^Saved\./) }
const fits = async () => { const r = await sheet().evaluate(e => ({ over: e.scrollWidth - e.clientWidth, low: [...e.querySelectorAll('button')].filter(x => x.offsetParent && x.getBoundingClientRect().height < 43.5).map(x => x.innerText) })); if (r.over > 1) throw new Error(`the sheet is ${r.over}px too wide`); if (r.low.length) throw new Error('small buttons: ' + r.low.join(', ')) }
await open()
const draft = await live(DRAFT), a = draft[0], other = draft.find(x => x.staff_member_id !== a.staff_member_id)
await load(DRAFT)
await step('a shift opens with every tool', async () => { await openShift(a.id); for (const t of ['Give it to someone', 'Swap', 'Copy or repeat', 'Parts and break', 'Add a comment', 'Lock it', 'Mark absent', 'Move to open shifts', 'Edit everything', 'Take it off']) await sheet().getByRole('button', { name: t }).waitFor(); await fits(); await wide() })
await step('parts: a break with a time, and work in two', async () => { await inSheet('Parts and break'); const add = sheet().getByRole('button', { name: /Give the break a time|Add a 30 minute break/ }); if (await add.count()) await add.click(); await inSheet(/^Split/); await fits() })
await step('parts: kept, and saved', async () => { await inSheet('Keep these parts'); await see(/parts are on your draft/); await save(); const x = (await live(DRAFT)).find(y => y.id === a.id); if (!(x.break_minutes > 0) || !x.break_at) throw new Error('no break time: ' + JSON.stringify(x)) })
await step('a comment and a lock', async () => { await openShift(a.id); await inSheet('Add a comment'); await sheet().locator('textarea').fill('Bring the keys'); await inSheet('Keep the comment'); await openShift(a.id); await inSheet('Lock it'); await save(); const x = (await live(DRAFT)).find(y => y.id === a.id); if (x.notes !== 'Bring the keys' || !x.locked) throw new Error('not saved') })
await step('a locked shift only unlocks', async () => { await openShift(a.id); await sheet().getByRole('button', { name: 'Unlock it' }).waitFor(); if (await sheet().getByRole('button', { name: 'Take it off' }).count()) throw new Error('it can still be taken off') })
await step('unlock', async () => { await inSheet('Unlock it'); await save(); if ((await live(DRAFT)).find(y => y.id === a.id).locked) throw new Error('still locked') })
await step('copy: pick days on four weeks', async () => { await openShift(a.id); await inSheet('Copy or repeat'); await inSheet(/^Every .* for 3 weeks/); await sheet().getByRole('button', { name: /^Copy to 3 days/ }).waitFor(); await fits() })
await step('copy: they land on later drafts', async () => { await inSheet(/^Copy to 3 days/); await see(/copies on later drafts/); const x = await live(day(DRAFT, 7)); if (!x.some(y => y.staff_member_id === a.staff_member_id)) throw new Error('nothing there') })
await step('swap: says who takes what', async () => { await load(DRAFT); await openShift(a.id); await inSheet('Swap'); await sheet().locator('button', { hasText: other.staff_name }).first().click(); await see(/takes .* takes/s); await fits() })
await step('swap: on the draft', async () => { await inSheet(/^Swap them/); await see(/Swapped on your draft/); await save(); const x = (await live(DRAFT)).find(y => y.id === a.id); if (x.staff_member_id === a.staff_member_id) throw new Error('same person') })
await step('move to open shifts', async () => { const before = (await rows('staff_shifts', '&status=eq.open')).length; await openShift(a.id); yes(); await inSheet('Move to open shifts'); await see(/It is an open shift now/); if ((await rows('staff_shifts', '&status=eq.open')).length !== before + 1 || (await live(DRAFT)).some(y => y.id === a.id)) throw new Error('not moved') })
const now2 = (await live(W)).filter(x => x.start_time.slice(0, 10) >= today), gone1 = now2[0]
await load(W)
await step('absent: whole or part, and an open shift', async () => { await openShift(gone1.id); await inSheet('Mark absent'); await inSheet('Part of it'); await see('Away from'); await fits(); await inSheet('Whole shift'); await sheet().getByRole('switch', { name: /Make an open shift/ }).check() })
await step('absent: the week stays out, the shift stands empty', async () => { await inSheet(/^Mark absent/); await see(/is marked absent/); const x = (await live(W)).find(y => y.id === gone1.id); if (!x.absent || !(await wk(W)).published) throw new Error('not marked, or the week went back to a draft'); await p.locator(`[data-shift="${gone1.id}"]`, { hasText: 'Absent' }).first().waitFor() })
await step('absent: cover or undo', async () => { await openShift(gone1.id); await sheet().getByRole('button', { name: 'Find cover' }).waitFor(); await fits() })
await step('absent: undone', async () => { await inSheet(/undo absent/i); await see(/back on this shift/); if ((await live(W)).find(y => y.id === gone1.id).absent) throw new Error('still absent') })
await step('time off from the roster', async () => { await zoom('Day'); await p.locator('button', { hasText: gone1.staff_name }).first().click(); await inSheet('Time off'); await sheet().locator('input[type=date]').first().fill(gone1.start_time.slice(0, 10)); await see(/Left empty this week/); await fits() })
await step('time off: one leave record, and the shift needs someone', async () => { await inSheet(/^Put time off on|^Save my changes and put/); await see(/Time off is on for/); const l = (await rows('staff_leave')).filter(x => x.staff_id === gone1.staff_member_id && x.start_date === gone1.start_time.slice(0, 10) && x.status === 'approved'); if (l.length !== 1) throw new Error(l.length + ' leave rows'); if ((await live(W)).find(y => y.id === gone1.id).absent?.reason !== 'On leave') throw new Error('the shift is not marked') })
await step('repeating weeks: from this week', async () => { await load(DRAFT); await zoom('Day'); await p.locator('button', { hasText: other.staff_name }).first().click(); await inSheet(/Repeat their weeks|Repeating weeks/); await inSheet(/shifts from this week/); await sheet().locator('[data-pattern-shift]').first().waitFor(); const sw = sheet().getByRole('switch', { name: /patterns filled by itself/ }); if (await sw.isChecked()) throw new Error('it is on already'); await fits() })
await step('repeating weeks: what was filled, and what was not', async () => { await inSheet(/^Save and fill/); await see(/pattern is saved/); await fits() })
await step('repeating weeks: on the drafts', async () => { await inSheet('Done'); const all = (await Promise.all([7, 14, 21].map(k => live(day(DRAFT, k))))).flat().filter(x => x.pattern && x.staff_member_id === other.staff_member_id); if (!all.length) throw new Error('no pattern shifts'); const fill = await fetch(BASE + '/api/cron/roster-patterns', { headers: { authorization: 'Bearer stub' } }).then(r => r.json()); if (fill.people !== 0) throw new Error('it filled by itself while off') })
await step('who changed it', async () => { await choices(); await tap('Who changed it'); await see('Who changed this week'); await sheet().locator('li', { hasText: /added, |given .* shift|break now at|comment changed|locked/ }).first().waitFor(); if (/undefined|null|NaN/.test(await sheet().innerText())) throw new Error('a gap in the words'); await fits() })
await b.close(); console.log(bad ? `${bad} FAILED` : 'ALL OK'); process.exit(bad ? 1 : 0)
