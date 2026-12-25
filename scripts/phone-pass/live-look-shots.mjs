// Pictures before going live: a built week at both sizes, Roster and Today under the dashboard's two looks (Simple = "now", Focus = "next"),
// and the pages outside Team opened once each to see that they load and show no error. Needs a running app and SHOP=big.
//   node scripts/phone-pass/live-look-shots.mjs --out <dir> [--base …] [--fake …]
import { mkdirSync, writeFileSync } from 'node:fs'
import { addDays, browser, database, maybe, must, openRoster, SIZES, sel } from '../team-bars/lib.mjs'
const opt = (k, d) => { const i = process.argv.indexOf('--' + k); return i < 0 ? d : process.argv[i + 1] }
const out = opt('out', '/tmp/live-look'), BASE = opt('base', 'http://127.0.0.1:3199'), FAKE = opt('fake', 'http://127.0.0.1:54399'), notes = []
mkdirSync(out, { recursive: true })
const db = database(FAKE), session = await db.session()
for (const size of Object.keys(SIZES)) {
  await db.reset(); const key = await db.shop(), W = key.week_start, w = await browser(BASE, FAKE, size, session), p = w.p, dim = `${SIZES[size].width}x${SIZES[size].height}`
  let errors = [], answers = []
  p.on('pageerror', e => errors.push(String(e.message).split('\n')[0].slice(0, 200))); p.on('response', r => { if (r.url().startsWith(BASE) && r.status() >= 500) answers.push(`${r.status()} ${new URL(r.url()).pathname}`) })
  const snap = async (name, ok, why = '') => {
    await p.screenshot({ path: `${out}/${name}-${dim}.png` }).catch(() => {})
    const f = await p.evaluate(() => { const t = document.body.innerText; return { len: t.trim().length, wide: document.documentElement.scrollWidth - innerWidth, look: document.documentElement.getAttribute('data-look'), odd: [...new Set(t.match(/\bundefined\b|\bNaN\b|\[object Object\]/g) ?? [])], broke: /Application error|Something went wrong|This page could not be found|Internal Server Error/i.exec(t)?.[0], words: t.replace(/\s+/g, ' ').trim().slice(0, 140) } })
    const good = ok && !errors.length && !f.broke && f.len > 40
    notes.push(`${good ? 'ok ' : 'BAD'} ${name}-${dim}; look ${f.look ?? 'now'}${why ? '; ' + why : ''}${f.broke ? `; says "${f.broke}"` : ''}${f.wide > 1 ? `; ${f.wide}px wider than the screen` : ''}${f.odd.length ? '; odd words: ' + f.odd : ''}${errors.length ? '; page errors: ' + [...new Set(errors)].join(' | ') : ''}${answers.length ? '; server errors: ' + [...new Set(answers)].join(', ') : ''}${good ? '' : `; it shows "${f.words}"`}`); console.log(notes.at(-1)); errors = []; answers = []
  }
  const open = async (name, path, words = [], settle = 3500) => { try { await w.go(path); const ok = await p.waitForFunction(x => x.every(y => document.body.innerText.includes(y)), words, { timeout: 30000, polling: 250 }).then(() => true, () => false); await p.waitForTimeout(settle); await p.evaluate(() => [...document.querySelectorAll('button')].find(b => b.innerText.trim() === 'Dismiss for today')?.click()).catch(() => {}); await p.waitForTimeout(700); await snap(name, ok, ok ? '' : `never showed ${words.join(', ')}`) } catch (e) { await snap(name, false, String(e.message).split('\n')[0].slice(0, 140)) } }
  for (const [look, name] of [['now', 'simple'], ['next', 'focus']]) {
    await w.go('/dashboard/staff'); await p.evaluate(l => localStorage.setItem('aria_look', l), look)
    await open(`roster-${name}`, `/dashboard/staff/roster?week=${W}`, ['Al Reyes']); await open(`today-${name}`, '/dashboard/staff', ['Al Reyes'])
    await open(`dashboard-${name}`, '/dashboard'); await open(`ask-aria-${name}`, '/dashboard/ask-aria')
  }
  await p.evaluate(() => localStorage.setItem('aria_look', 'now'))
  await open('till', '/pos/terminal', [], 6000); await open('staff-phone', '/staff/portal', ['Tamsin']); await open('staff-phone-shifts', '/staff/portal/schedule', ['shift'])
  // A built week, two weeks ahead (no public holiday in it), through the app's own button; on a phone the week is built on the laptop and then looked at.
  try {
    const at = addDays(W, 14), b = size === 'laptop' ? w : await browser(BASE, FAKE, 'laptop', session)
    await openRoster(b, at, 'person'); await (await must(b.p, 'roster-auto-build')).first().click(); await maybe(b.p, 'roster-auto-confirm')
    await b.p.waitForFunction(s => document.querySelectorAll(s).length > 40, sel('shift-chip'), { timeout: 120000 }); await b.p.waitForTimeout(6000); if (b !== w) await b.close()
    await open('built-week', `/dashboard/staff/roster?week=${at}`, ['Al Reyes'])
  } catch (e) { await snap('built-week', false, String(e.message).split('\n')[0].slice(0, 160)) }
  await w.close()
}
writeFileSync(`${out}/notes.txt`, notes.join('\n') + '\n'); console.log(`${notes.filter(n => n.startsWith('BAD')).length} of ${notes.length} not right`); process.exit(0)
