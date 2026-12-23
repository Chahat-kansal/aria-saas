// POS-2 — the till in a real browser against the pretend database: what tabs-flow.mjs and till-flow.mjs share.
import { mkdirSync } from 'node:fs'
import chromiumPack from '@sparticuz/chromium'
import { chromium } from 'playwright-core'
const opt = (k, d) => { const i = process.argv.indexOf('--' + k); return i < 0 ? d : process.argv[i + 1] }
const out = opt('out', '/tmp/till-flow'), BASE = opt('base', 'http://127.0.0.1:3199'), FAKE = opt('fake', 'http://127.0.0.1:54399'), theme = opt('theme', 'dark'), width = Number(opt('width', '384'))
mkdirSync(out, { recursive: true })
await fetch(FAKE + '/__reset', { method: 'POST', body: '{}' })
for (const t of ['pos_online_orders', 'pos_product_modifier_groups', 'pos_variant_groups', 'pos_product_variants', 'pos_product_modifiers', 'pos_modifiers']) await fetch(FAKE + `/rest/v1/${t}?id=not.is.null`, { method: 'DELETE', headers: { apikey: 'stub' } })
await fetch(FAKE + '/rest/v1/pos_products?id=not.is.null', { method: 'PATCH', headers: { apikey: 'stub', 'content-type': 'application/json' }, body: JSON.stringify({ serial_tracked: false, is_weight_based: false, is_age_restricted: false, is_schedule_drug: false, requires_script: false, agent_bundle_product_id: null, agent_upsell_product_id: null, status: 'active', stock_quantity: 40, kds_station: 'kitchen', gst_exempt: false, tax_code_id: null }) })
const s = await (await fetch(FAKE + '/__session')).json(); s.expires_at = Math.round(Date.now() / 1000) + 30 * 86400 // a flow may set the clock forward
const b = await chromium.launch({ executablePath: await chromiumPack.executablePath(), args: chromiumPack.args.filter(a => !/disable-web-security|single-process|no-zygote/.test(a)), headless: true })
const c = await b.newContext({ viewport: { width, height: 812 }, deviceScaleFactor: 1, hasTouch: true, isMobile: width < 600, timezoneId: 'Australia/Melbourne', locale: 'en-AU', reducedMotion: 'reduce', serviceWorkers: 'block', bypassCSP: true })
await c.addCookies([{ name: 'sb-127-auth-token', value: 'base64-' + Buffer.from(JSON.stringify(s)).toString('base64url'), url: BASE }])
await c.addInitScript(t => { localStorage.setItem('pos_theme', t); localStorage.setItem('aria-theme', t); localStorage.setItem('aria_pos_user', JSON.stringify({ id: 'owner', name: 'Owner', role: 'owner', loginAt: Date.now() + 9 * 86400000, permissions: { can_void: true, can_refund: true } })) }, theme)
await c.route('**/*', r => (/^(data|blob):/.test(r.request().url()) || r.request().url().startsWith(BASE) || r.request().url().startsWith(FAKE) ? r.continue() : r.abort()))
await c.route('**/api/pos/variants**', r => r.fulfill({ json: { variants: [], modifiers: [], variantGroups: [] } })) // the made-up options would stand in front of every tap
await c.route('**/api/pos/products/*/modifiers', r => r.fulfill({ json: { groups: [] } }))
await c.route('**/api/pos/product-modifier-groups/bulk**', r => r.fulfill({ json: { cache: Object.fromEntries((new URL(r.request().url()).searchParams.get('product_ids') ?? '').split(',').map(i => [i, { hasModifiers: false, hasVariants: false }])), modifierGroups: {} } }))
const p = await c.newPage(); p.setDefaultTimeout(20000)
p.on('pageerror', e => console.log('     page error:', String(e.message).slice(0, 200)))
await p.addInitScript(() => addEventListener('DOMContentLoaded', () => { const x = document.createElement('style'); x.textContent = 'nextjs-portal{display:none} *,*::before,*::after{backdrop-filter:none!important;-webkit-backdrop-filter:none!important;animation:none!important;transition:none!important;filter:none!important}'; document.head.append(x) }))
p.on('dialog', d => { console.log('     dialog:', d.message().slice(0, 160)); d.accept() })
let n = 0, bad = 0
const shot = async name => { await p.waitForTimeout(400); await p.screenshot({ path: `${out}/${String(++n).padStart(2, '0')}-${name}.png` }) }
const step = async (name, f) => { try { await f(); console.log('ok  ', name) } catch (e) { bad++; console.log('FAIL', name, '::', String(e.message).split('\n').slice(0, 14).join(' ')); await shot('FAILED').catch(() => {}); if (!process.argv.includes('--all')) process.exit(1) } await shot(name.replace(/\W+/g, '-').slice(0, 40)).catch(() => {}) }
const tap = async (text, nth = 0) => { const l = p.getByRole('button', { name: text }).nth(nth); await l.scrollIntoViewIfNeeded(); await l.click() }
const see = t => p.getByText(t).first().waitFor()
const rows = async (t, q = '') => (await fetch(`${FAKE}/rest/v1/${t}?select=*${q}`, { headers: { apikey: 'stub' } })).json()
const until = async (what, get, want) => { for (let i = 0; i < 40; i++) { if (JSON.stringify(await get()) === JSON.stringify(want)) return; await p.waitForTimeout(500) } is(what, await get(), want) }
const is = (what, got, want) => { if (JSON.stringify(got) !== JSON.stringify(want)) throw new Error(`${what}: ${JSON.stringify(got)}, wanted ${JSON.stringify(want)}`) }
const small = () => p.evaluate(() => [...document.querySelectorAll('[data-added="pos-2"] button, [data-added="pos-2"] input')].filter(e => e.offsetParent && e.getBoundingClientRect().height < 43.5).map(e => e.textContent + ' ' + Math.round(e.getBoundingClientRect().height)))
const add = async k => { if (width < 768) await tap(/Products/); await p.locator('[data-product-id]').nth(k).click(); await p.waitForTimeout(900); const go = p.getByRole('button', { name: /Add to (cart|order)/i }); if (await go.count()) await go.first().click(); if (width < 768) await tap(/Cart \(/) }

const finish = async () => { console.log(bad ? bad + ' failed' : 'all steps passed'); await b.close(); process.exit(bad ? 1 : 0) }
export { p, c, b, out, width, theme, BASE, FAKE, shot, step, tap, see, rows, until, is, small, add, finish }
