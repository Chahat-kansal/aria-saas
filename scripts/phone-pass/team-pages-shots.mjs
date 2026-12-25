// Pictures of every Team page on the 35-person pretend shop, at 1366x768 and 384x832, with real data on the screen: each picture waits for the
// words named beside it and for "Loading" to be gone, and says so when they never came. Needs a running app and SHOP=big (team-bars/lib.mjs).
//   node scripts/phone-pass/team-pages-shots.mjs --out <dir> [--base …] [--fake …] [--size laptop|phone]
import { mkdirSync, writeFileSync } from 'node:fs'
import { addDays, browser, database, SIZES, sel, person } from '../team-bars/lib.mjs'
const opt = (k, d) => { const i = process.argv.indexOf('--' + k); return i < 0 ? d : process.argv[i + 1] }
const out = opt('out', '/tmp/team-pages'), BASE = opt('base', 'http://127.0.0.1:3199'), FAKE = opt('fake', 'http://127.0.0.1:54399'), only = opt('size', '')
mkdirSync(out, { recursive: true })
const db = database(FAKE); await db.reset()
const key = await db.shop(); if (key.shop !== 'big') { console.log('Start the harness with SHOP=big.'); process.exit(2) }
const staff = await db.rows('staff_members', '&status=eq.active'), W = key.week_start, L = key.last_week_start, mei = person(staff, 'Mei'), zara = person(staff, 'Zara'), session = await db.session(), notes = []

