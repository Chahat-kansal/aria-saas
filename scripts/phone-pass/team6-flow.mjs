// TEAM-6 — drawing and working a shift by hand, with a real mouse and real touches, against the pretend database. --film <dir> keeps the frames.
//   node scripts/phone-pass/team6-flow.mjs --part phone|wide --out <dir>   (scripts/phone-pass/start.sh must be running; same helpers as team2-flow.mjs)
import { mkdirSync } from 'node:fs'
import chromiumPack from '@sparticuz/chromium'
import { chromium } from 'playwright-core'
const opt = (k, d) => { const i = process.argv.indexOf('--' + k); return i < 0 ? d : process.argv[i + 1] }
const part = opt('part', 'phone'), out = opt('out', '/tmp/team6-flow'), BASE = opt('base', 'http://127.0.0.1:3199'), FAKE = opt('fake', 'http://127.0.0.1:54399')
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
async function open(viewport = part === 'wide' ? { width: Number(opt('w', 1366)), height: Number(opt('h', 768)) } : { width: 384, height: 832 }, bypassCSP = true) {
  await b?.close().catch(() => {})
  b = await chromium.launch({ executablePath: await chromiumPack.executablePath(), args: chromiumPack.args.filter(a => !/disable-web-security|single-process|no-zygote/.test(a)), headless: true })
  c = await b.newContext({ viewport, deviceScaleFactor: 1.5, ...(part === 'wide' ? {} : { hasTouch: true, isMobile: true }), timezoneId: 'Australia/Perth', locale: 'en-AU', reducedMotion: 'reduce', serviceWorkers: 'block', bypassCSP, permissions: ['geolocation'], geolocation: { latitude: -37.8136, longitude: 144.9631, accuracy: 10 } })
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

const film = opt('film', ''), DRAFT = day(W, 7), wk = async w => (await rows('pos_rosters', '&week_start=eq.' + w))[0], live = async w => ((await wk(w))?.shifts ?? []).filter(x => x.start_time), phone = part === 'phone'
const pause = ms => p.waitForTimeout(ms)
// ── A hand: the mouse, or one finger through the browser's own touch input. A dot shows where it is. ──
let cdp, frames = [], filming = false
const dot = (x, y, down) => p.evaluate(([x, y, down]) => { let d = document.getElementById('hand'); if (!d) { d = document.createElement('div'); d.id = 'hand'; d.style.cssText = 'position:fixed;left:0;top:0;width:26px;height:26px;margin:-13px 0 0 -13px;border-radius:99px;border:2px solid #fff;z-index:99999;pointer-events:none;box-shadow:0 0 6px #000'; document.body.append(d) } d.style.transform = `translate(${x}px,${y}px) scale(${down ? .8 : 1})`; d.style.background = down ? 'rgba(255,255,255,.6)' : 'rgba(255,255,255,.18)' }, [x, y, down]).catch(() => {})
const hand = {
  async down(x, y) { await dot(x, y, true); if (phone) await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] }); else { await p.mouse.move(x, y); await p.mouse.down() } },
  async move(x, y) { if (phone) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y }] }); else await p.mouse.move(x, y); await dot(x, y, true) },
  async up(x, y) { if (phone) await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); else await p.mouse.up(); await dot(x, y, false) },
}
const drag = async (x0, y0, x1, y1, { hold = 0, steps = 26, stay = 250 } = {}) => { await dot(x0, y0, false); await pause(120); await hand.down(x0, y0); if (hold) await pause(hold); for (let i = 1; i <= steps; i++) { await hand.move(x0 + (x1 - x0) * i / steps, y0 + (y1 - y0) * i / steps); await pause(14) } await pause(stay); await hand.up(x1, y1); await pause(350) }
const press = async (x, y) => { await dot(x, y, false); await pause(80); if (phone) { await hand.down(x, y); await pause(50); await hand.up(x, y) } else { await dot(x, y, true); await p.mouse.click(x, y); await dot(x, y, false) } await pause(350) }
const mid = async l => { const b = await l.boundingBox(); if (!b) throw new Error('not on the screen: ' + l); return { x: b.x + b.width / 2, y: b.y + b.height / 2, b } }
const start = async () => { if (!film) return; mkdirSync(film, { recursive: true }); frames = []; filming = true; cdp.on('Page.screencastFrame', async f => { if (filming) frames.push({ t: f.metadata.timestamp, d: f.data }); await cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {}) }); await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 82, maxWidth: phone ? 768 : 1366, maxHeight: phone ? 1664 : 900 }) }
const cutFilm = async () => { if (!film) return; filming = false; await cdp.send('Page.stopScreencast').catch(() => {}); const { writeFileSync } = await import('node:fs'); let list = ''; frames.forEach((f, i) => { const n = `${film}/${part}-${String(i).padStart(5, '0')}.jpg`; writeFileSync(n, Buffer.from(f.d, 'base64')); const next = frames[i + 1]; list += `file '${n}'\nduration ${Math.min(1.2, next ? Math.max(.01, next.t - f.t) : .8).toFixed(3)}\n` }); writeFileSync(`${film}/${part}.txt`, list) }
const panel = () => p.locator('[data-shift-panel]'), handle = t => panel().locator(`[data-end="${t}"]`), said = () => panel().locator('[data-live]').innerText(), bar = () => panel().locator('[data-bar]'), track = () => panel().locator('[data-track]')
const onDraft = async () => (await p.locator('[data-shift]').evaluateAll(e => e.map(x => x.getAttribute('aria-label'))))
const lane = async (row, d) => p.locator('[data-person]').nth(row).locator(d ? `[data-day="${d}"]` : '[data-day]').first()
const done = async () => { await panel().getByRole('button', { name: 'Done' }).click(); await panel().waitFor({ state: 'detached' }) }
const fits = async () => { const r = await panel().evaluate(e => ({ over: e.scrollWidth - e.clientWidth, low: [...e.querySelectorAll('button,select,input,[role=slider]')].filter(x => x.offsetParent && !x.matches('[data-bar]')).map(x => ({ t: x.innerText || x.getAttribute('aria-label'), r: x.getBoundingClientRect() })).filter(x => x.r.height < 43.5 || x.r.width < 43.5).map(x => `${x.t} ${Math.round(x.r.width)}x${Math.round(x.r.height)}`) })); if (r.over > 1) throw new Error(`the panel is ${r.over}px too wide`); if (r.low.length) throw new Error('small: ' + r.low.join(', ')) }
await open(); cdp = await c.newCDPSession(p)
await go('/dashboard/staff/roster?week=' + DRAFT); for (let i = 0; i < 6 && !(await p.locator('[aria-label="Schedule"]').waitFor({ timeout: 60000 }).then(() => 1, () => 0)); i++) await go('/dashboard/staff/roster?week=' + DRAFT); await p.getByRole('radio', { name: 'Day', exact: true }).click(); await p.locator('[data-person]').first().waitFor(); await pause(1500)
const people = await p.locator('[data-person]').count(); let empty = -1; for (let i = 0; i < people; i++) if (!(await p.locator('[data-person]').nth(i).locator('[data-shift]').count())) { empty = i; break }
await (await lane(empty)).evaluate(e => e.scrollIntoView({ block: 'center' })); await pause(400); await start()
const draft0 = (await live(DRAFT)).length; let was = (await onDraft()).length
await step('draw a shift on an empty row: one move, and it is there', async () => { const { b } = await mid(await lane(empty)); await drag(b.x + b.width * .22, b.y + b.height / 2, b.x + b.width * .7, b.y + b.height / 2, { hold: phone ? 420 : 0 }); await panel().waitFor(); if ((await onDraft()).length !== was + 1) throw new Error('it is not on the row'); await fits(); await wide() })
await step('the finish: dragged, with the time under the finger', async () => { const h = await mid(handle('Finish')), t0 = await said(); await hand.down(h.x, h.y); const w = (await track().boundingBox()).width; for (let i = 1; i <= 20; i++) { await hand.move(h.x - w * .12 * i / 20, h.y); await pause(16) } await p.locator('[data-bubble]').waitFor(); await shot('while-dragging'); await hand.up(h.x - w * .12, h.y); await pause(500); if ((await said()) === t0) throw new Error('the hours did not change') })
await step('the break: moved, then made longer by its edge', async () => { const k = await mid(panel().locator('[data-break]').first()), w = (await track().boundingBox()).width; await drag(k.x, k.y, k.x - w * .1, k.y); const e = await mid(panel().locator('[data-edge]').nth(1)); await drag(e.x, e.y, e.x + w * .06, e.y); if (!/min break/.test(await said())) throw new Error(await said()) })
await step('the whole shift: moved along the day', async () => { const b = await bar().boundingBox(), w = (await track().boundingBox()).width, a = await panel().getByLabel('Start time').inputValue(); const e2 = await mid(panel().locator('[data-edge]').nth(1)), gx = (e2.x + b.x + b.width) / 2 - 8; await drag(gx, b.y + b.height / 2, gx + w * .1, b.y + b.height / 2); if ((await panel().getByLabel('Start time').inputValue()) === a) throw new Error('it did not move') })
await step('a tap on the bar: split it there', async () => { const b = await bar().boundingBox(); await press(b.x + b.width * .84, b.y + b.height / 2); await panel().locator('[data-part]').waitFor(); await panel().locator('[data-split]').click(); if ((await panel().locator('[data-edge]').count()) < 3) throw new Error('it did not split'); await fits() })
await step('undo, several steps, and redo', async () => { const b0 = await said(); for (let i = 0; i < 2; i++) { if (phone) await panel().getByRole('button', { name: 'Undo' }).click(); else await p.keyboard.press('Control+z'); await pause(200) } if ((await said()) === b0) throw new Error('nothing went back'); if (!phone) { await p.keyboard.press('Control+Shift+Z'); await pause(200) } })
await step('the same shift on another day, one tap', async () => { const n0 = (await rows('pos_rosters')).length, g = panel().getByRole('group', { name: 'The same shift on other days' }).getByRole('button').filter({ hasNot: p.locator('[disabled]') }); const free = g.locator('xpath=self::*[@aria-pressed="false" and not(@disabled)]').first(); await free.scrollIntoViewIfNeeded(); await free.click(); await pause(250); if (!(await g.locator('xpath=self::*[@aria-pressed="true"]').count())) throw new Error('not on'); void n0 })
await done().catch(() => {})
await step('a tap on an hour: the usual length from there', async () => { was = (await onDraft()).length; const { b } = await mid(await lane(empty + 1)); await press(b.x + b.width * .3, b.y + b.height / 2); await panel().waitFor(); if ((await onDraft()).length !== was + 1) throw new Error('nothing was added'); if (!phone) { const cut = await p.locator('[data-line-box]').evaluate(e => e.scrollLeft || e.scrollWidth - e.clientWidth > 2); if (cut) throw new Error('the day is cut off beside the panel') } })
await step('keyboard only: the start, the finish, a typed time', async () => { const a = panel().getByLabel('Start time'); const v = await a.inputValue(); await handle('Start').focus(); await p.keyboard.press('ArrowLeft'); await p.keyboard.press('ArrowLeft'); await pause(150); if ((await a.inputValue()) === v) throw new Error('arrows did nothing'); const f = await panel().getByLabel('Finish time').inputValue(); await handle('Start').focus(); await p.keyboard.press('Shift+ArrowRight'); await pause(150); if ((await panel().getByLabel('Finish time').inputValue()) === f) throw new Error('Shift and arrow did nothing') })
await step('nothing is saved until you save', async () => { if ((await live(DRAFT)).length !== draft0) throw new Error('something was saved'); await done(); await see(/not saved/); await tap('Save draft'); await see(/Roster saved as draft/); if ((await live(DRAFT)).length < draft0 + 2) throw new Error('not saved') })
await cutFilm()
await step('a cell in 4 weeks: tap, then a usual shift', async () => { await p.getByRole('radio', { name: '4 weeks', exact: true }).click(); const cell = p.locator('[data-weeks] button[aria-label^="Add a shift for"]').first(); await cell.scrollIntoViewIfNeeded(); was = await p.locator('[data-shift]').count(); await cell.click(); await p.getByRole('menu').waitFor(); await shot('usual-shifts'); await p.getByRole('menu').getByRole('menuitem').first().click(); await pause(300); if ((await p.locator('[data-shift]').count()) !== was + 1) throw new Error('not placed'); if (await panel().count()) throw new Error('it opened a panel') })
await step('undone', async () => { if (phone) await tap('Undo', 0, true); else await p.keyboard.press('Control+z'); await pause(250); if ((await p.locator('[data-shift]').count()) !== was) throw new Error('still there') })
if (!phone) await step('a week: draw on another day, and it stays in sight beside the panel', async () => { await p.getByRole('radio', { name: 'Week', exact: true }).click(); await pause(500); const d3 = day(DRAFT, 6); const { b } = await mid(await lane(empty, d3)); await drag(b.x + b.width * .3, b.y + b.height / 2, b.x + b.width * .8, b.y + b.height / 2); await panel().waitFor(); await pause(400); const g = await p.locator('[data-line-box]').boundingBox(), q = (await p.locator(`[data-person] [data-day="${d3}"] [data-shift]`).first().boundingBox()); if (q.x < g.x + 168 || q.x + q.width > g.x + g.width + 1) throw new Error('out of sight'); await done() })
await step('every tool is still there', async () => { await p.getByRole('radio', { name: 'Week', exact: true }).click(); await p.locator('[data-shift]').first().click(); await panel().waitFor(); await panel().getByRole('button', { name: 'More', exact: true }).click(); for (const t of ['Give it to someone else', 'Take it off', 'Swap', 'Copy to other weeks', 'Lock it', 'Mark absent', 'Move to open shifts', 'Every week', 'Add a comment or jobs to do']) await panel().getByRole('button', { name: t }).waitFor(); await fits(); await wide() })
await b.close(); console.log(bad ? `${bad} FAILED` : 'ALL OK'); process.exit(bad ? 1 : 0)
