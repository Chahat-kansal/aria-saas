// One picture of every staff-app page at 384x832 on the pretend 35-person shop, plus Home, Shifts, Hours and Leave in Nepali and Arabic and Home at double text.
//   node scripts/phone-pass/portal-pics.mjs --out <dir> [--base …] [--fake …]
import { mkdirSync, writeFileSync } from 'node:fs'
import { database } from '../team-bars/lib.mjs'
import { addDays, before, dress, faintIn, go, page, PAGES, phone, sel } from '../portal-bars/lib.mjs'
const opt = (k, d) => { const i = process.argv.indexOf('--' + k); return i < 0 ? d : process.argv[i + 1] }
const out = opt('out', '/tmp/portal-pics'), BASE = opt('base', 'http://127.0.0.1:3199'), FAKE = opt('fake', 'http://127.0.0.1:54399'), notes = []
mkdirSync(out, { recursive: true }); const db = database(FAKE); await db.reset()
const key = await db.shop(), staff = await db.rows('staff_members', '&status=eq.active'), session = await db.session(), t = { db, key, staff, BASE, FAKE, session, opened: [], ...(await before({ db, key, staff, BASE, FAKE, session })) }
await dress(t)
const w = await phone(t), p = w.p, snap = async (name, path, then) => {
  w.errors.length = 0; await go(w, path, 1500); if (then) await then(); await p.screenshot({ path: `${out}/${name}.png` }); await p.screenshot({ path: `${out}/${name}-whole.png`, fullPage: true })
  const x = await page(p), wide = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth), odd = x.match(/\bundefined\b|\bNaN\b|\[object Object\]|Invalid Date|\{[a-z]+\}/g)
  const pale = await faintIn(p.locator('body'))
  notes.push(`${name}: ${await p.evaluate(() => location.pathname)}${wide > 1 ? `; ${wide}px too wide` : ''}${odd ? '; odd words ' + [...new Set(odd)].join(', ') : ''}${pale.length ? `; ${pale.length} pieces too faint: ${pale.slice(0, 4).join(', ')}` : ''}${w.errors.length ? '; page errors ' + [...new Set(w.errors)].join(' | ') : ''}`); console.log(notes.at(-1))
}
for (const [n, path] of Object.entries(PAGES)) await snap(n, path)
await snap('payslip-open', PAGES.payslips, async () => { const b = p.locator(sel('my-payslip')).first().getByRole('button').first(); if (await b.getAttribute('aria-expanded') === 'false') await b.click(); await p.waitForTimeout(700) })
await snap('inbox-must-read', PAGES.inbox, async () => { const m = p.locator('[data-testid="inbox-item"][data-kind="must_read"]').first(); if (!(await m.count())) throw new Error('no must-read in the Inbox'); await m.scrollIntoViewIfNeeded(); await p.waitForTimeout(400) })
for (const l of ['ne', 'ar']) { await p.evaluate(x => localStorage.setItem('aria-staff-lang', x), l); for (const n of ['home', 'schedule', 'hours', 'leave']) await snap(`${n}-${l === 'ne' ? 'nepali' : 'arabic'}`, PAGES[n]) }
await p.evaluate(() => localStorage.removeItem('aria-staff-lang')); await p.addInitScript(() => { const f = () => document.documentElement && (document.documentElement.style.fontSize = '200%'); f(); document.addEventListener('DOMContentLoaded', f) }); await snap('home-double-text', PAGES.home)
// The manager's roster with what people said about when they can work: a usual Sunday from 5 pm, Tuesday mornings, a whole Friday, and two one-off dates.
const N = addDays(key.week_start, 7), A = (person, row) => db.put('staff_availability', { business_id: t.me.business_id, staff_member_id: person.id, status: 'approved', created_at: new Date().toISOString(), ...row })
let set = 0; for (const [person, row] of [[t.me, { day_of_week: 0, unavailable_from: '17:00' }], [t.others[0], { day_of_week: 2, unavailable_from: '00:00', unavailable_until: '12:00' }], [t.others[1], { day_of_week: 5, unavailable_from: null, unavailable_until: null }], [t.others[2], { specific_date: addDays(N, 3), unavailable_from: '14:00' }], [t.others[3], { specific_date: addDays(N, 1), unavailable_from: null, unavailable_until: null }]]) await A(person, row).then(() => set++, e => notes.push('availability not set: ' + e.message.slice(0, 120)))
for (const [size, name] of [['phone', 'roster-384'], ['desk', 'roster-1280']]) await t.asOwner(async () => { const L = await phone(t, { session: t.bossSession, size }), q = L.p; await go(L, `/dashboard/staff/roster?week=${N}`, 4000); await q.locator(sel('roster-grid')).first().waitFor({ timeout: 40000 }).catch(() => {}); await q.waitForTimeout(2500); await q.screenshot({ path: `${out}/${name}.png` }); await q.screenshot({ path: `${out}/${name}-whole.png`, fullPage: true }); const c = await q.locator(sel('roster-cell')).evaluateAll(x => x.map(e => e.getAttribute('data-availability')).filter(v => v && v !== 'free' && v !== 'yes').length); notes.push(`${name}: ${c} cells marked for availability (${set} rows set)${L.errors.length ? '; page errors ' + L.errors.join(' | ') : ''}`); console.log(notes.at(-1)); await L.close() })
writeFileSync(`${out}/notes.txt`, notes.join('\n') + '\n'); await w.close(); process.exit(0)
