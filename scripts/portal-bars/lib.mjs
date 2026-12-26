// TEAM-8 — what the 20 portal checks share. The Team checks' helpers are used as they are.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { addDays, browser, must, NotBuilt, sel } from '../team-bars/lib.mjs'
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
