// TEAM-8 — what the 20 portal checks share. The Team checks' helpers are used as they are.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { addDays, browser, must, NotBuilt, sel, timeWords as timeWords_ } from '../team-bars/lib.mjs'
export { addDays, instantOf, maybe, ms, must, NotBuilt, person, sel, timeWords, venueHm, venueYmd, weekShifts } from '../team-bars/lib.mjs'

/** The manager is another person with their own login (the pretend sign-in server's second one). The ordinary login is staff only. */
const MANAGER = '99999999-9999-4999-8999-999999999999'
export const PAGES = { home: '/staff/portal', schedule: '/staff/portal/schedule', hours: '/staff/portal/timesheets', wallet: '/staff/portal/wallet', inbox: '/staff/portal/messages', chat: '/staff/portal/chat', more: '/staff/portal/more', details: '/staff/portal/details', ask: '/staff/portal/ask', papers: '/staff/portal/papers', recipes: '/staff/portal/recipes', leave: '/staff/portal/leave', availability: '/staff/portal/availability', certificates: '/staff/portal/documents', handbook: '/staff/portal/handbook', checkins: '/staff/portal/checkins', training: '/staff/portal/training', loyalty: '/staff/portal/loyalty', payslips: '/staff/payslips', manage: '/staff/manage' }
const cookieOf = s => 'sb-127-auth-token=base64-' + Buffer.from(JSON.stringify(s)).toString('base64url')

/** Runs before every check: who I am, that I am not the owner, and the ways to call the app as me and as the manager. */
export async function before({ db, key, staff, BASE, FAKE, session }) {
  const me = staff.find(s => s.portal_enabled), biz = (await db.rows('businesses')).find(b => b.id === me.business_id)
  await db.patch('businesses', `id=eq.${biz.id}`, { user_id: MANAGER }); const bossSession = await (await fetch(FAKE + '/__session?as=manager')).json(); let acting = null
  if ((await db.rows('businesses')).some(b => b.user_id === me.user_id)) throw new Error('the login still owns the business: every answer would be the owner\'s')
  /** One call to the app with the login's cookie. `text` is the whole answer as sent. */
  const call = async (method, path, body, o = {}) => { const form = body instanceof FormData, r = await fetch(BASE + path, { method, redirect: 'manual', headers: { cookie: cookieOf(o.session ?? acting ?? session), origin: BASE, ...(body && !form ? { 'content-type': 'application/json' } : {}) }, body: body === undefined ? undefined : form ? body : JSON.stringify(body) }); const buf = Buffer.from(await r.arrayBuffer()), text = buf.toString('utf8'); let j = null; try { j = JSON.parse(text) } catch { /* not json */ } return { status: r.status, body: j ?? {}, text, bytes: buf, type: r.headers.get('content-type') ?? '' } }
/** Calls made inside `f` are the manager's. A page of the manager's is opened with { session: t.bossSession }. */
  const asOwner = async f => { acting = bossSession; try { return await f() } finally { acting = null } }
  /** The manager's own route, as the manager. Anything but a yes stops the check: it was only setting the scene. */
  const boss = (method, path, body) => asOwner(async () => { const r = await call(method, path, body); if (r.status >= 300) throw new Error(`the manager's ${method} ${path.split('?')[0]} answered ${r.status}: ${r.text.slice(0, 140)}`); return r.body })
  /** The login becomes a colleague's for a moment, to answer or look as them. */
  const as = async (person, f) => { await db.patch('staff_members', `id=eq.${me.id}`, { user_id: null, portal_enabled: false }); await db.patch('staff_members', `id=eq.${person.id}`, { user_id: me.user_id, portal_enabled: true }); try { return await f() } finally { await db.patch('staff_members', `id=eq.${person.id}`, { user_id: null, portal_enabled: false }); await db.patch('staff_members', `id=eq.${me.id}`, { user_id: me.user_id, portal_enabled: true }) } }
  const secondSession = async n => (await fetch(`${FAKE}/__session?n=${n}`)).json()
  const mine = async table => (await db.rows(table)).filter(r => [r.staff_member_id, r.staff_id, r.recipient_id, r.sender_id, r.requester_id].includes(me.id))
  return { me, others: staff.filter(s => s.id !== me.id), biz, call, asOwner, bossSession, boss, as, secondSession, mine, cookieOf }
}

