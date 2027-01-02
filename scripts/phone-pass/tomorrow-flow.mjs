// CANOPY-TOMORROW-1 — the next day, ready for one yes: real page, real route, pretend database and pretend post office.
//   node scripts/phone-pass/tomorrow-flow.mjs --all --width 1440 --out <dir>     The server needs RESEND_API_KEY and a preload that writes api.resend.com calls to /tmp/mail.log
import { existsSync, readFileSync, rmSync } from 'node:fs'
import { p, c, BASE, FAKE, shot, step, rows, is, until, finish } from './till-browser.mjs'
const H = { apikey: 'stub', authorization: 'Bearer stub', 'content-type': 'application/json', prefer: 'return=representation' }
const db = async (m, path, body) => { const r = await fetch(`${FAKE}/rest/v1/${path}`, { method: m, headers: H, body: body && JSON.stringify(body) }), t = await r.text(); if (!r.ok) throw new Error(m + ' ' + path + ': ' + t); return t ? JSON.parse(t) : null }
const api = async (m, u, d) => { const r = await c.request.fetch(BASE + u, { method: m, data: d, headers: { 'content-type': 'application/json' } }); return { s: r.status(), j: await r.json().catch(() => null) } }
const day = n => new Date(Date.now() + n * 864e5).toLocaleDateString('en-CA', { timeZone: 'Australia/Melbourne' }), wait = ms => p.waitForTimeout(ms), id = (a, n) => `${a}-0000-4000-8000-${String(n).padStart(12, '0')}`
const mail = () => existsSync('/tmp/mail.log') ? readFileSync('/tmp/mail.log', 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l)) : []
rmSync('/tmp/mail.log', { force: true })
const prods = await db('GET', 'pos_products?select=id,business_id&order=id&limit=8'), biz = prods[0].business_id, [milk, bean, cup, lid, own] = prods.map(x => x.id), outlet = (await db('GET', 'pos_outlets?select=id&limit=1'))[0].id, at = new Date().toISOString()
for (const t of ['canopy_shifts', 'pos_cash_sessions', 'recipes', 'pos_outlet_inventory', 'product_performance_scores', 'product_velocity', 'pos_purchase_order_items', 'pos_purchase_orders', 'pos_purchase_order_lines', 'supplier_product_prices', 'pos_sale_items', 'pos_sales', 'staff_shifts', 'pos_rosters', 'pos_suppliers', 'business_hours']) await db('DELETE', t + '?id=not.is.null')
const S = { dairy: id('6aaaaaaa', 1), roast: id('6aaaaaaa', 2) }
await db('POST', 'pos_suppliers', { id: S.dairy, business_id: biz, name: 'Dairy Co', email: 'orders@example.test', is_active: true, delivery_days: [0, 1, 2, 3, 4, 5, 6], order_cutoff_days: [0, 1, 2, 3, 4, 5, 6] }); await db('POST', 'pos_suppliers', { id: S.roast, business_id: biz, name: 'Hill Roasters', is_active: true })
await db('PATCH', 'pos_products?id=not.is.null', { reorder_point: 0, expiry_date: null, track_stock: true, track_inventory: true, is_active: true, deleted_at: null, supplier_id: null, purchase_uom: null, purchase_uom_qty: null })
const low = { reorder_point: 20, target_stock: 28, reorder_qty: 24, reorder_notes: null }
await db('PATCH', 'pos_products?id=eq.' + milk, { ...low, name: 'Oat milk', supplier_id: S.dairy, cost_price: 3.1 }); await db('PATCH', 'pos_products?id=eq.' + cup, { ...low, name: 'Cream', supplier_id: S.dairy, cost_price: null })
await db('PATCH', 'pos_products?id=eq.' + bean, { ...low, name: 'House beans', supplier_id: S.roast, cost_price: 21 }); await db('PATCH', 'pos_products?id=eq.' + lid, { ...low, name: 'Paper lids', supplier_id: null, cost_price: 0.05 }); await db('PATCH', 'pos_products?id=eq.' + own, { ...low, name: 'Flat white', supplier_id: S.dairy, cost_price: 1 })
await db('POST', 'recipes', { id: id('7aaaaaaa', 1), business_id: biz, name: 'Flat white', product_id: own })
const five = [milk, bean, cup, lid, own]
await db('POST', 'pos_outlet_inventory', five.map((x, i) => ({ id: id('1aaaaaaa', i + 1), business_id: biz, outlet_id: outlet, product_id: x, items_on_hand: 4, item_cost: null, last_item_cost: null })))
await db('POST', 'product_performance_scores', five.map((x, i) => ({ id: id('2aaaaaaa', i + 1), business_id: biz, product_id: x, scored_at: at, period_hours: 24, units_sold_this_period: 5, units_sold_baseline_same_period: 0, abc_tier: 'A' })))
await db('POST', 'product_velocity', five.map((x, i) => ({ id: id('3aaaaaaa', i + 1), business_id: biz, product_id: x, outlet_id: outlet, computed_at: at, history_state: 'has_history', units_28d: 140, first_sale_movement_at: new Date(Date.now() - 90 * 864e5).toISOString() })))
for (const w of [7, 14, 21]) await db('POST', 'pos_sales', { business_id: biz, status: 'completed', total_amount: 900 + w, payment_method: 'card', created_at: new Date(Date.now() - w * 864e5 + 864e5).toISOString() })
const team = await rows('staff_members'), empty = id('8aaaaaaa', 1), T = day(1), OFF = new Intl.DateTimeFormat('en', { timeZone: 'Australia/Melbourne', timeZoneName: 'longOffset' }).format(new Date(T + 'T02:00:00Z')).slice(-5)
await db('POST', 'staff_shifts', { id: empty, business_id: biz, staff_member_id: null, start_time: `${T}T07:00:00+${OFF}`, end_time: `${T}T15:00:00+${OFF}`, break_minutes: 30, status: 'open', role: null })
const url = `/api/canopy/tomorrow?after=${day(0)}`, win = p.locator('.os-win[aria-label="Today"]'), box = win.locator('.cn-tmr'), pos = async () => (await rows('pos_purchase_orders')).map(o => o.status).sort()

