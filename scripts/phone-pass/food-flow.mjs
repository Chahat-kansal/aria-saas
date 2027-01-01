// MS-FOOD — the food safety record, the sick-day hand-over and a recipe edit, in the real app on the pretend shop, 384 wide.
//   ARIA_FRACTIONAL_STOCK=on bash scripts/phone-pass/start.sh &   then   node scripts/phone-pass/food-flow.mjs --out <dir>
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { browser, database } from '../team-bars/lib.mjs'
const opt = (k, d) => { const i = process.argv.indexOf('--' + k); return i < 0 ? d : process.argv[i + 1] }
const out = opt('out', '/tmp/food-flow'), BASE = opt('base', 'http://127.0.0.1:3199'), FAKE = opt('fake', 'http://127.0.0.1:54399'), only = opt('only', ''), MANAGER = '99999999-9999-4999-8999-999999999999'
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
const checks = async () => (await db.rows('pos_audit_log', '&action=eq.food_check')).map(r => r.metadata.check)
const all = !only

if (all || only.includes('food')) {
  // The owner sets the list for the main shop.
  const o = await open('boss')
  await step(o.p, 'owner: nothing set up', async () => { await arrive(o, '/dashboard/compliance/food', 'Nothing is on the list yet') })
  await step(o.p, 'owner: the list', async () => { await o.p.getByRole('button', { name: 'What we check' }).click(); await o.p.getByRole('button', { name: 'Add a place' }).click(); await o.p.getByLabel('Name').fill('Under-bench fridge'); await o.p.getByRole('button', { name: 'Add a place' }).click(); await o.p.getByLabel('Name').nth(1).fill('Bain-marie'); await o.p.getByLabel('Kind').nth(1).selectOption('hot'); await o.p.getByRole('button', { name: 'Add a job' }).click(); await o.p.getByLabel('Job').fill('Sanitise the prep bench') })
  await step(o.p, 'owner: saved', async () => { await o.p.getByRole('button', { name: 'Save the list' }).click(); await o.p.getByText('Saved. Today is checked').waitFor() })
  // That list is made a week old, and a week of checks is put in, with one day left empty.
  const doc = (await db.rows('agent_settings', '&agent_type=eq.food_safety'))[0], v = doc.config.versions[0]; await db.patch('agent_settings', `agent_type=eq.food_safety`, { config: { versions: [{ ...v, from: ymd(7) }] } }); is('the list is for the main shop', v.site, outlets[0].id)
  const put = (id, d, check, by = 'Ben Lee') => { const at = ago(d * 1440); return db.put('pos_audit_log', { id: u(id), business_id: biz.id, action: 'food_check', created_at: at, metadata: { check: { id: u(id), at, made_at: at, site: outlets[0].id, ...check }, by, source: 'food_record' } }) }
  for (const d of [1, 2, 4, 5, 6]) { await put(100 + d, d, { kind: 'temp', on: v.places[0].id, name: 'Under-bench fridge', side: 'cold', limit: 5, reading: Math.round(31 + d * 2) / 10 }); await put(200 + d, d, { kind: 'temp', on: v.places[1].id, name: 'Bain-marie', side: 'hot', limit: 60, reading: 63 }); await put(300 + d, d, { kind: 'clean', on: v.tasks[0].id, name: 'Sanitise the prep bench' }) }

  const w = await open('staff'), p = w.p, fridge = () => p.locator('div').filter({ hasText: /^Under-bench fridge/ }).getByRole('button', { name: /Write down|Again/ }).first()
  await step(p, 'staff: the way in', async () => { await arrive(w, '/staff/portal/documents', 'Food safety checks'); await p.getByText('Food safety checks').click(); await p.getByText('Signed in as').waitFor({ timeout: 240000 }) })
  await step(p, 'staff: in range', async () => { await fridge().click(); await p.getByLabel('Temperature, °C').fill('3.8'); await save(p); await p.getByText('Saved.').waitFor(); is('kept', (await checks()).filter(c => c.reading === 3.8).length, 1); is('also in the stock app', (await db.rows('pos_temperature_logs')).map(t => [t.location, t.passed, t.outlet_id]), [['Under-bench fridge', true, outlets[0].id]]) })
  await step(p, 'staff: out of range asks', async () => { await fridge().click(); await p.getByLabel('Temperature, °C').fill('8.4'); await save(p); await p.getByText('Write what was done').waitFor() })
  await step(p, 'staff: out of range saved', async () => { await p.getByRole('button', { name: 'Threw the food out' }).click(); await save(p); await p.getByText('Saved.').waitFor(); is('what was done', (await checks()).find(c => c.reading === 8.4).done, 'Threw the food out') })
  await step(p, 'staff: no signal', async () => { await w.c.setOffline(true); await p.locator('div').filter({ hasText: /^Bain-marie/ }).getByRole('button', { name: 'Write down' }).first().click(); await p.getByLabel('Temperature, °C').fill('64'); await save(p); await p.getByText('Kept on this phone').waitFor(); is('not there yet', (await checks()).filter(c => c.reading === 64).length, 0) })
  await step(p, 'staff: signal back, once', async () => { await w.c.setOffline(false); await until('arrived', async () => (await checks()).filter(c => c.reading === 64).length, 1); await p.getByText('not sent yet').first().waitFor({ state: 'detached' }); await p.reload(); await p.getByText('Signed in as').waitFor(); await p.waitForTimeout(3000); is('still once', (await checks()).filter(c => c.reading === 64).length, 1) })
  await step(p, 'staff: a late one', async () => { await p.getByRole('button', { name: 'A delivery came' }).click(); await p.getByLabel('Supplier').fill('Milk Co'); await p.getByLabel('Which food').fill('Full cream milk'); await p.getByLabel(/^Temperature/).fill('4'); await p.getByRole('button', { name: 'It was earlier' }).click(); const at = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Australia/Melbourne', dateStyle: 'short', timeStyle: 'short' }).format(new Date(Date.now() - 95 * 60000)).replace(' ', 'T'); await p.getByLabel(/^When/).fill(at); await save(p); await p.getByText('Saved.').waitFor() })
  await step(p, 'staff: a change', async () => { const r = p.locator('[data-food-row]').filter({ hasText: '3.8°C' }); await r.getByRole('button', { name: 'Change' }).click(); await p.getByLabel('Temperature, °C').fill('4.8'); await p.getByLabel('Why is it being changed').fill('Read the wrong line') })
  await step(p, 'staff: the change and its trace', async () => { await save(p); await p.getByText(/Replaced by the entry of/).waitFor(); await p.getByText(/Replaces 3.8°C written by/).waitFor(); await p.reload(); await p.getByText('Signed in as').waitFor(); await p.getByText(/8.4°C at/).waitFor(); /* still the latest one */ is('the first is still there', (await checks()).filter(c => c.reading === 3.8).length, 1) })
  await step(p, 'staff: the other shop', async () => { await p.getByLabel('Which shop').selectOption({ index: 1 }); await p.getByText('has not set up the list').waitFor(); await p.getByText('Nothing yet.').waitFor(); await p.getByLabel('Which shop').selectOption({ index: 0 }) })

  await step(o.p, 'owner: the record for a week', async () => { await arrive(o, '/dashboard/compliance/food', 'Signed in as'); await o.p.getByRole('button', { name: 'The record' }).click(); await o.p.getByLabel('From').fill(ymd(6)); await o.p.getByText('Nothing at all was written down on 1 day').waitFor(); await o.p.getByText(/Written down late, 1 h 3\d min after/).waitFor() })
  await step(o.p, 'owner: the paper', async () => { writeFileSync(`${out}/record.pdf`, await o.p.pdf({ format: 'A4', margin: { top: '12mm', bottom: '12mm', left: '12mm', right: '12mm' } })); const words = execFileSync('pdftotext', [`${out}/record.pdf`, '-'], { encoding: 'utf8' }); for (const x of [longDay(0), longDay(6), 'Missing. Under-bench fridge', 'Read the wrong line', 'Threw the food out']) if (!words.replace(/\s+/g, ' ').includes(x)) throw new Error('not on the paper: ' + x) })
  await o.close(); await w.close()
}
if (all || only.includes('away')) {
  const o = await open('boss'), p = o.p; await db.del('staff_messages', 'id=not.is.null')
  await step(p, 'away: from Today', async () => { await arrive(o, '/owner/' + biz.slug, 'I can’t come in today'); await p.getByText('I can’t come in today').scrollIntoViewIfNeeded() })
  await step(p, 'away: the preview', async () => { await p.getByText('I can’t come in today').click(); await p.getByText('Who looks after it?').waitFor({ timeout: 240000 }); is('nothing sent', (await db.rows('staff_messages')).length, 0); await p.locator('select').selectOption(staff.id); await p.getByText('WHAT YOU MAY APPROVE').waitFor() })
  const words = await p.locator('textarea').inputValue()
  await step(p, 'away: sent', async () => { await p.getByRole('button', { name: /^Send to/ }).click(); await p.getByText(/^Sent to/).waitFor(); const m = await db.rows('staff_messages'); is('one message, to one person, those words', m.map(x => [x.recipient_id, x.is_broadcast, x.body.startsWith(words.trim())]), [[staff.id, false, true]]) })
  const w = await open('staff'); await step(w.p, 'away: what they get', async () => { await w.go('/staff/portal/messages'); const m = w.p.getByText(/look after the shop|Sam/).first(); await m.waitFor({ timeout: 240000 }); await m.click(); await w.p.getByText('WHAT YOU MAY APPROVE').waitFor({ timeout: 120000 }) }); await w.close(); await o.close()
}
if (all || only.includes('recipe')) {
  const o = await open('boss'), p = o.p, items = (await db.rows('pos_products')).sort((a, b) => a.name.localeCompare(b.name)), beans = items.find(i => /Beans/.test(i.name)), r = (await db.rows('recipes'))[0]
  await db.patch('pos_products', `id=eq.${beans.id}`, { unit: 'kg', track_stock: true, track_inventory: true, is_active: true }); await db.del('recipe_ingredients', 'id=not.is.null'); await db.del('recipes', `id=neq.${r.id}`)
  await db.patch('recipes', `id=eq.${r.id}`, { name: 'House flat white', is_active: true, deleted_at: null, category: 'coffee', serves: 1, allergens: [], linked_product_id: items[0].id, product_id: items[0].id })
  await db.put('recipe_ingredients', { id: u(700), business_id: biz.id, recipe_id: r.id, ingredient_name: 'Beans', quantity: 20, unit: 'g', allergens: ['Dairy'], created_at: ago(1) })
  const edit = async () => { await arrive(o, '/dashboard/recipes', 'House flat white'); await p.waitForTimeout(1500) ; const b = p.getByRole('button', { name: /^Edit/ }).first(); if (!(await b.count())) await p.getByText('House flat white').first().click(); await p.getByRole('button', { name: /^Edit/ }).first().click(); await p.getByText('Edit recipe', { exact: true }).first().waitFor() }
  await step(p, 'recipe: the page', async () => { await arrive(o, '/dashboard/recipes', /no recipe/) })
  await step(p, 'recipe: edited', async () => { await edit(); await p.getByPlaceholder('Qty').first().fill('18'); await p.getByLabel('Comes out of stock item').first().selectOption(beans.id); await p.getByText('That is 0.018 kg of stock.').waitFor(); await p.getByText('That is 0.018 kg of stock.').scrollIntoViewIfNeeded(); await p.screenshot({ path: `${out}/recipe-form.png` }) })
  await step(p, 'recipe: saved', async () => { await p.getByRole('button', { name: /^(Save|Update)/ }).last().click(); await until('the lines', async () => (await db.rows('recipe_ingredients')).map(i => [Number(i.quantity), i.unit, i.product_id, i.allergens]), [[18, 'g', beans.id, ['Dairy']]]) })
  await step(p, 'recipe: opened again', async () => { await edit(); is('amount', await p.getByPlaceholder('Qty').first().inputValue(), '18'); is('item', await p.getByLabel('Comes out of stock item').first().inputValue(), beans.id) })
  await step(p, 'till: void says it', async () => { await o.c.addInitScript(() => localStorage.setItem('aria_pos_user', JSON.stringify({ id: 'owner', name: 'Owner', role: 'owner', loginAt: Date.now() + 9 * 86400000, permissions: { can_void: true, can_refund: true } }))); await arrive(o, '/pos/void', /Search a completed sale/); const s = (await db.rows('pos_sales', '&status=eq.completed'))[0]; await p.locator('input').first().waitFor({ timeout: 240000 }); await p.locator('input').first().fill(String(s.sale_number ?? '')); await p.waitForTimeout(2500); await p.getByText(String(s.sale_number)).last().click(); await p.getByText('This will void the entire sale').waitFor(); if (process.env.ARIA_FRACTIONAL_STOCK === 'on') await p.getByText('Ingredients used to make the food are not put back').waitFor() })
  await o.close()
}
console.log(bad ? bad + ' to look at' : 'all steps passed'); process.exit(bad ? 1 : 0)
