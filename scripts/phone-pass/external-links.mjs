// EXTERNAL-LINKS — opens every page a customer, a staff member or a shop screen can open and lists what is broken: a crash, a call that
// failed, a link to nowhere, a missing picture, "undefined" on the page, a page wider than the phone. Changes nothing.
//   node scripts/phone-pass/external-links.mjs [--out dir] [--only text] [--width 390] [--guest] [--live '{…ids}' --base https://… (reads only)]     (scripts/phone-pass/start.sh must be running)
import { createHash } from 'node:crypto'
import { mkdirSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'
const { chromium } = createRequire(import.meta.url)('@playwright/test')
const opt = (k, d) => { const i = process.argv.indexOf('--' + k); return i < 0 ? d : process.argv[i + 1] }, guest = process.argv.includes('--guest')
const out = opt('out', '/tmp/ext'), only = opt('only', ''), W = Number(opt('width', 390)), BASE = opt('base', 'http://127.0.0.1:3199'), FAKE = opt('fake', 'http://127.0.0.1:54399'), REST = FAKE + '/rest/v1/'
mkdirSync(out, { recursive: true })
const H = { apikey: 'stub', 'content-type': 'application/json', prefer: 'return=representation' }, get = p => fetch(REST + p, { headers: H }).then(r => r.json()).catch(() => []), patch = (p, b) => fetch(REST + p, { method: 'PATCH', headers: H, body: JSON.stringify(b) }).then(r => r.ok || console.log('setup failed', p, r.status))
const one = async (t, c = 'id') => (await get(`${t}?select=${c}&limit=1`))[0]?.[c]
const live = opt('live', null) && JSON.parse(opt('live'))
const biz = live?.biz ?? (await get('businesses?select=id,slug&limit=1'))[0], cxs = live ? null : (await get('cx_sessions?select=id,loyalty_identity_id&limit=1'))[0], me = live ? null : await one('pos_customers')
if (!live) {
await patch('cx_sessions?id=eq.' + cxs.id, { token_hash: createHash('sha256').update('visitor').digest('hex'), revoked_at: null, expires_at: '2099-01-01T00:00:00Z' })
await patch('pos_customers?id=eq.' + me, { loyalty_identity_id: cxs.loyalty_identity_id })
}
const S = biz.slug, id = live?.id ?? { product: await one('pos_products'), outlet: await one('pos_outlets'), post: await one('community_posts'), stream: await one('community_live_streams'), sale: await one('pos_sales'), run: await one('pay_runs'), order: await one('pos_online_orders', 'order_number'), track: await one('pos_parcel_tracking', 'tracking_number'), item: await one('marketplace_listings'), person: await one('community_members'), tok: await one('bookings', 'booking_token'), menu: await one('menu_configs', 'menu_key') }
const root = fileURLToPath(new URL('../../src/app/', import.meta.url)), found = []
const go = (d, r) => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) go(p, r + '/' + f); else if (f === 'page.tsx') found.push(r) } }
for (const d of ['[slug]', 'menu', 'book', 'store', 'loyalty', 'community', 'staff', 'staff-portal', 'inventory', 'owner', 'download', 'kiosk', 'kiosk-tablet', 'display', 'pickup-display', 'receipt', 'track', 'invoice', 'quote', 'in-store', 'shared', 'share', 'jobs', 'join', 'install-chat']) try { go(join(root, d), '/' + d) } catch { /* not there */ }
const fill = r => r.replace('/community/posts/[id]', '/community/posts/' + id.post).replace('/community/market/[id]', '/community/market/' + id.item).replace('/community/u/[id]', '/community/u/' + id.person).replace('/item/[id]', '/item/' + id.product).replace('[stream_id]', id.stream).replace('[outlet_id]', id.outlet).replace('[sale_id]', id.sale).replace('[run_id]', id.run).replace('[orderNumber]', id.order).replace('[tracking_number]', id.track).replace('[menu_key]', id.menu ?? 'main').replace('/community/dm/[businessId]', '/community/dm/' + biz.id).replace('[business_id]', biz.id).replace('[token]', id.tok).replace('[slug]', S)
const list = [...new Set(found.sort().map(fill))].filter(r => !only || only.split(',').some(o => r.includes(o)))
const s = live ? null : await (await fetch(FAKE + '/__session')).json()
let b, ctx; const open = async () => {
  await b?.close().catch(() => {}); b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'], ...(live && process.env.HTTPS_PROXY ? { proxy: { server: process.env.HTTPS_PROXY } } : {}) })
  ctx = await b.newContext({ viewport: { width: W, height: W < 600 ? 844 : 800 }, isMobile: W < 600, hasTouch: W < 600, bypassCSP: true, serviceWorkers: 'block', reducedMotion: 'reduce', timezoneId: 'Australia/Melbourne', locale: 'en-AU', ignoreHTTPSErrors: false })
  if (!guest) await ctx.addCookies([{ name: 'sb-127-auth-token', value: 'base64-' + Buffer.from(JSON.stringify(s)).toString('base64url'), url: BASE }, { name: 'cx_session', value: 'visitor', url: BASE }])
  await ctx.route('**/*', r => live ? (r.request().method() === 'GET' ? r.continue() : r.abort()) : (/^(data|blob):/.test(r.request().url()) || r.request().url().startsWith(BASE) || r.request().url().startsWith(FAKE) ? r.continue() : r.abort()))
}
const links = new Map(); let bad = 0
for (const [i, r] of list.entries()) {
  if (i % 10 === 0) await open()
  const p = await ctx.newPage(), wrong = new Set(), short = u => u.replace(BASE, '').replace(FAKE, '[db]').slice(0, 130)
  p.on('pageerror', e => wrong.add('crash: ' + e.message.slice(0, 160))); p.on('console', m => m.type() === 'error' && !/Failed to load resource|net::ERR_FAILED|ERR_BLOCKED/.test(m.text()) && wrong.add('console: ' + m.text().slice(0, 160)))
  p.on('response', x => x.status() >= 400 && wrong.add(`${x.status()} ${x.request().method()} ${short(x.url())}`))
  let seen = ''
  try {
    await p.goto(BASE + r, { waitUntil: 'domcontentloaded', timeout: 40000 }); await p.waitForTimeout(Number(opt('wait', 2600)))
    const f = await p.evaluate(() => {
      const t = document.body.innerText, vw = document.documentElement.clientWidth, shown = e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 }
      return { t: t.replace(/\s+/g, ' ').trim(), odd: (t.match(/\b(undefined|NaN|Invalid Date|\[object Object\])\b.{0,30}|\bnull\b.{0,20}/g) ?? []).slice(0, 3), wide: document.documentElement.scrollWidth > vw + 1 ? document.documentElement.scrollWidth : 0, pics: [...document.images].filter(m => m.complete && !m.naturalWidth && shown(m) && m.src.startsWith(location.origin)).map(m => m.src), a: [...document.querySelectorAll('a[href]')].filter(shown).map(a => [a.getAttribute('href'), a.href, a.innerText.trim().slice(0, 30)]) }
    })
    seen = f.t; const at = p.url().replace(BASE, '')
    if (at.split('?')[0] !== r) wrong.add('goes to ' + at.slice(0, 80)); f.odd.forEach(o => wrong.add('says: ' + o)); if (f.wide) wrong.add(`page is ${f.wide} wide in ${W}`); f.pics.forEach(x => wrong.add('missing picture ' + short(x)))
    if (f.t.length < 25) wrong.add('almost empty: "' + f.t + '"'); if (/something went wrong|application error|could not be found|page not found|try again/i.test(f.t)) wrong.add('says: ' + f.t.match(/.{0,50}(something went wrong|application error|could not be found|page not found|try again).{0,40}/i)[0])
    for (const [raw, full, label] of f.a) if (raw === '#' || raw === '') wrong.add('dead link "' + label + '"'); else if (full.startsWith(BASE) && !full.includes('#')) links.set(full.split('?')[0], links.get(full.split('?')[0]) ?? r + ' "' + label + '"')
  } catch (e) { wrong.add('did not open: ' + e.message.split('\n')[0].slice(0, 120)) }
  await p.screenshot({ path: `${out}/${guest ? 'g' : 's'}${W}-${r.replace(/\W+/g, '_').slice(0, 80)}.jpg`, type: 'jpeg', quality: 55 }).catch(() => {}); await p.close().catch(() => {})
  if (wrong.size) { bad++; console.log('\n' + r); for (const w of wrong) console.log('   ' + w) }
}
await b?.close()
for (const [u, from] of links) { const r = await fetch(u, { redirect: 'manual', headers: { cookie: guest ? '' : 'cx_session=visitor' } }).catch(() => null); if (!r || r.status >= 400) { bad++; console.log(`\nlink ${u.replace(BASE, '')} answers ${r?.status ?? 'nothing'}, on ${from}`) } }
console.log(`\n${list.length} pages, ${links.size} links, ${bad} to look at`)
