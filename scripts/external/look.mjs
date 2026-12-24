// node scripts/external/look.mjs [--shop cafe|liquor|retail] [--w 384] [--dark] [--me] [--out dir] [--full] [--text] [--keep] path …
import { mkdirSync } from 'node:fs'
import { open, close, facts, seed, customer, BASE } from './lib.mjs'
const a = process.argv.slice(2), flag = k => { const i = a.indexOf('--' + k); if (i < 0) return false; a.splice(i, 1); return true }, opt = (k, d) => { const i = a.indexOf('--' + k); return i < 0 ? d : a.splice(i, 2)[1] }
const shop = opt('shop', 'cafe'), w = Number(opt('w', '384')), out = opt('out', '/tmp/ext/shots'), dark = flag('dark'), me = flag('me'), full = flag('full'), text = flag('text'), keep = flag('keep'), tag = opt('tag', '')
mkdirSync(out, { recursive: true })
if (!keep) await seed(shop)
const cookies = me ? (keep ? [{ name: 'cx_session', value: 'demo-token', url: BASE }] : [await customer()]) : []
for (const path of a) {
  const { p, errs, bad, go } = await open(w, { dark, cookies })
  try {
    await go(path)
    const f = await p.evaluate(facts), file = `${out}/${(path.split('?')[0].replace(/[0-9a-f]{8}-[0-9a-f-]{27,}/g, 'id').replace(/\W+/g, '_') || 'root')}-${w}${dark ? '-dark' : ''}${shop === 'cafe' ? '' : '-' + shop}${tag}.jpg`
    await p.screenshot({ path: file, type: 'jpeg', quality: 80, fullPage: full, timeout: 60_000 })
    const { text: t, controls, ...m } = f
    console.log('## ' + path, p.url().replace(BASE, '') === path ? '' : '-> ' + p.url().replace(BASE, ''), '\n', JSON.stringify(Object.fromEntries(Object.entries(m).filter(([, v]) => v && v.length !== 0))), errs.length ? '\n ERR ' + [...new Set(errs)].join(' | ') : '', bad.length ? '\n BAD ' + [...new Set(bad)].join(' | ') : '')
    if (text) console.log(' TEXT ' + t.replace(/\n+/g, ' / ').slice(0, 1800), '\n CTL ' + controls.join(' | ').slice(0, 900))
  } catch (e) { console.log('## ' + path + ' CRASH ' + String(e.message).split('\n')[0]) }
}
await close()
