// TEAM-7 — what every bar check and the big-shop pictures share: the pretend database, a signed-in browser, and honest measuring.
// The harness must be running with the big shop:  SHOP=big bash scripts/phone-pass/start.sh
import chromiumPack from '@sparticuz/chromium'
import { chromium } from 'playwright-core'

export const SIZES = { laptop: { width: 1366, height: 768 }, desk: { width: 1280, height: 800 }, phone: { width: 384, height: 832 } }
const H = { apikey: 'stub', authorization: 'Bearer stub', 'content-type': 'application/json', prefer: 'return=representation,resolution=merge-duplicates' }

export function database(FAKE) {
  const ask = async (path, init) => { const r = await fetch(FAKE + path, init); if (!r.ok) throw new Error(`pretend database refused ${path}: ${(await r.text()).slice(0, 200)}`); return r.status === 204 ? null : r.json() }
  return {
    reset: () => ask('/__reset', { method: 'POST', body: '{}' }),
    shop: () => ask('/__shop'),
    session: () => ask('/__session'),
    /** The columns a table has right now; none = no such table. Tells "as production is today" from "once the drafts are applied". */
    columns: async table => (await ask('/__columns?table=' + table)).columns,
    /** Every row, in pages: the pretend database hands back 1,000 at a time, like the real one. */
    rows: async (table, q = '') => { const out = []; for (let off = 0; ; off += 1000) { const page = await ask(`/rest/v1/${table}?select=*${q}&offset=${off}&limit=1000`, { headers: H }); out.push(...page); if (page.length < 1000) return out } },
    patch: (table, q, body) => ask(`/rest/v1/${table}?${q}`, { method: 'PATCH', headers: H, body: JSON.stringify(body) }),
    del: (table, q) => ask(`/rest/v1/${table}?${q}`, { method: 'DELETE', headers: H }),
    put: (table, body, conflict = '') => ask(`/rest/v1/${table}${conflict ? '?on_conflict=' + conflict : ''}`, { method: 'POST', headers: H, body: JSON.stringify(body) }),
  }
}

/** A browser signed in as the owner, the way the phone-pass flows do it. Only the app and the pretend database can be reached. */
export async function browser(BASE, FAKE, size, session, o = {}) {
  const phone = size === 'phone'
  const b = await chromium.launch({ executablePath: await chromiumPack.executablePath(), args: chromiumPack.args.filter(a => !/disable-web-security|single-process|no-zygote/.test(a)), headless: true })
  const c = await b.newContext({ viewport: SIZES[size], deviceScaleFactor: 1, ...(phone ? { hasTouch: true, isMobile: true } : {}), timezoneId: 'Australia/Melbourne', locale: 'en-AU', reducedMotion: 'reduce', serviceWorkers: o.workers ? 'allow' : 'block', bypassCSP: true, permissions: ['geolocation'], geolocation: { latitude: -37.8136, longitude: 144.9631, accuracy: 10 } })
  await c.addCookies([{ name: 'sb-127-auth-token', value: 'base64-' + Buffer.from(JSON.stringify(session)).toString('base64url'), url: BASE }])
  if (!o.workers) await c.route('**/*', r => (/^(data|blob):/.test(r.request().url()) || r.request().url().startsWith(BASE) || r.request().url().startsWith(FAKE) ? r.continue() : r.abort()))
  const p = await c.newPage(); p.setDefaultTimeout(60000)
  // Aria's morning brief opens over the page at its own moment. Its button can lie under the round Aria button or an open panel, and a mouse click
  // on it then waits for ever and holds up everything else, so it is pressed directly.
  await p.addLocatorHandler(p.getByRole('button', { name: 'Dismiss for today' }), async x => { await x.evaluate(e => e.click()).catch(() => {}) }, { noWaitAfter: true })
  return { b, c, p, go: path => p.goto(BASE + path, { waitUntil: 'domcontentloaded', timeout: 240000 }), close: () => b.close().catch(() => {}) }
}