/** Opens a page and waits until it has stopped loading. */
export async function go(w, path, wait = 700) {
  await w.p.goto((w.base ?? '') + path, { waitUntil: 'domcontentloaded', timeout: 120000 }); await settle(w.p, wait)
}
export const settle = async (p, wait = 700) => { await p.waitForFunction(() => !document.querySelector('.animate-spin,.animate-pulse,[aria-busy="true"]') && document.body.innerText.trim().length > 20, null, { timeout: 25000, polling: 100 }).catch(() => {}); await p.waitForTimeout(wait) }
/** t.open with the address kept, so `go` can be used; `workers` lets the app's own background worker run. */
export async function phone(t, o = {}) {
  const w = await browser(t.BASE, t.FAKE, o.size ?? 'phone', o.session ?? t.session, o); w.base = t.BASE; w.errors = []; w.p.on('pageerror', e => w.errors.push(String(e?.message ?? e).split('\n')[0].slice(0, 220))); t.opened.push(w); w.p.setDefaultTimeout(15000); return w
}
export const reload = (t, w, wait = 700) => t.reload(w, () => settle(w.p, wait))
export const text = async l => ((await l.innerText().catch(() => '')) || '').replace(/\s+/g, ' ').trim()
export const page = p => text(p.locator('body'))
/** Everything a person or a screen reader is told inside one element. */
export const told = l => l.evaluate(e => [e.innerText, e.getAttribute('aria-label'), ...[...e.querySelectorAll('[aria-label]')].map(x => x.getAttribute('aria-label'))].filter(Boolean).join(' ').replace(/\s+/g, ' ')).catch(() => '')
export const attrs = (scope, name, a = {}) => scope.locator(sel(name, a)).evaluateAll(els => els.map(e => ({ ...e.dataset, words: [e.innerText, e.getAttribute('aria-label')].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim() })))
export const has = (scope, name, a = {}) => scope.locator(sel(name, a)).count()
/** Counts presses, for the bars that allow only so many. */
export const taps = () => { const t = { n: 0, press: async l => { t.n++; await l.click() } }; return t }

/** The weeks after this one, published for everyone, copied from this week. Holidays and leave are left as they fall. */
export async function publishAhead(t, n = 4, only = null) {
  const { db, key } = t, row = (await db.rows('pos_rosters', `&week_start=eq.${key.week_start}`))[0], { id: _i, ...rest } = row
  for (let k = 1; k <= n; k++) {
    const on = x => addDays(x.slice(0, 10), k * 7) + x.slice(10)
    const shifts = row.shifts.filter(s => s.start_time && (!only || only(s))).map(s => ({ ...s, id: `${s.id}-n${k}`, start_time: on(s.start_time), end_time: on(s.end_time), told: `${on(s.start_time).slice(0, 16)}|${on(s.end_time).slice(0, 16)}`, confirmed_by_staff: false }))
    await db.put('pos_rosters', { ...rest, week_start: addDays(key.week_start, 7 * k), published: true, status: 'published', published_at: new Date().toISOString(), shifts, created_at: new Date().toISOString(), updated_at: new Date().toISOString() })
  }
}
/** Changes my shifts, or anyone's, in one stored week. */
export async function editWeek(db, week, f) { const r = (await db.rows('pos_rosters', `&week_start=eq.${week}`))[0]; if (!r) throw new Error('no stored week ' + week); await db.patch('pos_rosters', `id=eq.${r.id}`, { shifts: f(r.shifts) }); return r }
export const allShifts = async db => (await db.rows('pos_rosters')).filter(r => r.published).flatMap(r => (r.shifts ?? []).filter(s => s?.start_time && !s.absent).map(s => ({ ...s, week: r.week_start })))
export const money = c => '$' + (c / 100).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
/** An amount in the words, with or without the thousands comma. */
export const saysMoney = (words, c) => words.replace(/,/g, '').includes((c / 100).toFixed(2))
export const near = (a, b, by = 0.011) => Math.abs(Number(a) - Number(b)) <= by

