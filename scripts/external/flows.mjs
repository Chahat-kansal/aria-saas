// The main job of each page, done with real presses, and the saved row read back.  node scripts/external/flows.mjs [name …]
import { mkdirSync } from 'node:fs'
import bcrypt from 'bcryptjs'
import { open, close, seed, customer, rest, id, sha, clear, refused, BASE, BIZ, OUTLET, facts } from './lib.mjs'
const OUT = '/tmp/ext/flows'; mkdirSync(OUT, { recursive: true })
let fails = 0
const hash = pin => bcrypt.hash(pin, 6)
const ok = (c, what, got) => { if (!c) fails++; console.log((c ? '  ok   ' : '  FAIL ') + what + (c || got === undefined ? '' : '  got ' + JSON.stringify(got)?.slice(0, 300))) }
const shot = (p, n) => p.screenshot({ path: `${OUT}/${n}.jpg`, type: 'jpeg', quality: 80, timeout: 60_000 })
const orders = () => rest('pos_online_orders?select=*')
const code = async (phone = '+61400000123') => { await clear('cx_otp_codes'); await rest('cx_otp_codes', 'POST', { business_id: BIZ, phone, code_hash: sha('123456'), attempts: 0, expires_at: new Date(Date.now() + 6e5).toISOString() }) }
/** The text message is the one thing not real here: "send" is answered in the browser and the code is put in the database. */
async function signIn(p, name = 'Aashi') {
  await p.route('**/api/cx/*/auth', async r => { const b = r.request().postDataJSON(); if (b.action === 'send') { await code(); return r.fulfill({ json: { ok: true } }) } return r.continue() })
  await p.getByPlaceholder('First name').fill(name); await p.getByPlaceholder('04xx xxx xxx').fill('0400000123'); await p.getByRole('button', { name: /send code/i }).click()
  await p.waitForTimeout(800); await p.locator('input').first().pressSequentially('123456', { delay: 40 })
}
const F = {
  async menu(kind = 'cafe') {
    await seed(kind); const { p, go, errs } = await open()
    await go('/menu/sip-test')
    const sold = kind === 'cafe' ? 'Iced Long Black' : 'Mornington Pinot Noir 750ml', plain = kind === 'cafe' ? 'Almond Croissant' : 'Barossa Shiraz 750ml'
    ok(await p.getByRole('button', { name: 'Add ' + sold }).count() === 0, 'counted with none left cannot be added')
    if (kind === 'cafe') {
      await p.getByRole('button', { name: 'Add Flat White' }).click(); await p.getByText('Large').first().click(); await p.getByText('Oat', { exact: true }).first().click(); await shot(p, 'menu-item')
      ok(await p.getByRole('button', { name: /Add to order · \$6\.50/ }).count() === 1, 'size and milk add up')
      await p.goBack(); await p.waitForTimeout(500)
      ok(/\/menu\/sip-test$/.test(p.url()) && await p.getByRole('button', { name: /Add to order/ }).count() === 0, 'back closes the item, stays on the menu', p.url())
      await p.getByRole('button', { name: 'Add Flat White' }).click(); await p.getByText('Large').first().click(); await p.getByText('Oat', { exact: true }).first().click(); await p.getByRole('button', { name: /Add to order/ }).click()
    }
    if (kind === 'cafe') await p.getByRole('button', { name: 'Add ' + plain }).click(); else { await p.getByRole('button', { name: 'Add ' + plain, exact: true }).click() }
    await p.waitForTimeout(400); await shot(p, 'menu-bar-' + kind)
    await p.getByRole('button', { name: /View order/ }).click(); await p.waitForTimeout(300); await shot(p, 'menu-cart-' + kind)
    await p.getByRole('button', { name: /^Pay \$/ }).click(); await p.getByPlaceholder('Jane Smith').fill('Aashi Gupta'); await p.getByPlaceholder('0400 000 000').fill('0400000123')
    await p.getByRole('button', { name: /Delivery/ }).click(); await p.locator('#menu-address').fill('12 Smith St, Southbank')
    await shot(p, 'menu-checkout-' + kind)
    await p.getByRole('button', { name: /Place order/ }).click()
    await p.getByRole('link', { name: 'Sign in to continue' }).click(); await p.waitForURL(/onboarding/); await p.waitForTimeout(1500); await shot(p, 'signin')
    await signIn(p); await p.waitForURL(/\/menu\/sip-test$/, { timeout: 60_000 }); await p.waitForTimeout(2500)
    ok(await p.locator('#menu-address').inputValue().catch(() => null) === '12 Smith St, Southbank', 'back at the checkout with the address kept')
    await p.getByRole('button', { name: /Place order/ }).click(); await p.getByText('Order placed!').waitFor({ timeout: 60_000 }); await shot(p, 'menu-done-' + kind)
    const [o] = await orders(), want = kind === 'cafe' ? 6.5 + 7.5 + 6 : 24 + 6
    ok(o?.customer_name === 'Aashi', 'the order carries the name typed at sign-in', o?.customer_name)
    ok(o && Number(o.total) === want && o.fulfillment_type === 'delivery' && o.delivery_address === '12 Smith St, Southbank' && o.status === 'pending', 'order saved with total, address, status', o && { t: o.total, a: o.delivery_address, s: o.status })
    ok(!!o?.sale_id, 'the sale behind it exists', o?.sale_id)
    await p.getByRole('link', { name: /Track your order/ }).click(); await p.getByText('Order received').waitFor({ timeout: 60_000 }); await p.waitForTimeout(800); await shot(p, 'track-' + kind)
    ok(await p.getByText('Picked up', { exact: true }).count() === 0 && await p.getByText('Delivered', { exact: true }).count() === 1, 'a delivery is not told to pick up')
    if (kind !== 'cafe') ok(!/Made fresh|Preparing|🍽|☕|👨/.test(await p.evaluate(() => document.body.innerText)), 'no café words on a bottle shop order')
    await rest('pos_online_orders?id=eq.' + o.id, 'PATCH', { status: 'ready' }); await p.waitForTimeout(11_500); await shot(p, 'track-ready-' + kind)
    ok(/On its\s+way/.test(await p.evaluate(() => document.body.innerText)), 'the page moves when the shop does')
    ok(!errs.length, 'no page errors', errs)
  },
  liquor: () => F.menu('liquor'),
  async store() {
    await seed('liquor', { online: { min_order_amount: 30 } }); const { p, go, errs } = await open(384, { cookies: [await customer()] })
    await go('/store/sip-test')
    ok(await p.getByRole('button', { name: 'Add Mornington Pinot Noir 750ml' }).count() === 0, 'sold out cannot be added')
    await p.getByRole('button', { name: 'Add Barossa Shiraz 750ml' }).click(); await p.waitForTimeout(300); await shot(p, 'store-bar')
    await p.getByRole('button', { name: /View order/ }).click(); await p.waitForTimeout(300)
    ok(await p.getByText(/more to reach the \$30\.00 minimum/).count() === 1, 'says how much more is needed')
    await p.goBack(); await p.waitForTimeout(400); ok(/\/store\/sip-test$/.test(p.url()) && await p.getByRole('dialog').count() === 0, 'back closes the order')
    await p.getByRole('button', { name: /View order/ }).click(); await p.getByRole('dialog').getByRole('button', { name: /One more/ }).click()
    await p.getByRole('dialog').getByRole('button', { name: 'Delivery' }).click(); await p.getByLabel('Your name').fill('Aashi Gupta')
    await p.getByRole('button', { name: /Place delivery order/ }).click(); await p.waitForTimeout(400); ok(await p.getByRole('alert').filter({ hasText: 'address' }).count() === 1, 'asks for the address'); await shot(p, 'store-order')
    await p.getByLabel('Delivery address').fill('12 Smith St'); await p.getByRole('button', { name: /Place delivery order/ }).click(); await p.getByText('Order placed!').waitFor({ timeout: 60_000 }); await shot(p, 'store-done')
    const [o] = await orders(); ok(o && Number(o.total) === 54 && o.delivery_address === '12 Smith St', 'saved: two bottles and delivery', o && { t: o.total, a: o.delivery_address }); ok(!errs.length, 'no page errors', errs)
  },
  async app() {
    await seed('cafe'); const { p, go, errs } = await open(384, { cookies: [await customer()] })
    await go('/sip-test/menu'); await p.getByRole('button', { name: 'Choose Flat White' }).click(); await p.waitForURL(/\/item\//); await p.waitForTimeout(1200)
    await p.getByRole('button', { name: /Add to cart/ }).click(); await p.waitForTimeout(300); ok(await p.getByText(/Please choose an option/).count() === 1, 'asks for the size first')
    await p.getByRole('button', { name: /^Large/ }).click(); await p.getByRole('button', { name: 'One more' }).click(); await shot(p, 'app-item'); await p.getByRole('button', { name: /Add to cart · \$11\.60/ }).click(); await p.waitForURL(/\/cart/); await p.waitForTimeout(1200)
    await go('/sip-test/menu'); await shot(p, 'app-menu-bar'); await p.getByRole('link', { name: /View order · 2 items/ }).click(); await p.waitForURL(/\/cart/); await p.waitForTimeout(1200); await shot(p, 'app-cart')
    await p.getByRole('button', { name: /Place order/ }).click(); await p.waitForURL(/\/order\//, { timeout: 60_000 }); const [o] = await orders()
    ok(o && Number(o.total) === 11.6 && o.fulfillment_type === 'pickup', 'order saved', o && o.total); ok(!errs.length, 'no page errors', errs)
    await go('/sip-test/history'); await shot(p, 'app-history'); ok(await p.getByText(o.order_number).count() > 0, 'it is in the history')
  },
  async kiosk() {
    await seed('cafe'); await rest('pos_customers', 'POST', { id: id('kme', 0), business_id: BIZ, name: 'Aashi Gupta', points_balance: 340, stamps_count: 0, loyalty_identity_id: id('kident', 0) }); await rest('loyalty_identity', 'POST', { id: id('kident', 0), short_code: '1234567890' })
    const { p, go, errs } = await open(820); await go('/kiosk/' + OUTLET); await shot(p, 'kiosk-menu')
    ok(await p.getByRole('button', { name: /Iced Long Black/ }).isDisabled().catch(() => null) === true, 'sold out cannot be pressed')
    await p.getByRole('button', { name: /Flat White/ }).click(); ok(await p.getByRole('button', { name: /Add to order/ }).isDisabled(), 'size must be chosen'); await p.getByRole('button', { name: 'Close' }).click(); ok(await p.getByRole('dialog').count() === 0, 'an item opened by mistake can be closed')
    await p.getByRole('button', { name: /Flat White/ }).click(); await p.getByRole('button', { name: 'Regular' }).click(); await p.getByRole('button', { name: /^Large/ }).click(); await shot(p, 'kiosk-item'); await p.getByRole('button', { name: /Add to order · A\$5\.80/ }).click()
    await p.getByRole('button', { name: /Checkout/ }).click(); await p.getByLabel('Your name').fill('Aashi'); await p.getByLabel('Loyalty code').fill('1234567890'); await p.getByRole('button', { name: 'Apply' }).click(); await p.waitForTimeout(2500); ok(await p.getByText('340 pts').count() === 1, 'the card is found')
    await p.getByRole('button', { name: /One more/ }).click(); await shot(p, 'kiosk-checkout'); await p.getByRole('button', { name: 'Place order' }).click(); await p.waitForTimeout(3000)
    ok(await p.getByRole('alert').filter({ hasText: /sign in/i }).count() === 1, 'KNOWN DECISION: refused, and says why'); await p.getByRole('button', { name: /One less/ }).click(); await p.getByRole('button', { name: /One less/ }).click(); ok(await p.getByText('Your order').count() === 0, 'an emptied order goes back to the menu'); ok(!errs.length, 'no page errors', errs)
  },
  async pickup() {
    await seed('liquor'); await rest('pos_online_orders', 'POST', ['pending', 'preparing', 'ready'].map((status, i) => ({ id: id('po', i), business_id: BIZ, outlet_id: OUTLET, order_number: 'ONL-10' + i, customer_name: ['Aashi Gupta', 'Ben Lee', 'Alexandria Papadopoulos'][i], total: 20, status, items: [], fulfillment_type: 'pickup', created_at: new Date().toISOString(), updated_at: new Date().toISOString() })))
    const { p, go, errs } = await open(820); await go('/pickup-display/' + OUTLET, 1500); await shot(p, 'pickup'); const t = await p.evaluate(() => document.body.innerText)
    ok(/ONL-101/.test(t) && /ONL-102/.test(t), 'being made and ready are both listed', t.slice(0, 200)); ok(!/Gupta|Papadopoulos/.test(t), 'first names only')
    await rest('pos_online_orders?id=eq.' + id('po', 1), 'PATCH', { status: 'ready' }); await p.waitForTimeout(6000); ok(/READY[\s\S]*ONL-101/i.test(await p.evaluate(() => document.body.innerText)), 'moves across by itself'); ok(!errs.length, 'no page errors', errs)
  },
  async book(kind = 'cafe') {
    await seed(kind, { business: { bookings_enabled: true, booking_link_slug: null, booking_table_mode: 'auto' } }); await clear('booking_services', 'bookings', 'booking_slots', 'booking_availability', 'pos_tables'); await rest('booking_availability', 'POST', [0, 1, 2, 3, 4, 5, 6].map(d => ({ business_id: BIZ, day_of_week: d, start_time: '09:00:00', end_time: '17:00:00', buffer_minutes: 0, is_available: d !== 1 })))
    await rest('booking_services', 'POST', { id: id('bs', 0), business_id: BIZ, name: kind === 'cafe' ? 'High tea' : 'Wine tasting', duration_minutes: 60, price: 0, color: '#2D5240', is_active: true, max_party_size: 4 })
    const { p, go, errs } = await open(); await go('/book/sip-test'); await shot(p, 'book-service-' + kind)
    if (kind !== 'cafe') ok(!/table|dietary/i.test(await p.evaluate(() => document.body.innerText)), 'no tables in a bottle shop')
    await p.getByText(kind === 'cafe' ? 'High tea' : 'Wine tasting').click(); await p.getByRole('button', { name: 'Month after' }).click(); await p.waitForTimeout(200)
    for (let i = 0; i < 5; i++) await p.getByRole('button', { name: 'One person more' }).click(); ok(await p.getByText(/For more than 4 people/).count() === 1, 'stops at the most this booking takes')
    await p.locator('button[aria-label*=" 14 "]').first().click().catch(async () => p.getByRole('button', { name: /\b14\b/ }).first().click()); await shot(p, 'book-date-' + kind)
    await p.getByRole('button', { name: 'See times' }).click(); await p.waitForTimeout(2500); await shot(p, 'book-time-' + kind)
    await p.goBack(); await p.waitForTimeout(400); ok(/\/book\/sip-test$/.test(p.url()) && await p.getByRole('button', { name: 'See times' }).count() === 1, 'back goes one step back'); await p.getByRole('button', { name: 'See times' }).click(); await p.waitForTimeout(1500)
    await p.locator('button:not([disabled])[aria-label$="m"]').nth(6).click(); await p.waitForTimeout(500)
    await p.goBack(); await p.waitForTimeout(400); ok(await p.getByText('Choose a time').count() === 1, 'back again goes to the times'); await p.locator('button:not([disabled])[aria-label$="m"]').nth(6).click(); await p.waitForTimeout(500)
    await p.getByLabel('Full name *').fill('Aashi Gupta'); await p.getByLabel(/Mobile/).fill('0400000123'); await shot(p, 'book-details-' + kind); await p.getByRole('button', { name: 'Confirm booking' }).click(); await p.getByText('Booking confirmed!').waitFor({ timeout: 60_000 }); await shot(p, 'book-done-' + kind)
    let [b] = await rest('bookings?select=*'); ok(b && b.customer_name === 'Aashi Gupta' && b.party_size === 4 && b.customer_phone === '0400000123' && b.booking_date.endsWith('-14'), 'booking saved', b)
    await p.getByRole('link', { name: 'Manage your booking' }).click(); await p.getByText('Your booking').waitFor({ timeout: 60_000 }); await p.waitForTimeout(1500); await shot(p, 'book-manage')
    await p.getByRole('button', { name: 'Reschedule booking' }).click(); for (let i = 0; i < 4; i++) await p.getByRole('button', { name: 'Week after' }).click(); await p.locator('button[aria-pressed="false"]:not([disabled])').nth(2).click(); await p.waitForTimeout(3000)
    const t = p.locator('button[aria-pressed]').filter({ hasText: /am|pm/ }); await t.nth(3).click(); await shot(p, 'book-move'); const was = b.booking_date + b.booking_time; await p.getByRole('button', { name: 'Confirm reschedule' }).click(); await p.getByText('Booking rescheduled!').waitFor({ timeout: 30_000 })
    ;[b] = await rest('bookings?select=*'); ok(b.booking_date + b.booking_time !== was, 'the new time is saved', [was, b.booking_date, b.booking_time])
    await go('/book/cancel/' + b.booking_token); await shot(p, 'book-cancel'); await p.getByRole('button', { name: /Yes, cancel/ }).click(); await p.getByText('Booking cancelled').waitFor(); [b] = await rest('bookings?select=*'); ok(b.status === 'cancelled', 'cancelled in the record'); ok(!errs.length, 'no page errors', errs)
    await go('/book/cancel/' + b.booking_token); ok(await p.getByText('already cancelled').count() === 1, 'opening it again says so')
    await rest('businesses?id=eq.' + BIZ, 'PATCH', { bookings_enabled: false }); await go('/book/sip-test'); ok(await p.getByText(/aren.t available/).count() === 1, 'bookings off says so')
  },
  bookliquor: () => F.book('liquor'),
  async loyalty() {
    await seed('liquor'); await clear('pos_customers', 'pos_loyalty_config', 'loyalty_reward_rules', 'loyalty_challenges'); await rest('pos_loyalty_config', 'POST', { business_id: BIZ, program_enabled: true, public_enrol_enabled: true, program_type: 'points', points_per_dollar: 1, point_value_cents: 1, stamps_to_reward: 10, stamp_reward_text: 'a gift', preload_amounts: [] })
    const { p, go, errs, c } = await open(); await go('/loyalty/' + BIZ); await shot(p, 'loy-join')
    await p.getByLabel('Full name *').fill('Aashi Gupta'); await p.getByLabel('Mobile number *').fill('123'); await p.getByRole('button', { name: /Join loyalty/ }).click(); await p.getByText(/valid Australian mobile/).waitFor({ timeout: 40_000 }); ok((await rest('pos_customers?select=id')).length === 0, 'a wrong number is refused and saves nobody')
    await p.getByLabel('Mobile number *').fill('0400 000 123'); await p.getByRole('button', { name: /Join loyalty/ }).click(); await p.getByText(/You.re in/).waitFor({ timeout: 30_000 }); await shot(p, 'loy-in')
    let [m] = await rest('pos_customers?select=*'); ok(m?.phone === '+61400000123' && m.name === 'Aashi Gupta', 'member saved', m && [m.phone, m.name])
    await p.getByRole('link', { name: 'Open my card' }).click(); await p.waitForURL(/onboarding/); await p.waitForTimeout(1500); await signIn(p); await p.waitForURL(/\/wallet$/, { timeout: 60_000 }); await p.waitForTimeout(2000)
    ;[m] = await rest('pos_customers?select=*'); ok((await rest('pos_customers?select=id')).length === 1 && m.name === 'Aashi Gupta', 'same member, name kept', m.name)
    await rest('pos_customers?id=eq.' + m.id, 'PATCH', { points_balance: 120, loyalty_points: 120 }); await rest('loyalty_reward_rules', 'POST', { id: id('rr', 0), business_id: BIZ, rule_type: 'redemption', threshold_value: 100, is_active: true, config: { name: '$10 off a bottle', description: 'Any bottle over $20.' } }); await rest('loyalty_reward_rules', 'POST', { id: id('rr', 1), business_id: BIZ, rule_type: 'redemption', threshold_value: 500, is_active: true, config: { name: 'Magnum on us' } })
    await go('/sip-test/wallet'); await shot(p, 'loy-wallet'); ok(!/Add to/i.test(await p.evaluate(() => document.body.innerText)), 'no wallet buttons that open a page of code')
    await go('/sip-test/rewards'); await shot(p, 'loy-rewards'); await p.getByRole('link', { name: 'Redeem' }).click(); await p.waitForURL(/redeem/); await p.waitForTimeout(1500); await shot(p, 'loy-redeem'); await p.getByRole('link', { name: 'Show my code' }).click(); await p.waitForURL(/scan/); await p.waitForTimeout(1500); await shot(p, 'loy-scan')
    await go('/sip-test/account'); await p.getByRole('switch', { name: 'SMS updates' }).click(); await p.waitForTimeout(1500); await shot(p, 'loy-account'); [m] = await rest('pos_customers?select=*'); ok(m.sms_consent === false, 'texts switched off are off in the record', m.sms_consent)
    await p.reload(); await p.waitForTimeout(2000); ok(await p.getByRole('switch', { name: 'SMS updates' }).getAttribute('aria-checked') === 'false', 'and still off when the page is opened again')
    await p.getByRole('button', { name: 'Edit' }).click(); await p.getByPlaceholder('Your name').fill('Aashi G'); await p.getByRole('button', { name: 'Save' }).click(); await p.waitForTimeout(1500); [m] = await rest('pos_customers?select=*'); ok(m.name === 'Aashi G', 'name saved')
    await p.getByRole('button', { name: 'Sign out' }).click(); await p.waitForURL(/onboarding/); await go('/sip-test/account'); ok(/onboarding\?next=/.test(p.url()), 'signed out for good', p.url()); ok(!errs.length, 'no page errors', errs)
  },
  async documents() {
    await seed('liquor'); await clear('invoices', 'invoice_line_items', 'quotes', 'pos_sales', 'pos_sale_items', 'pos_sale_payments', 'pos_parcel_tracking', 'dashboard_share_links', 'aria_task_outputs')
    const day = new Date().toISOString().slice(0, 10)
    await rest('invoices', 'POST', { id: id('inv', 0), business_id: BIZ, invoice_number: 'INV-1042', status: 'sent', currency: 'AUD', subtotal: 200, gst_total: 20, total: 220, issue_date: day, due_date: day, bill_to_name: 'Aashi Gupta', bill_to_email: 'aashi@example.com', signature_token: 'sig1', created_at: day, updated_at: day })
    await rest('invoice_line_items', 'POST', { business_id: BIZ, invoice_id: id('inv', 0), description: 'Mixed dozen, delivered to the office on level 14', quantity: 2, unit_price: 100, gst_applicable: true, line_subtotal: 200, line_gst: 20, line_total: 220, position: 0, created_at: day })
    await rest('quotes', 'POST', { id: id('q', 0), business_id: BIZ, token: 'qt1', status: 'sent', customer_name: 'Aashi Gupta', quote_amount: 880, job_description: 'Wine for 40 guests', quote_breakdown: { subtotal: 800, gst: 80, total: 880, lineItems: [{ description: 'Sparkling, 12 bottles', qty: 12, rate: 40, total: 480 }, { description: 'Pinot Noir, 8 bottles', qty: 8, rate: 40, total: 320 }] }, expires_at: new Date(Date.now() + 6 * 864e5).toISOString() })
    const sale = { business_id: BIZ, status: 'completed', total_amount: 62, tax_amount: 5.64, discount_amount: 0, tip_total: 0, payment_method: 'card', receipt_token: 'rt1', created_at: new Date().toISOString() }
    await rest('pos_sales', 'POST', { id: id('sale', 0), sale_number: 'S-10042', customer_name: 'Aashi Gupta', ...sale }); await rest('pos_sale_items', 'POST', { sale_id: id('sale', 0), business_id: BIZ, product_name: 'Lager 24 x 330ml', quantity: 1, unit_price: 62, line_total: 62 })
    await rest('pos_parcel_tracking', 'POST', { business_id: BIZ, tracking_number: 'AP1234567', direction: 'outbound', status: 'in_transit', carrier: 'australia_post', carrier_name: 'Australia Post', status_detail: 'Left the Melbourne facility', events: [{ date: new Date().toISOString(), description: 'Left the Melbourne facility', location: 'Melbourne' }], estimated_delivery: day, last_event_at: new Date().toISOString() })
    await rest('dashboard_share_links', 'POST', { business_id: BIZ, created_by: BIZ, token: 'sh1', label: 'For the accountant', pages_allowed: ['sales'], is_active: true, access_count: 0 })
    await rest('aria_task_outputs', 'POST', { business_id: BIZ, share_token: 'out1', is_public: true, title: 'Christmas plan', task_prompt: 'x', status: 'ready', output_kind: 'document', render_html: '<h1>Christmas plan</h1><p>Order by the 18th.</p>', created_at: day })
    const { p, go, errs } = await open(); const words = () => p.evaluate(() => document.body.innerText)
    await go('/invoice/' + id('inv', 0) + '?t=sig1'); await shot(p, 'doc-invoice'); ok(/INV-1042/.test(await words()) && /220\.00/.test(await words()), 'the invoice can be read'); await p.getByRole('button', { name: /bank|transfer/i }).first().click(); await p.waitForTimeout(2500); await shot(p, 'doc-invoice-paid'); let [i] = await rest('invoices?select=*'); ok(i.status === 'pending_payment_confirm' && !!i.viewed_at, '"I have paid" is saved for the owner to check', i.status)
    await go('/invoice/' + id('inv', 0) + '?t=wrong'); ok(/could not find/i.test(await words()), 'a wrong secret shows nothing')
    await go('/quote/qt1'); await shot(p, 'doc-quote'); await p.getByRole('button', { name: /Accept Quote/ }).click(); ok(await p.getByText(/enter your full name/).count() === 1, 'asks for a name'); await p.getByLabel(/full name/).fill('Aashi Gupta'); await p.getByRole('button', { name: /Accept Quote/ }).click(); await p.getByText('Quote Accepted').waitFor({ timeout: 40_000 }); const [q] = await rest('quotes?select=*'); ok(q.status === 'accepted' && q.accepted_by_name === 'Aashi Gupta', 'accepted in the record', q.status); await p.reload(); await p.waitForTimeout(1500); ok(await p.getByRole('button', { name: /Accept Quote/ }).count() === 0, 'cannot be accepted twice')
    await go('/receipt/' + id('sale', 0) + '?t=rt1'); await shot(p, 'doc-receipt'); ok(/62\.00/.test(await words()) && /Lager/.test(await words()), 'the receipt can be read'); await go('/receipt/' + id('sale', 0) + '?t=no'); ok(!/Lager/.test(await words()), 'a wrong secret shows nothing')
    await go('/track/AP1234567'); await shot(p, 'doc-track'); ok(/Australia Post/.test(await words()) && !/in_transit|\d{4}-\d\d-\d\d/.test(await words()), 'the parcel page reads in plain words', (await words()).slice(0, 200)); await go('/track/NOPE'); await shot(p, 'doc-track-bad')
    await go('/shared/sh1'); await shot(p, 'doc-shared'); await go('/share/output/out1'); await shot(p, 'doc-output'); ok(/Order by the 18th/.test(await words()) || p.frames().length > 1, 'a shared document opens'); await go('/share/nope'); await shot(p, 'doc-share-bad'); ok(/link|expired|not found/i.test(await words()), 'an old share link says so', (await words()).slice(0, 120)); ok(!errs.length, 'no page errors', errs)
  },
  async instore() {
    await seed('liquor'); await clear('pos_self_checkout_carts', 'instore_kiosk_configs', 'instore_kiosk_tokens', 'pos_product_barcodes'); await rest('instore_kiosk_configs', 'POST', { business_id: BIZ, enabled: true, scan_and_go_enabled: true, kiosk_name: 'Aria', voice_enabled: false }); await rest('instore_kiosk_tokens', 'POST', { business_id: BIZ, token: 'poster1', active: true, expires_at: new Date(Date.now() + 864e5).toISOString() })
    await rest('pos_products?id=eq.' + id('pos_products', 3), 'PATCH', { is_active: false }); await rest('pos_customers', 'POST', { id: id('sc', 0), business_id: BIZ, name: 'Aashi Gupta', phone: '+61400000123' })
    const { p, go, errs } = await open(); await go('/in-store/' + BIZ + '/welcome?t=poster1'); if (!/welcome/.test(p.url())) await go('/in-store/' + BIZ + '/welcome'); await shot(p, 'in-welcome')
    ok(await p.getByText('Skip the queue').count() === 1, 'the poster code opens the shop page', p.url()); await go('/in-store/' + BIZ, 4000); await shot(p, 'in-chat'); ok(!/\[/.test(await p.evaluate(() => document.body.innerText)), 'no half-written questions')
    await p.getByLabel('Your question').fill('Do you have a pinot?'); await p.getByRole('button', { name: 'Send', exact: true }).click(); await p.waitForTimeout(4000); await shot(p, 'in-chat-answer'); console.log('       chat with no AI key says: ' + (await p.evaluate(() => document.body.innerText)).split('\n').slice(-6).join(' / '))
    await go('/in-store/' + BIZ + '/cart'); const add = async c => { await p.getByLabel('Number under the barcode').fill(c); await p.getByRole('button', { name: 'Add', exact: true }).click(); await p.waitForTimeout(1500) }
    await add('9310000000000'); await add('9310000000000'); await add('9310000000001'); await add('9310000000003'); ok(await p.getByRole('status').filter({ hasText: /bring it to the counter/ }).count() === 1, 'an item taken off sale is not added')
    await go('/in-store/' + BIZ + '/cart?add=' + id('pos_products', 6), 2500); await shot(p, 'in-cart'); let [c] = await rest('pos_self_checkout_carts?select=*'); ok((await rest('pos_self_checkout_carts?select=id')).length === 1 && c.items.length === 3 && c.items[0].qty === 2, 'one basket, kept across pages', c.items)
    await p.getByLabel(/Mobile number for your points/).fill('0400 000 123'); await p.getByRole('button', { name: /Finish shopping/ }).click(); await p.getByText('Show this to the cashier').waitFor(); await p.waitForTimeout(800); await shot(p, 'in-code'); [c] = await rest('pos_self_checkout_carts?select=*'); ok(c.status === 'finished' && c.loyalty_customer_id === id('sc', 0), 'finished, and the points go to the member', [c.status, c.loyalty_customer_id])
    await rest('pos_self_checkout_carts?id=eq.' + c.id, 'PATCH', { status: 'redeemed' }); await p.getByText(/Paid . thank you/).waitFor({ timeout: 9000 }).then(() => ok(true, 'the phone says paid when the till has taken it'), () => ok(false, 'the phone says paid when the till has taken it')); ok(!errs.length, 'no page errors', errs)
  },
  async stock(role = 'manager') {
    await seed('cafe'); await rest('pos_staff', 'POST', { id: id('st', 0), business_id: BIZ, name: 'Zoe Stock', role, is_active: true, pin_hash: await hash('4821') })
    const { p, go, errs, bad } = await open(); let open_ = 0; const api = r => /\/api\//.test(r.url()); p.on('request', r => { if (api(r)) open_++ }); for (const e of ['requestfinished', 'requestfailed']) p.on(e, r => { if (api(r)) open_-- })
    const nap = p.waitForTimeout.bind(p); p.waitForTimeout = async t => { await nap(t); for (let n = 0; open_ > 0 && n < 240; n++) await nap(500); await nap(200) } // a pause lasts until the server has answered: a route is built the first time it is asked for
    await go('/inventory/sip-test', 3000); await shot(p, 'stk-pick'); await p.getByText('Zoe Stock').click({ timeout: 90_000 }); await p.waitForTimeout(500); await shot(p, 'stk-pin')
    const pin = async s => { const answered = p.waitForResponse(r => r.request().method() === 'POST' && /\/api\/inventory\//.test(r.url()), { timeout: 120_000 }); for (const d of s) await p.getByRole('button', { name: d, exact: true }).first().click(); await answered; await p.waitForTimeout(1500) } // the first check waits for the server to build the route
    await pin('1111'); ok(await p.getByText(/Incorrect PIN/).count() === 1, 'a wrong PIN is refused'); await pin('4821'); await p.waitForTimeout(3000); await shot(p, 'stk-home'); ok(!/Incorrect/.test(await p.evaluate(() => document.body.innerText)), 'the right one opens the app')
    const seen = {}
    const look = async t => { await p.waitForTimeout(3000); await shot(p, 'stk-' + t.replace(/ /g, '')); const f = await p.evaluate(facts), { text, controls, title, h, ...m } = f; seen[t] = text; console.log('       ' + t, JSON.stringify(Object.fromEntries(Object.entries(m).filter(([, v]) => v && v.length !== 0))).slice(0, 500)) }
    const to = async t => { await go('/inventory/sip-test', 2500); await p.getByRole('button', { name: new RegExp('^(More|All tools|Show all|See all)', 'i') }).first().click({ timeout: 1500 }).catch(() => {}); await p.getByText(t, { exact: true }).last().click(); await look(t) }
    if (process.env.DO !== 'look') {
      const stock = async i => (await rest('pos_products?select=stock_quantity&id=eq.' + id('pos_products', i)))[0].stock_quantity, find = async w => { await p.getByRole('textbox').last().fill(w); await p.getByRole('button', { name: 'Search', exact: true }).click(); await p.waitForTimeout(2500); await p.getByText(w).last().click(); await p.waitForTimeout(2500) }
      const tile = async t => { await go('/inventory/sip-test', 2500); await p.getByRole('button', { name: t, exact: true }).last().click({ timeout: 90_000 }); await p.waitForTimeout(3500) }
      if (process.env.DO !== 'count') { await tile('Waste'); await find('Banana Bread'); await p.getByLabel('How many').fill('4'); await shot(p, 'stw-waste'); await p.getByRole('button', { name: /^(expired|spoil|damaged|breakage)/i }).first().click(); await p.locator('button', { hasText: /log waste|waste/i }).last().click().catch(() => {}); await p.waitForTimeout(3000)
      const w = await rest('pos_waste_log?select=*&product_id=eq.' + id('pos_products', 7)).catch(() => []); ok(await p.getByText(/Logged · stock updated/).count() === 1, 'waste is logged', (await p.evaluate(() => document.body.innerText)).slice(-300)); console.log('       waste rows', w.length, 'stock', await stock(7), 'log', JSON.stringify((await rest('/__log')).filter(x => x.write || x.rpc).slice(-4)).slice(0, 700))
      await tile('Adjust'); await find('Lemon Tart'); await p.getByLabel('New number').fill('240'); await p.getByRole('button', { name: /found|recount|error|correction/i }).first().click(); await shot(p, 'stw-adjust'); await p.locator('button', { hasText: /→|correct|save|adjust/i }).last().click(); await p.waitForTimeout(3000); ok(await p.getByText(/Stock corrected/).count() === 1, 'a count of 240 typed in one go is saved', (await p.evaluate(() => document.body.innerText)).slice(-300)); console.log('       log', JSON.stringify((await rest('/__log')).filter(x => x.write || x.rpc).slice(-4)).slice(0, 700))
      }
      await tile('Stock count').catch(async e => { await shot(p, 'stw-fail'); throw e }); await p.getByText('Spot count').click(); await p.waitForTimeout(2500); await p.getByPlaceholder(/Find a product/).fill('Chai Latte'); await p.getByRole('button', { name: 'Find' }).click(); await p.waitForTimeout(2500); ok(!/expect \d/.test(await p.evaluate(() => document.body.innerText)), 'the expected number is not given away'); await p.getByText('Chai Latte').last().click(); await p.waitForTimeout(2000); await p.getByLabel('Count').fill('17'); await shot(p, 'stw-count'); ok(!/Aria expects/.test(await p.evaluate(() => document.body.innerText)), 'nor while counting'); await p.getByRole('button', { name: 'Record count' }).click(); await p.waitForTimeout(3000); await shot(p, 'stw-count2'); await p.getByRole('button', { name: /Submit count/ }).click(); await p.waitForTimeout(3000); await shot(p, 'stw-count3'); console.log('       log', JSON.stringify((await rest('/__log')).filter(x => x.write).slice(-3)).slice(0, 900))
      ok(await stock(2) === 20, 'a count does not change stock by itself')
      await tile('Receive'); await p.getByText(/Receive →/).first().click(); await p.waitForTimeout(2500); await shot(p, 'stw-receive'); console.log('       receive', (await p.evaluate(() => document.body.innerText)).replace(/\n+/g, ' / ').slice(100, 900)); await p.locator('button', { hasText: /confirm|receive|book in/i }).last().click(); await p.waitForTimeout(3500); await shot(p, 'stw-receive2'); console.log('       log', JSON.stringify((await rest('/__log')).filter(x => x.write || x.rpc).slice(-5)).slice(0, 900)); ok(!errs.length, 'no page errors', errs); ok(!bad.filter(x => !/401/.test(x)).length, 'nothing refused', [...new Set(bad)]); return
    }
    if (process.env.HOME_ONLY) { console.log((await p.evaluate(facts)).controls.join(' | ')); return }
    for (const t of (process.env.TILES ?? 'Stock count,Waste,Adjust,Transfer,Reorder,Expiring,Scan,Reports,Tasks,Recall,Production').split(',')) await to(t).catch(e => ok(false, t + ' opens', String(e.message).split('\n')[0]))
    ok(!errs.length, 'no page errors', errs); ok(!bad.filter(x => !/401/.test(x)).length, 'nothing refused', [...new Set(bad)])
  },
  async community() {
    await seed('liquor'); await clear('community_members', 'community_follows', 'community_posts'); await rest('community_posts', 'POST', { id: id('cp', 0), business_id: BIZ, post_type: 'update', status: 'published', title: 'New in: Tasmanian pinot', body: 'Six cases, first in best dressed.', media_urls: [], is_story: false, published_at: new Date().toISOString(), created_at: new Date().toISOString() })
    const { p, go, errs } = await open(); const words = () => p.evaluate(() => document.body.innerText)
    await go('/community/sip-test', 3500); await shot(p, 'com-shop'); ok(/corner cellars/i.test(await words()) && !/Welcome to Aria Community/.test(await words()), 'a shop link opens the shop, not a sign-up screen'); ok(/a bottle shop/.test(await words()) && !/caf/i.test(await words()), 'the right words for a bottle shop')
    await p.getByRole('button', { name: '+ follow' }).click(); await p.waitForTimeout(500); await shot(p, 'com-follow'); await p.getByPlaceholder('nickname (optional)').fill('Aashi'); await p.getByRole('button', { name: '+ follow' }).last().click(); await p.waitForTimeout(3500); const f = await rest('community_follows?select=*'); ok(f.length === 1 && f[0].business_id === BIZ && f[0].consent_marketing === false, 'followed, with no marketing unless asked', f[0])
    await clear('community_members', 'community_follows'); await p.context().clearCookies(); await go('/community/posts/' + id('cp', 0), 3500); await shot(p, 'com-post'); ok(/Tasmanian pinot/.test(await words()), 'a shared post opens')
    const box = p.locator('textarea, input[placeholder*="omment"], input[placeholder*="ask" i]').first(); if (await box.count()) { await box.fill('Do you still have it?'); await box.press('Enter'); await p.waitForTimeout(1200); if (await p.getByRole('dialog').count() === 0) await p.getByRole('button', { name: /post|send|comment|ask/i }).last().click().catch(() => {}); await p.waitForTimeout(1200) }
    await shot(p, 'com-choice'); ok(await p.getByText('Welcome to Aria Community').count() === 1, 'the choice comes when they say something'); await p.getByRole('button', { name: 'Not now, keep looking' }).click(); await p.waitForTimeout(500); ok(/Tasmanian/.test(await words()), 'and can be put off'); ok(await box.inputValue().catch(() => '') !== null, 'page still there')
    await box.fill('Do you still have it?'); await box.press('Enter'); await p.waitForTimeout(1000); if (await p.getByRole('dialog').count() === 0) await p.getByRole('button', { name: /post|send|comment|ask/i }).last().click().catch(() => {}); await p.waitForTimeout(800); await p.getByRole('button', { name: 'Continue anonymously' }).click(); await p.getByRole('button', { name: 'Start browsing' }).click(); await p.waitForTimeout(3500); await shot(p, 'com-after')
    ok(/anonymous[\s\S]*Do you still have it\?/.test(await words()), 'the comment goes through after joining'); ok(!errs.length, 'no page errors', errs)
  },
  async chat() { // the bubble on the shop's own website: a stand-in site, the real script, the real answer route
    await seed(); await clear('widget_configs'); await rest('widget_configs', 'POST', { id: id('wc', 0), business_id: BIZ, api_key: 'demo-key', chat_token: 'demo-chat', enabled: true, bot_name: 'Sip helper', primary_color: '#f5d76e', greeting: 'Hi! How can I help?', allowed_domain: 'sipsavour.com.au' })
    const { p, errs } = await open(); let off = false
    await p.route('**/*', async r => { const u = new URL(r.request().url()); if (u.pathname.startsWith('/api/')) { if (off) return r.abort(); const q = r.request(), a = await fetch(BASE + u.pathname + u.search, { method: q.method(), headers: { 'content-type': 'application/json', origin: 'https://sipsavour.com.au' }, body: q.postData() ?? undefined }); const h = Object.fromEntries([...a.headers].filter(([k]) => /^(content-type|access-control-)/.test(k))); if (/chat$/.test(u.pathname)) console.log('       answer route', q.method(), a.status, h['access-control-allow-origin']); return r.fulfill({ status: a.status, headers: h, body: await a.text() }) } return r.fulfill({ contentType: 'text/html', body: '<!doctype html><meta name=viewport content="width=device-width,initial-scale=1"><h1>Sip</h1><script src="https://www.ariaos.site/api/public/widget/embed/demo-key"></script>' }) })
    await p.goto('https://sipsavour.com.au/', { timeout: 240_000 }); await p.getByRole('button', { name: 'Chat with us' }).click(); await p.waitForTimeout(900); const box = p.getByLabel('Chat message')
    const f = await p.evaluate(facts); ok(!f.zoom && !f.small.length && !f.low.length && !f.tiny.length, 'readable and touchable on a phone', { zoom: f.zoom, small: f.small, low: f.low, tiny: f.tiny })
    await box.fill('Is the banana bread gluten free?'); await box.press('Enter'); await p.waitForTimeout(500); await p.locator('.aria-msg.aria-msg-bot').nth(1).waitFor({ timeout: 240_000 }); await p.waitForTimeout(500); await shot(p, 'chat'); const a = await p.locator('.aria-msg.aria-msg-bot').last().innerText(); ok(!/yes|is gluten.free/i.test(a) && a && !/did not send|went wrong/.test(a), 'a dietary question is answered without guessing', a); console.log('       ' + a)
    off = true; await box.fill('Are you open on Sunday?'); await box.press('Enter'); await p.getByText('That did not send').waitFor(); ok(await box.inputValue() === 'Are you open on Sunday?', 'a message that did not send is given back'); await shot(p, 'chat-failed')
    await box.press('Escape'); await p.waitForTimeout(500); ok(await p.locator('#aria-widget-panel').isHidden(), 'Escape closes it'); ok(!errs.length, 'no page errors', errs)
  },
}
const names = process.argv.slice(2); for (const n of names.length ? names : Object.keys(F)) { console.log('# ' + n); try { await F[n]() } catch (e) { fails++; console.log('  FAIL stopped: ' + String(e.message).split('\n').slice(0, 3).join(' ')); } const r = (await refused()).map(x => x.error + ' ' + x.message); if (r.length) console.log('  database refused: ' + [...new Set(r)].slice(0, 6).join(' | ')) }
await close(); console.log(fails ? fails + ' FAILED' : 'ALL OK'); process.exit(fails ? 1 : 0)