await step('the plan: two suppliers, what is missing said, and nothing written', async () => {
  const { s, j } = await api('GET', url); is('ok', s, 200); is('day', [j.date, j.label, j.unread], [T, 'tomorrow', []])
  is('orders', j.orders.map(o => [o.supplier, o.has_email, o.lines.map(l => l.name).sort()]).sort(), [['Dairy Co', true, ['Cream', 'Oat milk']], ['Hill Roasters', false, ['House beans']]])
  const l = j.orders.flatMap(o => o.lines); is('order day', j.orders.map(o => [o.supplier, o.takes]).sort(), [['Dairy Co', 'today'], ['Hill Roasters', null]]); is('unknown price is unknown', l.find(x => x.name === 'Cream').cost, null); is('reason', /^4 left, sells about \d/.test(l[0].why), true); is('no supplier', [j.no_supplier.map(x => x.name), j.suppliers.map(x => x.supplier).sort()], [['Paper lids'], ['Dairy Co', 'Hill Roasters']]); is('made here is not bought', l.some(x => x.name === 'Flat white'), false)
  is('one empty shift', j.gaps.map(g => [g.id, g.when, g.picks.length > 0]), [[empty, '7 am to 3 pm', true]]); is('nothing written', [(await pos()).length, mail().length, (await rows('staff_shifts')).length], [0, 0, 1])
})
await step('the day is running: get tomorrow ready from Today', async () => {
  await p.goto(BASE + '/canopy'); const b = p.getByRole('button', { name: /Hold to open/ }); await b.waitFor(); await wait(1800); await p.getByLabel('Cash in the drawer').fill('200'); const x = await b.boundingBox(); await p.mouse.move(x.x + 90, x.y + 30); await p.mouse.down(); await wait(1600); await p.mouse.up()
  await p.locator('.os-dock').getByRole('button', { name: 'Today', exact: true }).click(); await win.getByRole('button', { name: 'Get tomorrow ready' }).click(); await box.getByText('Tomorrow is ready for your yes').waitFor(); await wait(600); await shot('ready')
  await win.getByRole('button', { name: 'Fill the screen' }).click(); await wait(900); await shot('ready-wide')
})
let who; const yes = () => box.locator('.cn-yes .os-btn')
await step('the button says what it does, and follows every change', async () => {
  is('at first', /^Yes, send 1 order, write up 1 to ring through \(\$[\d,.]+ and some with no price on file\) and put 1 person on$/.test(await yes().textContent()), true)
  await box.getByText('House beans').click(); is('beans left out', /^Yes, send 1 order \(\$[\d.]+ and some with no price on file\) and put 1 person on$/.test(await yes().textContent()), true); await box.getByText('House beans').click()
  await box.getByLabel('How many Oat milk').fill('10'); await box.getByText('Cream').click(); await box.getByText('House beans').click(); await box.getByRole('button', { name: /Leave it/ }).click(); is('10 at $3.10', await yes().textContent(), 'Yes, send 1 order ($31.00)')
  await box.getByText('House beans').click(); await box.getByRole('button', { name: /Leave it/ }).locator('xpath=preceding-sibling::button[1]').click(); await wait(300); await shot('changed')
})
await step('one yes: the email goes, the other is written up, the shift is filled', async () => {
  await yes().dblclick(); await box.locator('.cn-did li').first().waitFor({ timeout: 60000 }); await wait(1500); await shot('done')
  is('one sent, one to ring', await pos(), ['draft', 'sent']); is('one email', mail().map(m => [].concat(m.to)), [['orders@example.test']]); const it = await rows('pos_purchase_order_items'); is('ten milk, no cream', it.map(i => [i.product_name, Number(i.quantity_ordered)]).sort(), [['House beans', it.find(i => i.product_name === 'House beans').quantity_ordered], ['Oat milk', 10]])
  const s = (await rows('staff_shifts')).filter(x => x.status !== 'cancelled'); const on = (await rows('pos_rosters')).flatMap(r => r.shifts); is('filled, once', [s.map(x => x.status), on.length, team.some(t => t.id === on[0].staff_member_id)], [['filled'], 1, true]); who = on[0].staff_member_id; is('said', [await box.getByText(/Dairy Co has your order for 1 item/).count(), await box.getByText(/Hill Roasters’s order .* ring it through/).count(), await box.getByText('Already on the way: Oat milk.').count()], [1, 1, 1]); is('cream is still there to order', await box.getByLabel('How many Cream').count(), 1)
})
await step('the same yes again orders nothing twice', async () => {
  const body = { date: T, orders: [{ supplier_id: S.dairy, lines: [{ id: milk, qty: 10 }] }, { supplier_id: S.roast, lines: [{ id: bean, qty: 5 }] }], fill: [{ id: empty, staff_id: team.find(t => t.id !== who).id }], build: [] }, r = await api('POST', '/api/canopy/tomorrow', body)
  is('refused, each in words', r.j.done.map(d => d.ok), [false, false, false]); is('still two', [await pos(), mail().length], [['draft', 'sent'], 1]); is('nobody taken off', (await rows('pos_rosters')).flatMap(r => r.shifts.map(x => x.staff_member_id)), [who])
})
await step('two devices press in the same moment: one order', async () => {
  const body = { date: T, orders: [{ supplier_id: S.dairy, lines: [{ id: cup, qty: 6 }] }], fill: [], build: [] }, r = await Promise.all([1, 2, 3].map(() => api('POST', '/api/canopy/tomorrow', body)))
  is('one went', r.filter(x => x.j.done[0].ok).length, 1); is('one more email', mail().length, 2); is('one more order', (await pos()).filter(s => s === 'sent').length, 2)
})
await step('say once who sells it, and it is remembered', async () => {
  const t = box.getByLabel('Who sells you Paper lids'); await t.selectOption({ label: 'Hill Roasters' }); await box.getByLabel('How many Paper lids').waitFor(); is('not asked any more', await t.count(), 0); await shot('who-sells'); for (const n of ['Cream']) { const x = box.getByLabel('How many ' + n); if (await x.count()) await box.getByText(n, { exact: true }).click() }
  await yes().click(); await box.getByText(/Written up, still to ring through: .*Paper lids/).waitFor({ timeout: 60000 }); const o = (await rows('pos_purchase_order_items')).find(i => i.product_name === 'Paper lids').order_id, po = (await rows('pos_purchase_orders')).find(x => x.id === o); is('on their order', po.supplier_id, S.roast)
  await db('DELETE', 'pos_purchase_order_items?id=not.is.null&product_id=neq.' + lid); await db('PATCH', 'pos_purchase_orders?id=eq.' + o, { status: 'received' }); const { j } = await api('GET', url); is('next time', [j.no_supplier, j.orders.find(x => x.supplier === 'Hill Roasters').lines.some(l => l.name === 'Paper lids')], [[], true])
})
await step('nobody rostered: the day as the roster page would draft it, then put on', async () => {
  for (let d = 0; d < 7; d++) await db('POST', 'business_hours', { business_id: biz, day_of_week: d, is_closed: false, open_time: '07:00:00', close_time: '15:00:00' })
  await db('DELETE', 'staff_shifts?id=not.is.null'); await db('DELETE', 'pos_rosters?id=not.is.null'); const { j } = await api('GET', url); console.log('     build', j.build.length, j.roster_note, j.unread, JSON.stringify(j.on))
  is('somebody drafted', j.build.length > 0, true); await p.evaluate(() => localStorage.setItem('canopy.windows', '[]')); await p.goto(BASE + '/canopy'); await wait(3000); await p.locator('.os-dock').getByRole('button', { name: 'Today', exact: true }).click(); await win.getByRole('button', { name: 'Get tomorrow ready' }).click(); await box.getByText('Nobody is rostered yet').waitFor(); await wait(500); await shot('draft-day'); { const b = j.build[0], r = await api('POST', '/api/canopy/tomorrow', { date: T, orders: [], fill: [], build: [b].map(({ staff_id, start, end, break_minutes, role, outlet_id }) => ({ staff_id, start, end, break_minutes, role, outlet_id })) }); is('on', [r.s, r.j.done.map(d => d.ok)], [200, [true]]); is('one shift', (await rows('pos_rosters')).flatMap(r => r.shifts).filter(s => s.staff_member_id === b.staff_id).length, 1) }; await db('DELETE', 'business_hours?id=not.is.null')
})
await step('bad asks are refused', async () => { is('another day', (await api('POST', '/api/canopy/tomorrow', { date: T, orders: [], fill: [], build: [{ staff_id: team[0].id, start: day(3) + 'T07:00', end: day(3) + 'T09:00', break_minutes: 0, role: null, outlet_id: null }] })).s, 400); is('nought', (await api('POST', '/api/canopy/tomorrow', { date: T, orders: [{ supplier_id: S.dairy, lines: [{ id: milk, qty: 0 }] }], fill: [], build: [] })).s, 400); is('signed out', (await fetch(BASE + url, { redirect: 'manual' })).status === 200, false) })
await step('a closed day is skipped, and a phone-sized window keeps every line whole', async () => {
  const d = new Date(T + 'T12:00:00Z').getUTCDay(); await db('POST', 'business_hours', { business_id: biz, day_of_week: d, is_closed: true }); const { j } = await api('GET', url); is('the day after', [j.date, j.skipped], [day(2), true]); await db('DELETE', 'business_hours?id=not.is.null')
  await db('DELETE', 'pos_purchase_order_items?id=not.is.null'); await db('DELETE', 'pos_purchase_orders?id=not.is.null')
  for (const [w, h] of [[412, 806], [800, 1180], [1280, 585]]) { await p.setViewportSize({ width: w, height: h }); await wait(800); await p.evaluate(() => localStorage.setItem('canopy.windows', '[]')); await p.goto(BASE + '/canopy'); await wait(3000); await p.locator('.os-dock').getByRole('button', { name: 'Today', exact: true }).click(); await win.getByRole('button', { name: 'Get tomorrow ready' }).click(); await box.getByText('Oat milk').waitFor(); await wait(600); await shot('size-' + w); is(`${w} nothing past the edge`, await box.evaluate(e => { const r = e.getBoundingClientRect(); return [...e.querySelectorAll('*')].filter(x => x.offsetParent && x.getBoundingClientRect().right > r.right + 1).map(x => x.className || x.tagName) }), []); is(`${w} nothing over a name`, await box.evaluate(e => [...e.querySelectorAll('.cn-l')].filter(l => l.querySelector('.cn-q') && l.querySelector('b').getBoundingClientRect().right > l.querySelector('.cn-q').getBoundingClientRect().left + 1 && l.querySelector('b').getBoundingClientRect().bottom > l.querySelector('.cn-q').getBoundingClientRect().top + 1 || l.querySelector('small').scrollWidth > l.querySelector('small').clientWidth + 1).length), 0) }
})
await step('the home card knows what is low too', async () => { const v = (await api('GET', '/api/canopy/shift')).j.parts.find(x => x.id === 'stock'); is('says so', /running low/.test(v.line), true) })
await step('close the day: the next one is ready at the top, above how the day went', async () => {
  await p.setViewportSize({ width: 1440, height: 812 }); await wait(600);
  await win.getByRole('button', { name: /Close for the day/ }).click(); await wait(300); const k = win.getByRole('checkbox'); if (await k.count()) await k.first().check(); await win.getByLabel(/Cash in the drawer/).fill('200'); await win.getByRole('button', { name: 'Close the shop' }).click(); await win.getByText('How the day went').waitFor(); await box.getByText('Tomorrow is ready for your yes').waitFor(); await shot('closed')
  is('above', (await box.boundingBox()).y < (await win.getByText('How the day went').boundingBox()).y, true)
})
await finish()
