// ITEM-STARTS — the owner's "What each item starts with" against the pretend database: the real page and the real save.
//   node scripts/phone-pass/item-starts-flow.mjs --out <dir> --theme light [--width 390]     (start.sh must be running)
import { p, FAKE, BASE, step, see, rows, until, is, finish, width } from './till-browser.mjs'
const H = { apikey: 'stub', authorization: 'Bearer stub', 'content-type': 'application/json', prefer: 'return=representation' }
const put = async (t, body) => { const r = await fetch(`${FAKE}/rest/v1/${t}`, { method: 'POST', headers: H, body: JSON.stringify(body) }); if (!r.ok) throw new Error(t + ': ' + await r.text()) }
const [a, z] = (await rows('pos_products', '&order=id&limit=2')), biz = a.business_id, G = '5aaaaaaa-0000-4000-8000-000000000001', O = n => '5bbbbbbb-0000-4000-8000-00000000000' + n
for (const [x, name] of [[a, 'Chicken Wrap'], [z, 'Falafel Wrap']]) await fetch(`${FAKE}/rest/v1/pos_products?id=eq.${x.id}`, { method: 'PATCH', headers: H, body: JSON.stringify({ name, price: 14, description: null }) })
await put('pos_modifier_groups', { id: G, business_id: biz, name: 'Build Your Wrap', selection_type: 'multi', min_selections: 0, max_selections: 7, is_required: false })
await put('pos_modifiers', [['Chicken', 2, true], ['Falafel', 0, false], ['Tomato', 0, true], ['Shredded Lettuce', 0, true]].map(([name, price, on], i) => ({ id: O(i + 1), business_id: biz, group_id: G, name, price_adjustment: price, price_cents: price * 100, is_default: on, is_active: true, display_order: i + 1 })))
await put('pos_product_modifier_groups', [a, z].map((x, i) => ({ id: '5ccccccc-0000-4000-8000-00000000000' + i, business_id: biz, product_id: x.id, group_id: G, display_order: 1 })))
const sec = p.locator('section', { hasText: 'What each item starts with' }).first()
const groupOf = async x => (await rows('pos_product_modifier_groups', `&product_id=eq.${x.id}`))[0].group_id
const list = async g => (await rows('pos_modifiers', `&group_id=eq.${g}&is_active=eq.true&order=display_order`)).map(o => [o.name, Number(o.price_adjustment), o.price_cents, o.is_default])

await p.addLocatorHandler(p.getByRole('button', { name: 'Dismiss for today' }), async x => { await x.click() })
await p.goto(BASE + '/dashboard/customer-app', { waitUntil: 'domcontentloaded', timeout: 240000 })
await step('the page says what the item opens at', async () => { await sec.waitFor({ timeout: 120000 }); await sec.getByLabel('Item to set up').selectOption(a.id); await sec.scrollIntoViewIfNeeded(); await see('Opens at $16.00'); await see(/more than the \$14\.00/); await see(/Also used by Falafel Wrap/); is('wider than the screen', await p.evaluate(() => document.documentElement.scrollWidth - innerWidth > 1), false) })
await step('own list for one item only', async () => {
  await sec.getByLabel('Extra cost of Chicken').fill('0'); await see('Opens at $14.00'); await sec.getByLabel('Extra cost of Falafel').fill('2.5')
  await sec.getByRole('button', { name: 'Add an option' }).click(); await sec.getByLabel('Name of the new option').fill('Hummus'); await sec.getByLabel('Extra cost of Hummus').fill('0.5')
  await sec.getByRole('button', { name: 'Save Build Your Wrap' }).click()
  await until('own list', async () => (await groupOf(a)) !== G, true)
  is('chicken wrap', await list(await groupOf(a)), [['Chicken', 0, 0, true], ['Falafel', 2.5, 250, false], ['Tomato', 0, 0, true], ['Shredded Lettuce', 0, 0, true], ['Hummus', 0.5, 50, false]])
  is('falafel wrap still on the old list', await groupOf(z), G); is('old list unchanged', (await list(G))[0], ['Chicken', 2, 200, true])
  await sec.getByText(/Also used by/).waitFor({ state: 'detached' }); is('shown again', await sec.getByLabel('Extra cost of Falafel').inputValue(), '2.50') })
await step('change it again, in place', async () => {
  const own = await groupOf(a); await sec.getByRole('switch', { name: 'Falafel is on at the start' }).click(); await see('Opens at $16.50'); await sec.getByRole('button', { name: 'Take Hummus off the list' }).click()
  await sec.getByRole('button', { name: 'Save Build Your Wrap' }).click(); await until('saved', async () => (await list(own)).map(o => o[0] + o[3]), ['Chickentrue', 'Falafeltrue', 'Tomatotrue', 'Shredded Lettucetrue']); is('same list', await groupOf(a), own); await see(/Saved\. Customers and the till/); await sec.getByLabel('Extra cost of Hummus').waitFor({ state: 'detached' }) })
await step('another shop\'s item is refused', async () => { const r = await p.evaluate(async g => (await fetch('/api/cx-app/starts', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ product_id: '99999999-9999-4999-8999-999999999999', group_id: g, scope: 'all', options: [{ id: g, on: true, price: 0 }] }) })).status, G); is('status', r, 404) })
console.log('width', width)
await finish()