/** Every staff-app route file and the methods in it, read from the code, so a new address cannot be missed. SRC_TREE = the tree that was built, when it is not this one. */
export function portalRoutes() {
  const root = process.env.SRC_TREE ? process.env.SRC_TREE + '/src/app/api/staff/' : fileURLToPath(new URL('../../src/app/api/staff/', import.meta.url)), out = []
  const walk = d => { for (const f of readdirSync(d)) { const x = d + '/' + f; if (statSync(x).isDirectory()) walk(x); else if (f === 'route.ts') out.push({ path: '/api/staff/' + x.slice(root.length).replace(/^\/+/, '').replace(/\/route\.ts$/, ''), methods: [...readFileSync(x, 'utf8').matchAll(/export (?:const|async function) (GET|POST|PATCH|PUT|DELETE)\b/g)].map(m => m[1]) }) } }
  walk(root + 'portal')
  for (const f of ['payslips', 'early-pay/me', 'swap', 'documents/file', 'messages']) try { walk(root + f) } catch { /* not there */ }
  return out.filter(r => !/\[/.test(r.path))
}

/**
 * The safety lane was built before its author had the contract's names, and it goes live first. So for its bars a thing may also be found by the words a
 * person reads on it. What has to be true of it is the same. Other lanes' checks use the names only.
 */
const BUTTON = (p, name) => p.getByRole('button', { name })
const WORDS = {
  'login-off': p => BUTTON(p, 'Switch off app access'), 'login-off-confirm': p => BUTTON(p, 'Yes, switch it off'), 'login-on': p => BUTTON(p, 'Switch app access on'), 'sign-out-all': p => BUTTON(p, 'Sign out of all my phones'), 'sign-out-all-confirm': p => BUTTON(p, 'Yes, sign out everywhere'),
  'load-failed': p => p.locator('[role="alert"]').filter({ hasText: /could not (be )?load/i }), 'try-again': p => BUTTON(p, /^try again$/i),
  'leave-ask': p => BUTTON(p, /request leave/i), 'leave-from': p => p.locator('input[type=date]').nth(0), 'leave-to': p => p.locator('input[type=date]').nth(1), 'leave-send': p => BUTTON(p, /^(submit request|submitting)/i),
  'avail-add-date': p => BUTTON(p, /add date/i), 'avail-date': p => p.locator('input[type=date]').first(), 'avail-date-save': p => BUTTON(p, /^(add unavailability|saving)/i), 'my-mobile': p => p.getByLabel('Mobile', { exact: true }), 'details-save': p => BUTTON(p, /^(save|saving…)$/i).first(),
  'location-why': p => p.getByRole('dialog', { name: 'Before you clock' }),
  'saved-at': p => p.getByText(/saved (at|on) .*\d/i), 'clock-waiting': p => p.locator('[role="status"]').filter({ hasText: /saved on this phone/i }),
}
const TAP = { in: 'Clock in', break_start: 'Start break', break_end: 'Back to work', out: 'Clock out' }
export const seek = (p, name, a = {}) => { const l = p.locator(sel(name, a)), w = name === 'clock-button' ? BUTTON(p, TAP[a.action]) : WORDS[name]?.(p); return w ? l.or(w) : l }
export async function found(p, name, a = {}, wait = 8000) { const l = seek(p, name, a).first(); if (await l.waitFor({ timeout: wait }).then(() => true, () => false)) return l; throw new NotBuilt(name + (a.action ? ` (${a.action})` : '')) }
/** The words of a save that did not go through, wherever they are drawn. */
export const saidNo = async p => { const l = p.locator(sel('save-failed')); if (await l.count()) return text(l.first()); return (await page(p)).match(/(no answer yet|no connection|did not (save|go through)|could not be? ?(saved|sent)|failed to submit|check your signal)[^.]{0,80}/i)?.[0] ?? '' }

/** A stretch of time in words: each end on its own, or "2:30 to 8:30 pm", where am or pm is said once. */
export const saysSpan = (words, a, b) => { const h = x => { const n = +x.slice(0, 2), m = x.slice(3); return `${n % 12 || 12}${m === '00' ? '(?::00)?' : ':' + m}` }; return (timeWords_(a).test(words) && timeWords_(b).test(words)) || ((+a.slice(0, 2) < 12) === (+b.slice(0, 2) < 12) && new RegExp(`\\b${h(a)} (?:to|–|-) ${h(b)} ?${+b.slice(0, 2) < 12 ? 'am' : 'pm'}\\b`, 'i').test(words)) }
/** The words of a PDF, read by pdftotext. */
export const pdfText = bytes => execFileSync('pdftotext', ['-layout', '-', '-'], { input: bytes }).toString().replace(/\s+/g, ' ')
/** Words drawn too faintly to read (under 4.5 to 1, or 3 to 1 when large) inside one element, against the colour really behind them. */
export const faintIn = l => l.evaluate(root => {
  const rgb = c => { const m = c.match(/[\d.]+/g)?.map(Number) ?? [0, 0, 0, 0]; return { r: m[0], g: m[1], b: m[2], a: m[3] ?? 1 } }, over = (t, b) => ({ r: t.r * t.a + b.r * (1 - t.a), g: t.g * t.a + b.g * (1 - t.a), b: t.b * t.a + b.b * (1 - t.a), a: 1 })
  const lum = c => { const f = v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4 }; return .2126 * f(c.r) + .7152 * f(c.g) + .0722 * f(c.b) }, out = [], w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT); let n
  while ((n = w.nextNode())) { const s = n.textContent.trim(), e = n.parentElement; if (!s || !e?.getClientRects().length) continue; const st = getComputedStyle(e), stack = []; for (let x = e; x; x = x.parentElement) { const c = rgb(getComputedStyle(x).backgroundColor); if (c.a > 0) { stack.push(c); if (c.a >= 1) break } } const bg = stack.reverse().reduce((b, c) => over(c, b), { r: 255, g: 255, b: 255, a: 1 }), a = lum(over(rgb(st.color), bg)), b = lum(bg), q = (Math.max(a, b) + .05) / (Math.min(a, b) + .05), f = parseFloat(st.fontSize); if (q < (f >= 24 || (f >= 18.66 && +st.fontWeight >= 700) ? 3 : 4.5) - .02) out.push(`${q.toFixed(1)} to 1 "${s.slice(0, 24)}"`) }
  return out
})