/**
 * People rows on the roster that are wholly in sight: inside the window, inside the scrolling grid, and not under anything pinned over it.
 * Found by the contract names; `old` = the markers of the schedule before the new grid (big-shop-shots.mjs only).
 */
export const rowsInSight = (p, old = false) => p.evaluate(([rowSel, boxSel, idAttr]) => {
  const rows = [...document.querySelectorAll(rowSel)], box = document.querySelector(boxSel)?.getBoundingClientRect() ?? { top: 0, bottom: innerHeight, left: 0 }
  const top = Math.max(0, box.top), bottom = Math.min(innerHeight, box.bottom)
  const seen = rows.filter(r => {
    const q = r.getBoundingClientRect(); if (q.height < 4 || q.top < top - .5 || q.bottom > bottom + .5) return false
    const x = Math.max(q.left, box.left) + 24, hit = y => { const e = document.elementFromPoint(x, y); return !!e && r.contains(e) }
    return hit(q.top + 3) && hit(q.bottom - 3)
  })
  return { total: rows.length, in_sight: seen.length, ids: seen.map(r => r.getAttribute(idAttr)), row_height: rows[0] ? Math.round(rows[0].getBoundingClientRect().height) : null, box_top: Math.round(top), box_bottom: Math.round(bottom) }
}, old ? ['[data-person]', '[data-line-box]', 'data-person'] : ['[data-testid="roster-person-row"]', '[data-testid="roster-grid"]', 'data-staff-id'])

/** Shifts drawn on the grid: the ones to be seen, plus the open shifts a day keeps behind its "+N" button. */
export const drawnShifts = async p => (await p.locator(sel('shift-chip')).count()) + (await p.locator(sel('roster-open-more')).evaluateAll(b => b.reduce((n, x) => n + Number(x.getAttribute('data-count')), 0)))

export const ms = n => (n < 1000 ? `${Math.round(n)} ms` : `${(n / 1000).toFixed(1)} s`)

