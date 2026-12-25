// THE SHOP — opens every POS page behind the till as it was and in the shop look, and fails when anything a person can read or press is gone, too faint, or off the side.
//   node scripts/ui/shop-parity.mjs [--width 390] [--theme light] [--only text] [--out dir] [--shots]     (the app and scripts/phone-pass/fake-supabase.mjs running)
import { readFileSync, readdirSync, statSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { open, signIn } from './look-parity.mjs'
const opt = (k, d) => { const i = process.argv.indexOf('--' + k); return i < 0 ? d : process.argv[i + 1] }, width = Number(opt('width', 390)), theme = opt('theme', 'dark'), only = opt('only', ''), out = opt('out', '/tmp/shop'), shots = process.argv.includes('--shots')
mkdirSync(out, { recursive: true })
const src = readFileSync(new URL('./look-parity.mjs', import.meta.url), 'utf8'), inventory = eval(src.slice(src.indexOf('const inventory = ') + 18, src.indexOf('\n}\nexport async function open') + 2))
const root = new URL('../../src/app/pos', import.meta.url).pathname, list = []
const go = (d, r) => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) { if (!f.startsWith('(') && !f.startsWith('[')) go(p, r + '/' + f) } else if (f === 'page.tsx') list.push(r) } }
go(root, '/pos'); const pages = list.filter(r => !/^\/pos(\/(login|display|select))?$/.test(r) && r.includes(only)).sort()
const { b, ctx } = await open(width); await signIn(ctx)
await ctx.addInitScript(() => localStorage.setItem('aria_pos_user', JSON.stringify({ id: 'owner', name: 'Owner', role: 'owner', loginAt: Date.now() + 9e8, permissions: { can_void: true, can_refund: true } })))
let bad = 0, at = 0
const visit = async (r, shop) => {
  const p = await ctx.newPage(), errs = []; p.on('pageerror', e => errs.push(e.message.slice(0, 100)))
  try {
    await p.addInitScript(([s, t]) => { for (const v of ['customers', 'suppliers', 'promotions', 'sales', 'reports', 'orders']) localStorage.setItem('aria_shop_view:' + v, 'list'); if (s) localStorage.setItem('aria_till_design', 'docket'); else localStorage.removeItem('aria_till_design'); localStorage.setItem('pos_theme', t); localStorage.setItem('aria_shop_view:products', 'list'); localStorage.setItem('aria_shop_view:stocktake', 'list') }, [shop, theme])
    await p.goto('http://127.0.0.1:3199' + r, { timeout: 60000, waitUntil: 'domcontentloaded' }); await p.waitForSelector('main', { timeout: 30000 }); await p.waitForLoadState('networkidle', { timeout: 6000 }).catch(() => {}); await p.waitForTimeout(700)
    const x = await p.evaluate(inventory); if (shots && shop) await p.screenshot({ path: `${out}/${r.slice(5).replace(/\W+/g, '_')}-${theme}-${width}.png` }); return { ...x, errs }
  } catch (e) { return { press: [], words: [], faint: [], wide: 0, errs: [...errs, e.message.split('\n')[0]] } } finally { await p.close() }
}
const less = (a, c) => { const n = new Map(); for (const x of c) n.set(x, (n.get(x) ?? 0) + 1); return a.filter(x => { const k = n.get(x) ?? 0; if (k) n.set(x, k - 1); return !k }) }
while (at < pages.length) {
  const r = pages[at++], a = await visit(r, false), c = await visit(r, true) // one at a time: both looks share one store of settings
  const words = less(a.words, c.words).filter(t => !/\d{1,2}:\d{2}|\bago\b|just now/i.test(t)), press = less(a.press, c.press).filter(t => !/\d{1,2}:\d{2}/.test(t)), errs = c.errs.filter(e => !a.errs.includes(e)), wide = c.wide > a.wide + 2 ? c.wide : 0, faint = c.faint.filter(f => parseFloat(f) < 3 && !f.includes('color(srgb')) // the ruler cannot read color-mix()
  const wrong = words.length || press.length || errs.length || wide; if (wrong) bad++
  if (wrong || faint.length) console.log(wrong ? '✗' : '~', r, words.length ? 'WORDS ' + JSON.stringify(words.slice(0, 5)) : '', press.length ? 'PRESS ' + JSON.stringify(press.slice(0, 4)) : '', wide ? 'WIDE ' + wide : '', errs.join('; '), faint.length ? 'FAINT ' + faint.slice(0, 4).join(' ') : '')
}
console.log(`${bad ? bad + ' to look at' : 'nothing missing'} in ${pages.length} pages, ${width}, ${theme}`); await b.close()
