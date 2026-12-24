// EXTERNAL-LINKS — shared helpers: a browser with no owner sign-in, the pretend database, and seeds per kind of shop.
// Start the app first: STRIPE_SECRET_KEY=sk_test_stub APP_PORT=3799 FAKE_PORT=54799 bash scripts/phone-pass/start.sh
import { createHash } from 'node:crypto'
import chromiumPack from '@sparticuz/chromium'
import { chromium } from 'playwright-core'
export const BASE = process.env.BASE ?? 'http://127.0.0.1:3799', FAKE = process.env.FAKE ?? 'http://127.0.0.1:54799'
export const BIZ = '11111111-1111-4111-8111-111111111111', OUTLET = '33333333-3333-4333-8333-333333333333', SLUG = 'sip-test'
export const id = (t, i) => { let h = 2166136261; for (const c of t) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619) } return `${(h >>> 0).toString(16).padStart(8, '0')}-0000-4000-8000-${String(i + 1).padStart(12, '0')}` }
export const sha = s => createHash('sha256').update(s).digest('hex')
export async function rest(path, method = 'GET', body) {
  const r = await fetch(FAKE + (path.startsWith('/') ? path : '/rest/v1/' + path), { method, headers: { 'Content-Type': 'application/json', Prefer: 'return=representation' }, body: body === undefined ? undefined : JSON.stringify(body) })
  const t = await r.text(); let d; try { d = JSON.parse(t) } catch { d = t }
  if (!r.ok) throw new Error(`${method} ${path}: ${t.slice(0, 200)}`)
  return d
}
export const clear = async (...ts) => { for (const t of ts) await rest(`${t}?${t === 'pos_loyalty_config' ? 'business_id' : 'id'}=not.is.null`, 'DELETE').catch(() => {}) }
export const writes = async () => (await rest('/__log')).filter(x => x.write)
export const refused = async () => (await rest('/__log')).filter(x => x.error)