/** Something real on every page, so a look at them is not a look at empty ones: weeks ahead, a pay run with my slip, leave of each kind, an open shift, a message,
 * a page to read, a certificate about to end, a date I can't work, and a finished week I said something about. */
export async function dress(t) {
  const { db, key, me, boss, others, call } = t, now = new Date().toISOString(), say = e => console.log('    (a scene could not be set: ' + e.message.slice(0, 160) + ')'); await publishAhead(t, 4)
  await boss('POST', '/api/staff/open-shifts', { date: addDays(key.week_start, 12), start: '10:00', end: '14:00', break_minutes: 0 }).catch(say)
  for (const s of await db.rows('pos_timesheets', `&staff_member_id=eq.${me.id}`)) if (s.clock_out && s.clock_in < key.week_start) await db.patch('pos_timesheets', `id=eq.${s.id}`, { approved: true, status: 'approved', approved_at: now })
  try { const run = (await boss('POST', '/api/staff/payroll', { period_start: key.last_week_start, period_end: addDays(key.last_week_start, 6) })).run_id; await boss('POST', '/api/staff/payroll/approve', { run_id: run }) } catch (e) { say(e) }
  for (const [n, s] of [[40, 'pending'], [54, 'approved'], [68, 'rejected']]) await db.put('staff_leave', { business_id: me.business_id, staff_id: me.id, staff_name: me.first_name, leave_type: 'annual', start_date: addDays(key.today, n), end_date: addDays(key.today, n + 1), days_taken: 2, status: s, notes: s === 'rejected' ? 'Declined because: Two others are away' : null, created_at: now })
  await db.put('staff_messages', { business_id: me.business_id, sender_id: others[1].id, recipient_id: null, subject: '', body: 'The big fridge is fixed', is_broadcast: true, created_at: now, sent_at: now })
  await boss('POST', '/api/staff/handbook', { action: 'page', id: null, title: 'Knife safety', body: 'Always cut away from yourself. Wear the glove.', must_read: true, on: true, again: false }).catch(say)
  await db.put('staff_documents', { business_id: me.business_id, staff_id: me.id, document_type: 'rsa', document_name: 'RSA certificate', expiry_date: addDays(key.today, 20), is_verified: true, uploaded_at: now })
  await call('POST', '/api/staff/portal/availability', { specific_date: addDays(key.today, 21), unavailable_from: '17:00' })
}
