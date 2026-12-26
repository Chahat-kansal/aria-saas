// One picture of every staff-app page at 384x832 on the pretend 35-person shop, plus Home, Shifts and Leave in Nepali and Arabic and Home at double text.
//   node scripts/phone-pass/portal-pics.mjs --out <dir> [--base …] [--fake …]
import { mkdirSync, writeFileSync } from 'node:fs'
import { database } from '../team-bars/lib.mjs'
import { before, dress, faintIn, go, page, PAGES, phone } from '../portal-bars/lib.mjs'
const opt = (k, d) => { const i = process.argv.indexOf('--' + k); return i < 0 ? d : process.argv[i + 1] }
const out = opt('out', '/tmp/portal-pics'), BASE = opt('base', 'http://127.0.0.1:3199'), FAKE = opt('fake', 'http://127.0.0.1:54399'), notes = []
mkdirSync(out, { recursive: true }); const db = database(FAKE); await db.reset()
const key = await db.shop(), staff = await db.rows('staff_members', '&status=eq.active'), session = await db.session(), t = { db, key, staff, BASE, FAKE, session, opened: [], ...(await before({ db, key, staff, BASE, FAKE, session })) }
await dress(t)
const w = await phone(t), p = w.p, snap = async (name, path, whole = true) => {
  w.errors.length = 0; await go(w, path, 1500); await p.screenshot({ path: `${out}/${name}.png` }); if (whole) await p.screenshot({ path: `${out}/${name}-whole.png`, fullPage: true })
  const x = await page(p), wide = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth), odd = x.match(/\bundefined\b|\bNaN\b|\[object Object\]|Invalid Date|\{[a-z]+\}/g)
  const pale = await faintIn(p.locator('body'))
  notes.push(`${name}: ${await p.evaluate(() => location.pathname)}${wide > 1 ? `; ${wide}px too wide` : ''}${odd ? '; odd words ' + [...new Set(odd)].join(', ') : ''}${pale.length ? `; ${pale.length} pieces too faint: ${pale.slice(0, 4).join(', ')}` : ''}${w.errors.length ? '; page errors ' + [...new Set(w.errors)].join(' | ') : ''}`); console.log(notes.at(-1))
}
for (const [n, path] of Object.entries(PAGES)) await snap(n, path)
for (const l of ['ne', 'ar']) { await p.evaluate(x => localStorage.setItem('aria-staff-lang', x), l); for (const n of ['home', 'schedule', 'leave']) await snap(`${n}-${l === 'ne' ? 'nepali' : 'arabic'}`, PAGES[n]) }
await p.evaluate(() => localStorage.removeItem('aria-staff-lang')); await p.addInitScript(() => { const f = () => document.documentElement && (document.documentElement.style.fontSize = '200%'); f(); document.addEventListener('DOMContentLoaded', f) }); await snap('home-double-text', PAGES.home)
writeFileSync(`${out}/notes.txt`, notes.join('\n') + '\n'); await w.close(); process.exit(0)
