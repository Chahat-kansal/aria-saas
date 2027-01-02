// RECIPE-COST — a recipe's cost on both recipe pages, in the real app on the pretend shop.
//   TURBO=1 bash scripts/phone-pass/start.sh &   then   node scripts/phone-pass/recipe-cost-flow.mjs --out <dir>
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { browser, database } from '../team-bars/lib.mjs'
const opt = (k, d) => { const i = process.argv.indexOf('--' + k); return i < 0 ? d : process.argv[i + 1] }
const out = opt('out', '/tmp/recipe-cost'), BASE = opt('base', 'http://127.0.0.1:3199'), FAKE = opt('fake', 'http://127.0.0.1:54399'), only = opt('only', ''), MANAGER = '99999999-9999-4999-8999-999999999999'
mkdirSync(out, { recursive: true }); const db = database(FAKE); await db.reset()
const staff = (await db.rows('staff_members')).find(s => s.portal_enabled), biz = (await db.rows('businesses'))[0], outlets = (await db.rows('pos_outlets')).sort((a, b) => Number(b.is_default) - Number(a.is_default))
await db.patch('businesses', `id=eq.${biz.id}`, { user_id: MANAGER, owner_phone: '0400 000 001' }) // the owner is another person, with their own login
await db.del('agent_settings', 'business_id=not.is.null'); for (const t of ['pos_temperature_logs', 'pos_audit_log']) await db.del(t, 'id=not.is.null')
const u = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`, ymd = (n = 0) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Melbourne' }).format(new Date(Date.now() - n * 864e5)), ago = m => new Date(Date.now() - m * 60000).toISOString()
let bad = 0, n = 0
const is = (what, got, want) => { if (JSON.stringify(got) !== JSON.stringify(want)) throw new Error(`${what}: ${JSON.stringify(got)}, wanted ${JSON.stringify(want)}`) }
const until = async (what, get, want) => { for (let i = 0; i < 40; i++) { if (JSON.stringify(await get()) === JSON.stringify(want)) return; await new Promise(r => setTimeout(r, 500)) } is(what, await get(), want) }
const look = async (p, name) => {
  await p.waitForTimeout(500); await p.screenshot({ path: `${out}/${String(++n).padStart(2, '0')}-${name}.png`, fullPage: true })
  const wrong = await p.evaluate(() => { const t = document.body.innerText, w = document.documentElement.scrollWidth - innerWidth, r = []
    if (w > 1) r.push(w + 'px too wide'); const odd = t.match(/\bundefined\b|\bNaN\b|\[object Object\]|Invalid Date|\bnull\b/g); if (odd) r.push('raw words ' + odd)
    for (const e of document.querySelectorAll('main button, main p, main input, main select')) { const b = e.getBoundingClientRect(); if (b.width && (b.right > innerWidth + 1 || b.left < -1)) r.push('cut off: ' + (e.textContent || e.tagName).slice(0, 40)) }
    return r })
  if (wrong.length) { bad++; console.log('LOOK', name, wrong.slice(0, 5).join(' | ')) }
}
const step = async (p, name, f) => { try { await f(); console.log('ok  ', name) } catch (e) { bad++; console.log('FAIL', name, '::', String(e.message).split('\n').slice(0, 6).join(' ')) } await look(p, name.replace(/\W+/g, '-').slice(0, 40)).catch(e => console.log('no picture', String(e.message).slice(0, 80))) }
const open = async (who, size = 'phone') => { const session = await (await fetch(FAKE + '/__session' + (who === 'boss' ? '?as=manager' : ''))).json(), w = await browser(BASE, FAKE, size, session), e = []; w.p.on('pageerror', x => { e.push(x.message); console.log('     page error:', x.message.slice(0, 200)) }); w.p.on('dialog', d => d.accept()); await w.p.addInitScript(() => addEventListener('DOMContentLoaded', () => { const x = document.createElement('style'); x.textContent = 'nextjs-portal{display:none}'; document.head.append(x) })); w.p.setDefaultTimeout(30000); return w }
const longDay = n => new Date(ymd(n) + 'T12:00:00Z').toLocaleDateString('en-AU', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
/** Opens a page and waits for its words. The development server can drop a piece of a page it is still building: then it is opened again. */
const arrive = async (w, path, words) => { for (let i = 0; ; i++) { await w.go(path); try { await w.p.getByText(words).first().waitFor({ timeout: 70000 }); return } catch (e) { if (i === 3) throw e } } }
const save = p => p.getByRole('button', { name: 'Save', exact: true }).click()

const o = await open('boss'), p = o.p, items = (await db.rows('pos_products')).sort((a, b) => a.name.localeCompare(b.name)), beans = items.find(i => /Beans/.test(i.name)), made = items.find(i => i.id !== beans.id && Number(i.price) > 3), r = (await db.rows('recipes'))[0]
await db.patch('pos_products', `id=eq.${beans.id}`, { unit: 'kg', price: 65, cost_price: null, track_stock: true, track_inventory: true, is_active: true }); await db.patch('pos_products', `id=eq.${made.id}`, { price: 5 })
await db.del('pos_outlet_inventory', `product_id=eq.${beans.id}`); await db.put('pos_outlet_inventory', { id: u(701), business_id: biz.id, outlet_id: outlets[0].id, product_id: beans.id, items_on_hand: 9, item_cost: 30 })
await db.del('recipe_ingredients', 'id=not.is.null'); await db.del('recipes', `id=neq.${r.id}`)
await db.patch('recipes', `id=eq.${r.id}`, { name: 'House flat white', is_active: true, deleted_at: null, category: 'coffee', serves: 1, yield_qty: null, total_cost: null, cost_cents: null, cost_per_serve: 0, margin: null, margin_percent: 100, menu_price: null, suggested_price: null, allergens: [], linked_product_id: made.id, product_id: made.id })
await db.put('recipe_ingredients', { id: u(700), business_id: biz.id, recipe_id: r.id, product_id: beans.id, ingredient_name: 'Beans', quantity: 20, unit: 'g', wastage_pct: 0, allergens: [], created_at: ago(2) })
await db.put('recipe_ingredients', { id: u(702), business_id: biz.id, recipe_id: r.id, product_id: null, ingredient_name: 'Milk', quantity: 200, unit: 'ml', wastage_pct: 0, allergens: [], created_at: ago(1) })
const lines = async () => (await db.rows('recipe_ingredients')).map(i => [i.ingredient_name, i.cost_per_unit === null ? null : Number(i.cost_per_unit)]).sort(), saved = async () => { const x = (await db.rows('recipes'))[0]; return [x.total_cost, x.margin].map(v => (v === null ? null : +Number(v).toFixed(2))) }
await step(p, 'page: unknown is said, no 100 percent', async () => { await arrive(o, '/dashboard/recipes', 'House flat white'); await p.getByText('No cost yet: Beans, Milk').waitFor(); is('100%', await p.getByText('100%').count(), 0) })
await step(p, 'recalculate: beans from the delivery, milk still unknown', async () => { await p.getByRole('button', { name: 'Detail', exact: true }).click(); await p.getByRole('button', { name: /Recalculate costs/ }).click(); await until('lines', lines, [['Beans', 0.03], ['Milk', null]]); await until('totals', saved, [null, null]); await p.getByText(/No cost yet for Milk/).waitFor() })
await step(p, 'edit: milk gets a cost', async () => { await p.getByRole('button', { name: 'Edit recipe' }).click(); await p.getByText('Cost so far (1 with no cost)').waitFor(); await p.getByText('Line cost: not known yet').waitFor(); await p.getByPlaceholder('Cost/unit A$').nth(1).fill('0.002'); await p.getByText('Total recipe cost').waitFor(); await p.getByText('Total recipe cost').scrollIntoViewIfNeeded(); await p.screenshot({ path: `${out}/form.png` }) })
await step(p, 'save: total and margin follow at once', async () => { await p.getByRole('button', { name: /^(Save|Update)/ }).last().click(); await until('totals', saved, [1, 80]); await p.getByText('80%').first().waitFor(); await p.getByText('Total cost: A$1.00').waitFor() })
await step(p, 'till recipes page: the same figures', async () => { await o.c.addInitScript(() => localStorage.setItem('aria_pos_user', JSON.stringify({ id: 'owner', name: 'Owner', role: 'owner', loginAt: Date.now() + 9 * 86400000, permissions: { can_void: true, can_refund: true } }))); await arrive(o, '/pos/recipes', 'House flat white'); await p.getByText('80% margin').waitFor(); await p.getByText('House flat white').click(); await p.getByText('A$0.002 / ml').waitFor() })
await o.close()
console.log(bad ? bad + ' to look at' : 'all steps passed'); process.exit(bad ? 1 : 0)