// ── for checks written before the thing is built (names from CONTRACT.md) ──
/** The thing the check needs is not on the screen yet. The runner turns this into RED "not built: <name> not found". */
export class NotBuilt extends Error { constructor(name) { super(`not built: ${name} not found`); this.testid = name } }
export const sel = (name, a = {}) => `[data-testid="${name}"]` + Object.entries(a).map(([k, v]) => `[data-${k}="${v}"]`).join('')
/** The element by its contract name, or NotBuilt. `inside` = a locator or the page. */
export async function must(inside, name, a = {}, wait = 6000) {
  wait = Math.min(wait, 60000) // a page that has not drawn its main thing in a minute is not going to
  const l = inside.locator(sel(name, a))
  try { await l.first().waitFor({ state: 'attached', timeout: wait }) } catch { throw new NotBuilt(name + Object.entries(a).filter(([, v]) => String(v).length <= 12).map(([k, v]) => `[data-${k}="${v}"]`).join('')) } // long ids are left out of the message
  return l
}
export const count = (inside, name, a = {}) => inside.locator(sel(name, a)).count()
/** Opens the roster on a week and waits for the new grid. The old schedule drawing in its place = not built. */
export async function openRoster(w, week, view) {
  await w.go('/dashboard/staff/roster?week=' + week)
  await w.p.locator(`${sel('roster-grid')}, [data-person], [aria-label="Schedule"]`).first().waitFor({ state: 'attached', timeout: 240000 }).catch(() => {})
  await must(w.p, 'roster-grid', {}, 3000)
  if (view) await setView(w.p, view)
  await w.p.waitForTimeout(1200)
}
export async function setView(p, view) { const b = (await must(p, 'roster-view', { view })).first(); if ((await b.getAttribute('aria-pressed')) !== 'true') await b.click(); await p.locator(sel('roster-grid', { view })).first().waitFor({ timeout: 15000 }).catch(() => { throw new NotBuilt(`roster-grid[data-view="${view}"]`) }) }
/** After an edit: press the one status button if it is offering to save the draft, then wait until the roster says it is saved. */
export async function saveDraft(p) {
  const b = (await must(p, 'roster-status-button')).first()
  if ((await b.getAttribute('data-state')) === 'save-draft') await b.click()
  try { await p.locator(sel('roster-save-state', { state: 'saved' })).first().waitFor({ state: 'attached', timeout: 20000 }) } catch { throw new NotBuilt('roster-save-state[data-state="saved"]') }
  await p.waitForTimeout(400)
}
export const addDays = (d, n) => new Date(Date.parse(d + 'T12:00:00Z') + n * 86400000).toISOString().slice(0, 10)
/** A draft week put straight into the pretend database, so a check starts from shifts it knows. `shifts` = [{ who (a staff row), day, start, end, brk, area }]. */
export async function seedDraft(db, key, week, shifts) {
  const BIZ = (await db.rows('staff_members', '&limit=1'))[0].business_id, OUTLET = (await db.rows('pos_outlets', '&is_default=eq.true'))[0].id, areas = await db.rows('staff_areas')
  const made = shifts.map((s, i) => { const end = s.end <= s.start ? addDays(s.day, 1) : s.day, mins = (Date.parse(`${end}T${s.end}:00Z`) - Date.parse(`${s.day}T${s.start}:00Z`)) / 60000, a = areas[s.area ?? 0]
    return { id: `chk-${week}-${i}`, staff_member_id: s.who.id, staff_name: `${s.who.first_name} ${s.who.last_name}`, staff_color: s.who.color ?? '#2D5240', outlet_id: OUTLET, area_id: a.id, area_name: a.name, role: s.who.position, start_time: `${s.day}T${s.start}:00`, end_time: `${end}T${s.end}:00`, break_minutes: s.brk ?? 0, hours: +((mins - (s.brk ?? 0)) / 60).toFixed(2), cost_cents: 0, notes: null, ai_generated: false, confirmed_by_staff: false, status: 'scheduled' } })
  const now = new Date().toISOString()
  await db.put('pos_rosters', { business_id: BIZ, outlet_id: OUTLET, week_start: week, status: 'draft', published: false, shifts: made, total_hours: made.reduce((t, s) => t + s.hours, 0), total_cost_cents: 0, updated_at: now, created_at: now })
  return made
}
export const weekShifts = async (db, week) => ((await db.rows('pos_rosters', `&week_start=eq.${week}`))[0]?.shifts ?? []).filter(s => s && s.start_time)
export const openShifts = async db => (await db.rows('staff_shifts', '&status=eq.open')).filter(s => !s.staff_member_id)
export const venueHm = (iso, tz = 'Australia/Melbourne') => new Date(iso).toLocaleTimeString('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
export const venueYmd = (iso, tz = 'Australia/Melbourne') => new Date(iso).toLocaleDateString('en-CA', { timeZone: tz })
export const person = (staff, first) => { const p = staff.find(x => x.first_name === first); if (!p) throw new Error('no such person in the seed: ' + first); return p }

// ── timecards (bars 22 to 26) ──
export const timecardUrl = (staffId, week) => `/dashboard/staff/timecard?staff=${staffId}&week=${week}`
/** Opens one person's timecard, or NotBuilt. */
export async function openTimecard(w, staffId, week) {
  await w.go(timecardUrl(staffId, week))
  await w.p.locator(`${sel('timecard')}, main`).first().waitFor({ state: 'attached', timeout: 240000 }).catch(() => {})
  const card = (await must(w.p, 'timecard', { 'staff-id': staffId }, 20000)).first()
  await w.p.waitForTimeout(1200)
  return card
}
/** A person's stored clock records for a venue week, oldest first. */
export async function sheetsOf(db, key, staffId, week) {
  const all = await db.rows('pos_timesheets', `&staff_member_id=eq.${staffId}&order=clock_in`)
  return all.filter(s => { const d = venueYmd(s.clock_in, key.timezone); return d >= week && d <= addDays(week, 6) })
}
/** Set-up for closing a week: every OTHER person's record of that week is finished and approved in the stored data, so only one person is left to do by hand. */
export async function approveOthers(db, key, week, exceptId) {
  const all = (await db.rows('pos_timesheets', '&order=clock_in')).filter(s => { const d = venueYmd(s.clock_in, key.timezone); return d >= week && d <= addDays(week, 6) && s.staff_member_id !== exceptId })
  const at = new Date().toISOString()
  for (const s of all) if (!s.approved || !s.clock_out) { const out = s.clock_out ?? new Date(Date.parse(s.clock_in) + 6 * 3600000).toISOString(); await db.patch('pos_timesheets', `id=eq.${s.id}`, { clock_out: out, hours_worked: s.hours_worked ?? 5.5, approved: true, approved_at: at, status: 'approved' }) }
  return all.length
}
/** The whole close: the person confirms on their phone, the manager approves on the timecard, the period is closed. Returns how many clicks each step took. */
export async function closeWeek(t, w, me, week) {
  const p = w.p
  await w.go('/staff/portal/timesheets')
  await p.locator(`${sel('timecard-confirm')}, main`).first().waitFor({ state: 'attached', timeout: 240000 }).catch(() => {})
  await (await must(p, 'timecard-confirm', { week }, 15000)).first().click(); await p.waitForTimeout(1200)
  await openTimecard(w, me.id, week)
  await (await must(p, 'timecard-approve')).first().click(); await p.waitForTimeout(1200)
  await w.go('/dashboard/staff/timesheets?week=' + week)
  await (await must(p, 'period-close', {}, 60000)).first().click()
  await (await must(p, 'period-close-confirm')).first().click(); await p.waitForTimeout(1500)
}
export const appFetch = (p, method, url, body) => p.evaluate(async ([m, u, b]) => { const r = await fetch(u, { method: m, headers: { 'Content-Type': 'application/json' }, ...(b ? { body: JSON.stringify(b) } : {}) }); return { status: r.status, body: await r.json().catch(() => ({})) } }, [method, url, body ?? null])

// ── third batch ──
/** Right-click a thing, then the named item of the menu that opens: the two clicks of bar 7. */
export async function menuPick(p, target, action) { await target.click({ button: 'right' }); await openMenu(p); await (await must(p, 'roster-menu-item', { action })).first().click(); await p.waitForTimeout(400) }
/** The menu ignores a press in its first sixth of a second, so a finger still down cannot choose by accident. A hand is slower than that; so is this. */
export const openMenu = async p => { await must(p, 'roster-menu'); await p.waitForTimeout(300) }
export const bodyText = async p => (await p.evaluate(() => document.body.innerText)).replace(/\s+/g, ' ')
/** "8 am", "8:06 am", "4:06 pm" and the 24-hour form, as a pattern: the ways a time may be written in words. */
export const timeWords = hm => { const h = +hm.slice(0, 2), m = hm.slice(3), h12 = h % 12 || 12, ap = h < 12 ? 'am' : 'pm'; return new RegExp(`(\\b${h12}${m === '00' ? `(:00)?` : `[:.]${m}`}\\s?${ap}\\b|\\b0?${h}[:.]${m}\\b)`, 'i') }
/** Clicks an optional second-step button if it turns up within a moment. */
export async function maybe(p, name, wait = 1500) { const l = p.locator(sel(name)).first(); if (await l.waitFor({ timeout: wait }).then(() => true, () => false)) { await l.click(); return true } return false }
/** The instant of a venue wall-clock string 'YYYY-MM-DDTHH:MM…', daylight saving included. */
export function instantOf(naive, tz = 'Australia/Melbourne') {
  const want = Date.parse(naive.slice(0, 16) + ':00Z'), f = new Intl.DateTimeFormat('en-CA', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
  const wall = ms => { const p = Object.fromEntries(f.formatToParts(new Date(ms)).map(x => [x.type, x.value])); return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) }
  let at = want; for (let i = 0; i < 3; i++) at = want - (wall(at) - at); return at
}