const SHOPS = {
  cafe: { name: 'Sip & Savour Café', industry: 'cafe', cats: ['Coffee', 'All Day Breakfast', 'Bakery'], items: [['Flat White', 5], ['Iced Long Black', 5.5], ['Chai Latte', 6], ['Smashed Avocado on Sourdough with Whipped Feta and Dukkah', 22], ['Bacon & Egg Roll', 14], ['House-Made Granola', 17.5], ['Almond Croissant', 7.5], ['Banana Bread', 7], ['Lemon Tart', 9]] },
  liquor: { name: 'Corner Cellars', industry: 'liquor', cats: ['Red Wine', 'Beer', 'Spirits'], items: [['Barossa Shiraz 750ml', 24], ['Mornington Pinot Noir 750ml', 38], ['Coonawarra Cabernet Sauvignon Reserve Limited Release 750ml', 65], ['Pale Ale 6 x 375ml', 26], ['Lager 24 x 330ml', 62], ['Hazy IPA 4 x 440ml', 29], ['London Dry Gin 700ml', 72], ['Blended Whisky 700ml', 49], ['Spiced Rum 700ml', 58]] },
  retail: { name: 'Hill Street Homewares', industry: 'retail', cats: ['Kitchen', 'Candles', 'Gifts'], items: [['Oak Chopping Board', 49], ['Linen Tea Towel', 18], ['Ceramic Mixing Bowl with Pouring Lip, Large', 65], ['Fig & Cedar Candle', 42], ['Beeswax Tapers, Pair', 22], ['Travel Candle', 19], ['Card Set', 15], ['Leather Keyring', 25], ['Gift Wrap', 6]] },
}
/** One shop with a real-looking range: item 2 sold out, item 5 no picture, options on the first item of a cafe. */
export async function seed(kind = 'cafe', over = {}) {
  const s = SHOPS[kind]
  await rest('/__reset', 'POST', {})
  await rest(`businesses?id=eq.${BIZ}`, 'PATCH', { name: s.name, industry: s.industry, business_subtype: s.industry, ...over.business })
  await clear('pos_products', 'pos_categories', 'pos_modifier_groups', 'pos_modifiers', 'pos_product_modifier_groups', 'pos_online_orders', 'menu_configs', 'cx_sessions', 'cx_otp_codes', 'loyalty_identity', 'pos_loyalty_transactions')
  await rest('menu_configs', 'POST', { business_id: BIZ, menu_key: 'main', menu_label: 'Main menu', is_default: true, is_published: true, template_id: 'editorial', brand_kit: {}, section_order: [], item_overrides: {}, background_id: 'none' })
  await rest('pos_categories', 'POST', s.cats.map((name, i) => ({ id: id('pos_categories', i), business_id: BIZ, name, sort_order: i, is_active: true })))
  await rest('pos_products', 'POST', s.items.map(([name, price], i) => ({ id: id('pos_products', i), business_id: BIZ, name, price, category: s.cats[Math.floor(i / 3)], category_id: id('pos_categories', Math.floor(i / 3)), is_active: true, status: null, ordering_mode: 'standard', is_vegan: false, is_vegetarian: false, is_gluten_free: false, allergens: [], track_inventory: true, track_stock: true, stock_quantity: i === 1 ? 0 : 20, reorder_point: 5, show_online: true, sort_order: i, barcode: '93' + (10000000000 + i), sku: 'SKU-' + i, description: i % 2 ? null : 'Made with care and priced fairly.', created_at: new Date().toISOString() })))
  if (kind === 'cafe') {
    await rest('pos_modifier_groups', 'POST', [{ id: id('mg', 0), business_id: BIZ, name: 'Size', is_required: true, min_selections: 1, max_selections: 1, selection_type: 'single' }, { id: id('mg', 1), business_id: BIZ, name: 'Milk', is_required: false, min_selections: 0, max_selections: 1, selection_type: 'single' }])
    await rest('pos_modifiers', 'POST', [['Regular', 0, 0], ['Large', 80, 0], ['Full cream', 0, 1], ['Oat', 70, 1]].map(([name, price_cents, g], i) => ({ id: id('mod', i), business_id: BIZ, group_id: id('mg', g), name, price_cents, is_active: true, display_order: i })))
    await rest('pos_product_modifier_groups', 'POST', [0, 1].map(g => ({ business_id: BIZ, product_id: id('pos_products', 0), group_id: id('mg', g), display_order: g, override_required: null })))
  }
  await clear('pos_online_settings')
  await rest('pos_online_settings', 'POST', { business_id: BIZ, enabled: true, accept_orders: true, pickup_enabled: true, delivery_enabled: true, delivery_fee: 6, min_order_amount: 0, prep_time_minutes: 15, ...over.online })
  // Every day open unless asked: the tests must pass on Christmas Eve at midnight too.
  await rest('business_hours?day_of_week=gte.0', 'PATCH', { open_time: '00:00:00', close_time: '23:59:00', is_closed: false, ...over.hours })
}
/** A signed-in customer, the way /api/cx/[slug]/auth leaves one. */
export async function customer({ phone = '+61400000123', name = 'Aashi Gupta', points = 340 } = {}) {
  await rest('loyalty_identity', 'POST', { id: id('ident', 0), phone, email: 'aashi@example.com' })
  await rest('cx_sessions', 'POST', { id: id('cxs', 0), loyalty_identity_id: id('ident', 0), business_id: BIZ, token_hash: sha('demo-token'), expires_at: new Date(Date.now() + 864e5).toISOString() })
  await rest('pos_customers', 'POST', { id: id('me', 0), business_id: BIZ, loyalty_identity_id: id('ident', 0), name, phone, email: 'aashi@example.com', points_balance: points, loyalty_points: points, stamps_count: 3 })
  return { name: 'cx_session', value: 'demo-token', url: BASE }
}
let browser
export async function open(w = 384, { dark = false, cookies = [], slow = 0, owner = false } = {}) {
  await browser?.close().catch(() => {})
  const args = chromiumPack.args.filter(a => !/disable-web-security|single-process|no-zygote/.test(a))
  for (let n = 1; ; n++) try { browser = await chromium.launch({ executablePath: await chromiumPack.executablePath(), args, headless: true }); break } catch (e) { if (n > 3) throw e; await new Promise(r => setTimeout(r, 2000)) }
  const c = await browser.newContext({ viewport: { width: w, height: w < 500 ? 832 : 1100 }, hasTouch: true, isMobile: w < 500, timezoneId: 'Australia/Melbourne', locale: 'en-AU', reducedMotion: 'reduce', serviceWorkers: 'block', bypassCSP: true, colorScheme: dark ? 'dark' : 'light' })
  if (owner) { const s = await rest('/__session'); cookies = [...cookies, { name: 'sb-127-auth-token', value: 'base64-' + Buffer.from(JSON.stringify(s)).toString('base64url'), url: BASE }] }
  if (cookies.length) await c.addCookies(cookies)
  await c.route('**/*', async r => { const u = r.request().url(); if (/^(data|blob):/.test(u) || u.startsWith(BASE) || u.startsWith(FAKE)) { if (slow && /\/api\//.test(u)) await new Promise(x => setTimeout(x, slow)); return r.continue() } return r.abort() })
  const p = await c.newPage(); p.setDefaultTimeout(12_000)
  const errs = [], bad = []
  p.on('pageerror', e => { if (!/Lock broken|steal|context is sandboxed/.test(e.message)) errs.push(e.message.slice(0, 200)) })
  p.on('response', r => { if (r.status() >= 400 && r.url().startsWith(BASE)) bad.push(r.status() + ' ' + r.request().method() + ' ' + r.url().replace(BASE, '').slice(0, 90)) })
  return { p, c, errs, bad, go: async (path, wait = 900) => { for (let n = 0; ; n++) try { await p.goto(BASE + path, { waitUntil: 'domcontentloaded', timeout: 240_000 }); break } catch (e) { if (n > 4 || !/ERR_(EMPTY|CONNECTION|ABORTED)/.test(e.message)) throw e; await new Promise(r => setTimeout(r, 6000)) } // the dev server restarts itself when it runs out of memory
    await p.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {}); await p.waitForTimeout(wait) } }
}
export const close = () => browser?.close().catch(() => {})
/** What a person would trip on: sideways scroll, words cut off, words too faint, small targets, raw values, tiny field text (iPhones zoom under 16px). */
export const facts = `(() => { const vw = innerWidth
  const seen = e => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return r.width > 4 && r.height > 4 && s.visibility !== 'hidden' && s.display !== 'none' && Number(s.opacity) > 0.05 && r.right > 0 && r.left < vw && !e.closest('nextjs-portal') }
  const rgb = c => { const m = c.match(/[\\d.]+/g); return m ? [+m[0], +m[1], +m[2], m[3] === undefined ? 1 : +m[3]] : [0, 0, 0, 0] }
  const lum = c => { const f = c.slice(0, 3).map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }); return 0.2126 * f[0] + 0.7152 * f[1] + 0.0722 * f[2] }
  const mix = (t, b) => [0, 1, 2].map(i => t[i] * t[3] + b[i] * (1 - t[3]))
  const behind = e => { const st = []; for (let p = e; p; p = p.parentElement) { const s = getComputedStyle(p); if (s.backgroundImage !== 'none') return null; const c = rgb(s.backgroundColor); if (c[3] > 0) st.push(c); if (c[3] === 1) break } let b = [255, 255, 255]; for (const c of st.reverse()) b = mix(c, b); return b }
  const own = e => [...e.childNodes].some(n => n.nodeType === 3 && /[\\w$]{2}/.test(n.textContent))
  const all = [...document.querySelectorAll('body *')].filter(seen)
  const low = all.filter(e => own(e) && !e.closest('button:disabled')).map(e => { const b = behind(e); if (!b) return null; const s = getComputedStyle(e), t = mix(rgb(s.color), b), x = lum(t), y = lum(b), r = (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05), big = parseFloat(s.fontSize) >= 24 || (parseFloat(s.fontSize) >= 18.6 && +s.fontWeight >= 700); return r < (big ? 3 : 4.5) ? r.toFixed(1) + ' ' + e.textContent.trim().slice(0, 30) : null }).filter(Boolean)
  const cut = all.filter(e => own(e) && e.getBoundingClientRect().right > vw + 2).filter(e => { for (let p = e.parentElement; p; p = p.parentElement) if (/(auto|scroll)/.test(getComputedStyle(p).overflowX) && p !== document.body && p !== document.documentElement) return false; return true }).map(e => e.textContent.trim().slice(0, 40))
  const ctl = all.filter(e => e.matches('button,a[href],[role=button],select,input:not([type=hidden]):not([type=checkbox]):not([type=radio])'))
  const name = e => (e.getAttribute('aria-label') || e.innerText || e.placeholder || e.title || e.querySelector('img')?.alt || '').replace(/\\s+/g, ' ').trim().slice(0, 34)
  const text = document.body.innerText
  return { title: document.title, h: (document.querySelector('h1,h2')?.textContent ?? '').trim().slice(0, 60), over: Math.max(0, document.documentElement.scrollWidth - vw), cut: [...new Set(cut)].slice(0, 6), low: [...new Set(low)].slice(0, 12),
    small: ctl.filter(e => { const r = e.getBoundingClientRect(); return r.height < 39.5 && !(e.tagName === 'A' && getComputedStyle(e).display === 'inline') }).map(e => name(e) + ' ' + Math.round(e.getBoundingClientRect().height)).slice(0, 14), nameless: ctl.filter(e => !name(e) && !e.labels?.length).map(e => e.outerHTML.slice(0, 90)).slice(0, 6),
    zoom: ctl.filter(e => e.matches('input,select,textarea') && parseFloat(getComputedStyle(e).fontSize) < 16).length, tiny: [...new Set(all.filter(e => own(e) && parseFloat(getComputedStyle(e).fontSize) < 11).map(e => e.textContent.trim().slice(0, 24)))].slice(0, 6),
    raw: (text.match(/\\b(undefined|NaN|\\[object Object\\]|Invalid Date|Infinity|null)\\b|\\d{4}-\\d\\d-\\d\\d(T[\\d:.]+Z?)?/g) ?? []).slice(0, 5), text, controls: ctl.map(name).filter(Boolean) } })()`