for (const size of Object.keys(SIZES).filter(s => !only || s === only)) {
  const w = await browser(BASE, FAKE, size, session), p = w.p, phone = size === 'phone', dim = `${SIZES[size].width}x${SIZES[size].height}`; let errors = []
  p.on('pageerror', e => errors.push(String(e.message).split('\n')[0].slice(0, 160)))
  const settle = async words => {
    const ok = await p.waitForFunction(w => { const t = (document.querySelector('main') ?? document.body).innerText; return w.every(x => t.includes(x)) && !/Loading|Getting |Reading the week/.test(t) }, words, { timeout: 25000, polling: 250 }).then(() => true, () => false)
    await p.evaluate(() => [...document.querySelectorAll('button')].find(b => b.innerText.trim() === 'Dismiss for today')?.click()).catch(() => {}); await p.waitForTimeout(1200); return ok
  }
  const snap = async (name, ok, what = '') => {
    await p.screenshot({ path: `${out}/${name}-${dim}.png` })
    const f = await p.evaluate(() => { const t = (document.querySelector('main') ?? document.body).innerText; return { wide: document.documentElement.scrollWidth - innerWidth, odd: [...new Set(t.match(/\bundefined\b|\bNaN\b|\[object Object\]|\[[A-Z_]{4,}[:\]]/g) ?? [])], words: t.replace(/\s+/g, ' ').trim().slice(0, 110) } })
    const line = `${ok ? 'ok ' : 'BAD'} ${name}-${dim}${ok ? '' : ` (${what || 'the expected words never came'}; it shows "${f.words}")`}${f.wide > 1 ? `; ${f.wide}px wider than the screen` : ''}${f.odd.length ? `; odd words: ${f.odd.join(', ')}` : ''}${errors.length ? `; page errors: ${[...new Set(errors)].join(' | ')}` : ''}`
    errors = []; notes.push(line); console.log(line)
  }
  const page = async (name, path, words, full = true) => { try { await w.go(path); const ok = await settle(words); await snap(name, ok, `waited for ${words.join(', ')}`); if (full) await p.screenshot({ path: `${out}/${name}-${dim}-whole.png`, fullPage: true }) } catch (e) { await snap(name, false, String(e.message).split('\n')[0].slice(0, 120)).catch(() => {}) } }
  /** Something opened on the page that is already there. */
  const then = async (name, act, words = []) => { try { await act(); await p.waitForTimeout(900); const t = await p.evaluate(() => document.body.innerText); await snap(name, words.every(x => t.includes(x)), `after opening it, no ${words.join(', ')}`) } catch (e) { await snap(name, false, String(e.message).split('\n')[0].slice(0, 120)).catch(() => {}) } }
  const roster = `/dashboard/staff/roster?week=${W}`, id = n => p.locator(sel(n)).first(), esc = async () => { await p.keyboard.press('Escape'); await p.waitForTimeout(400) }, chip = () => p.locator(sel('roster-person-row')).locator(sel('shift-chip')).first()
  const menu = async (target, action) => { if (phone) { const b = await target.boundingBox(), c = await w.c.newCDPSession(p), at = [{ x: b.x + b.width / 2, y: b.y + b.height / 2 }]; await c.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at }); await p.waitForTimeout(700); await c.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }) } else await target.click({ button: 'right' }); await p.locator(sel('roster-menu')).waitFor({ timeout: 5000 }); await p.waitForTimeout(300); if (action) await p.locator(sel('roster-menu-item', { action })).first().click() }

  await page('01-roster', roster, ['Al Reyes'], false)
  await then('02-roster-shift-menu', () => menu(chip()), ['Edit', 'Find cover']); await esc()
  await then('03-roster-shift-panel', () => menu(chip(), 'edit'), ['Done']); await id('shift-panel-done').click({ timeout: 3000 }).catch(() => {}); await esc()
  await then('04-roster-leave-sheet', () => menu(id('roster-person-name'), 'leave'), ['Leave for']); await esc()
  await then('05-roster-repeating-sheet', () => menu(id('roster-person-name'), 'repeating'), ['repeating weeks']); await esc()
  await then('06-roster-columns-sheet', async () => { if (phone && !(await id('roster-columns').isVisible())) await p.locator('[aria-label="More"], [title="More"]').first().click(); await id('roster-columns').click() }); await esc()
  // On a phone there is no strip: the same cards are further down the page.
  if (phone) await then('07-roster-cards-below', () => p.evaluate(() => { const m = [...document.querySelectorAll('*')].filter(e => e.scrollHeight > e.clientHeight + 200 && /auto|scroll/.test(getComputedStyle(e).overflowY))[0] ?? document.scrollingElement; m.scrollTop = m.scrollHeight }))
  else for (const [i, tab] of ['problems', 'who-can-come', 'hours-wages', 'shape'].entries()) await then(`0${7}${'abcd'[i]}-roster-drawer-${tab}`, () => p.locator(sel('roster-drawer-tab', { tab })).first().click())
  for (const [name, view, wait] of [['08-roster-by-area', 'area', []], ['09-roster-day', 'day', []], ['10-roster-four-weeks', 'weeks', []]]) { await page(name + '-start', roster, ['Al Reyes'], false); notes.pop(); await then(name, async () => { const b = p.locator(sel('roster-view', { view })).first(); if (!(await b.isVisible())) await p.locator('[aria-label="More"], [title="More"]').first().click(); await b.click(); await p.waitForTimeout(1500) }, wait) }
  await p.evaluate(() => { localStorage.clear(); localStorage.setItem('aria.roster.look', JSON.stringify({ look: 'dark', roomy: false })) })
  await page('11-roster-dark', roster, ['Al Reyes'], false)
  await page('12-timesheets-in-dark', '/dashboard/staff/timesheets?week=' + L, ['Zara Haddad'], false)
  await p.evaluate(() => localStorage.clear())
  await page('13-today', '/dashboard/staff', ['Al Reyes'])
  await then('14-requests', () => id('requests-open').click(), []); await esc()
  await page('15-timesheets', '/dashboard/staff/timesheets?week=' + L, ['Zara Haddad'])
  await then('16-timesheets-fix', () => p.locator(sel('exceptions-row', { 'staff-id': zara.id })).locator(sel('exception-fix')).first().click(), ['Why'])
  await page('17-timecard', `/dashboard/staff/timecard?staff=${mei.id}&week=${L}`, ['Mei Tanaka'])
  await page('18-leave', '/dashboard/staff/leave', ['Anneliese'])
  await page('19-people', '/dashboard/staff/people', ['Al Reyes'])
  await page('20-person', `/dashboard/staff/${mei.id}`, ['Mei Tanaka'])
  await then('21-person-edit', () => p.getByRole('button', { name: 'Edit', exact: true }).first().click())
  // Pay with a run in it: one is made over a fortnight already approved, through the app's own route.
  await w.go('/dashboard/staff/payroll'); await p.waitForTimeout(1500)
  const run = await p.evaluate(async ([a, b]) => (await (await fetch('/api/staff/payroll', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ period_start: a, period_end: b }) })).json().catch(() => ({}))).run_id ?? null, [addDays(L, -14), addDays(L, -1)]), runs = run ?? (await db.rows('payroll_runs'))[0]?.id
  await page('22-pay', '/dashboard/staff/payroll', ['$'])
  await page('23-pay-run', `/dashboard/staff/payroll/${runs}`, ['Mei Tanaka'])
  await page('24-reports', '/dashboard/staff/reports', ['Weekly roster'])
  await page('25-sales-plan', '/dashboard/staff/plan?week=' + W, ['Mon'])
  await page('26-staff-phone-home', '/staff/portal', ['Tamsin'], false)
  await page('27-staff-phone-shifts', '/staff/portal/schedule', ['shift'], false)
  await w.close()
}
writeFileSync(`${out}/notes.txt`, notes.join('\n') + '\n')
console.log(`${notes.filter(n => n.startsWith('BAD')).length} of ${notes.length} pictures did not show what they should`)
