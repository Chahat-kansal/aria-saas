// NEW LOOK — opens every owner page twice, in today's look and in the new one, and fails when anything a person can read or press is missing from the new one.
//   bash scripts/phone-pass/start.sh   (in another window: the real app on a pretend database)
//   node scripts/ui/look-parity.mjs [--out dir] [--widths 1440,390] [--only text] [--shots] [route …]
import { createRequire } from 'node:module'
import { appendFileSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
const require = createRequire(import.meta.url), { chromium } = require('@playwright/test')
const ROOT = fileURLToPath(new URL('../../', import.meta.url)), argv = process.argv.slice(2), opt = (k, d) => { const i = argv.indexOf('--' + k); return i < 0 ? d : argv.splice(i, 2)[1] }, flag = k => { const i = argv.indexOf('--' + k); return i >= 0 && !!argv.splice(i, 1) }
const out = opt('out', '/tmp/look'), widths = opt('widths', '1440,390').split(',').map(Number), BASE = opt('base', 'http://127.0.0.1:3199'), only = opt('only', ''), shots = flag('shots'), wait = Number(opt('wait', '2500'))
mkdirSync(out, { recursive: true })
export function routes() {
  const found = [], go = (d, r) => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) go(p, r + '/' + f); else if (f === 'page.tsx') found.push(r) } }
  go(join(ROOT, 'src/app/dashboard'), '/dashboard')
  const id = s => { let n = 2166136261; for (const c of s) { n ^= c.charCodeAt(0); n = Math.imul(n, 16777619) } return (n >>> 0).toString(16).padStart(8, '0') + '-0000-4000-8000-000000000002' }
  const of = { '/dashboard/staff/[id]': 'staff_members', '/dashboard/customers/[id]': 'pos_customers', '/dashboard/staff/payroll/[id]': 'pay_runs', '/dashboard/wholesale/[id]': 'wholesale_orders', '/dashboard/wholesale/[id]/review': 'wholesale_orders', '/dashboard/aria/mini-apps/[id]': 'aria_task_outputs' }
  return found.sort().map(r => r.replace('[id]', id(of[r] ?? r)))
}
/** Everything a person can read or press on the page itself, and in the menu. */
const inventory = () => {
  const main = document.querySelector('main') ?? document.body, clean = s => (s ?? '').replace(/\s+/g, ' ').trim().toLowerCase(), seen = e => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && Number(s.opacity) > 0.05 }
  const press = [...main.querySelectorAll('button,a[href],input,select,textarea,[role=button],[role=tab],[role=switch],summary')].filter(e => !e.closest('.nx-home') && seen(e)).map(e => `${e.tagName.toLowerCase()}|${clean(e.getAttribute('aria-label') || e.innerText || e.placeholder || e.name || e.type)}|${(e.getAttribute('href') ?? '').split('?')[0]}`)
  const words = []; const w = document.createTreeWalker(main, NodeFilter.SHOW_TEXT); for (let n; (n = w.nextNode());) { const p = n.parentElement; if (p && !/^(STYLE|SCRIPT)$/.test(p.tagName) && !p.closest('.nx-home,.recharts-cartesian-axis') && seen(p)) { const t = clean(n.textContent); if (t) words.push(t) } }
  const lum = c => { const [r, g, b] = c.map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }); return 0.2126 * r + 0.7152 * g + 0.0722 * b }, rgb = s => { const m = s.match(/[\d.]+/g)?.map(Number) ?? [0, 0, 0, 0]; return m.length < 4 ? [...m.slice(0, 3), 1] : m }, over = (a, b) => a.slice(0, 3).map((v, i) => v * a[3] + b[i] * (1 - a[3]))
  const faint = []
  for (const e of main.querySelectorAll('*')) {
    if (![...e.childNodes].some(n => n.nodeType === 3 && clean(n.textContent)) || !seen(e) || e.closest('[disabled],[aria-disabled=true]')) continue
    const stack = []; let skip = false; for (let p = e; p; p = p.parentElement) { const s = getComputedStyle(p); if (s.backgroundImage !== 'none') { skip = true; break } if (Number(s.opacity) < 1) { skip = true; break } const c = rgb(s.backgroundColor); if (c[3] > 0) { stack.push(c); if (c[3] === 1) break } } if (skip) continue
    let base = [11, 13, 12]; for (const c of stack.reverse()) base = over(c, base)
    const s = getComputedStyle(e), fg = over(rgb(s.color), base), a = lum(fg), b = lum(base), k = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05); if (k < 3) faint.push(`${k.toFixed(1)} "${clean(e.textContent).slice(0, 40)}" ${s.color} on ${base.map(Math.round)}`)
  }
  const wide = main.scrollWidth - main.clientWidth
  return { press, words, faint: [...new Set(faint)].slice(0, 12), wide, menu: [...document.querySelectorAll('aside a[href]')].map(a => a.getAttribute('href').split('#')[0]) }
}
export async function open(width) {
  const b = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
  const ctx = await b.newContext({ viewport: { width, height: width < 700 ? 844 : 900 }, bypassCSP: true, serviceWorkers: 'block', isMobile: width < 700, hasTouch: width < 700, timezoneId: 'Australia/Melbourne' })
  return { b, ctx }
}
const FAKE = process.env.FAKE ?? 'http://127.0.0.1:54399'
export async function signIn(ctx) {
  const session = await (await fetch(FAKE + '/__session')).json()
  await ctx.addCookies([{ name: 'sb-127-auth-token', value: 'base64-' + Buffer.from(JSON.stringify(session)).toString('base64url'), url: BASE }])
  await ctx.addInitScript(() => { try { for (const k of ['aria_tour_done', 'aria_tour_completed', 'aria-tour-seen', 'pwa-install-dismissed', 'aria_install_dismissed']) localStorage.setItem(k, '1'); for (let d = -1; d < 2; d++) localStorage.setItem('aria_briefing_dismissed_' + new Date(Date.now() + d * 864e5).toLocaleDateString('en-CA', { timeZone: 'Australia/Melbourne' }), '1') } catch { /* private window */ } })
  await ctx.route('**/*', r => { const u = r.request().url(); return u.startsWith(BASE) || u.startsWith(FAKE) || /^(data|blob):|cdnjs\.cloudflare/.test(u) ? r.continue() : r.abort() }) // nothing leaves the machine
}
const less = (a, b) => { const n = new Map(); for (const x of b) n.set(x, (n.get(x) ?? 0) + 1); return a.filter(x => { const c = n.get(x) ?? 0; if (c) { n.set(x, c - 1); return false } return true }) }
/** Clocks, "3 minutes ago" and random picks change between any two visits, in either look. */
const still = l => l.filter(t => !/\d{1,2}:\d{2}|\bago\b|just now|\d+\s?(s|sec|ms|min)\b/i.test(t))
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const list = (argv.length ? argv : routes()).filter(r => r.includes(only)), slug = r => r.replace(/^\/dashboard\/?/, '').replace(/[^\w]+/g, '_') || 'home'; let bad = 0
  writeFileSync(join(out, 'report.jsonl'), '')
  for (const width of widths) {
    let { b, ctx } = await open(width); await signIn(ctx)
    for (const r of list) {
      const got = {}, errs = []
      for (const look of ['now', 'next', 'again']) {
        if (look === 'again' && !less(still(got.now.words), got.next.words).length && !less(got.now.press, got.next.press).length) break
        const p = await ctx.newPage(); p.on('pageerror', e => errs.push(`${look}: ${e.message.slice(0, 140)}`))
        try {
          await p.goto(`${BASE}${r}?look=${look === 'next' ? 'next' : 'now'}`, { timeout: 120000, waitUntil: 'domcontentloaded' }); await p.waitForSelector('main', { timeout: 60000 }); await p.waitForTimeout(wait)
await p.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {})
          for (let i = 0, last = -1; i < 20; i++) { const [n, busy] = await p.evaluate(() => { const t = document.querySelector('main')?.innerText ?? ''; return [t.length, /\b(Loading|Analysing|Checking your)\b/.test(t) || !!document.querySelector('main .animate-pulse, main .nx-wait')] }); if (n === last && n > 0 && !busy) break; last = n; await p.waitForTimeout(700) }
          got[look] = await p.evaluate(inventory); if (shots && look !== 'again') await p.screenshot({ path: join(out, `${width}-${slug(r)}-${look}.png`) })
        } catch (e) { errs.push(`${look}: ${String(e.message).split('\n')[0]}`); got[look] ??= { press: [], words: [], faint: [], wide: 0, menu: [], failed: true } }
        await p.close()
      }
      // What also comes and goes between two visits in today's look is not the new look's doing.
      const flux = got.again ? new Set([...less(got.now.words, got.again.words), ...less(got.now.press, got.again.press)]) : new Set()
      const row = { r, width, lostWords: less(still(got.now.words), got.next.words).filter(x => !flux.has(x)), lostPress: less(got.now.press, got.next.press).filter(x => !flux.has(x)), lostMenu: [...new Set(got.now.menu)].length, faint: got.next.faint, faintNow: got.now.faint.length, wide: got.next.wide, wideNow: got.now.wide, errs, failed: !!(got.now.failed || got.next.failed), n: got.now.words.length }
      const wrong = row.lostWords.length || row.lostPress.length || row.failed || (row.wide > 2 && row.wide > row.wideNow + 2) || errs.some(e => e.startsWith('next') && !errs.includes(e.replace('next', 'now'))); if (wrong) bad++
      appendFileSync(join(out, 'report.jsonl'), JSON.stringify(row) + '\n'); console.log(`${wrong ? '✗' : '✓'} ${width} ${r}  ${row.n} words${row.lostWords.length ? `  LOST WORDS ${JSON.stringify(row.lostWords.slice(0, 6))}` : ''}${row.lostPress.length ? `  LOST ${JSON.stringify(row.lostPress.slice(0, 6))}` : ''}${row.faint.length ? `  faint ${row.faint.length} (today ${row.faintNow})` : ''}${row.wide > 2 ? `  wide ${row.wide} (today ${row.wideNow})` : ''}${errs.length ? '  ' + errs.slice(0, 2).join(' | ') : ''}`)
    }
    await b.close()
  }
  console.log(`${bad ? bad + ' to look at' : 'nothing missing'} in ${list.length} pages at ${widths.join(' and ')}`); process.exit(bad ? 1 : 0)
}
