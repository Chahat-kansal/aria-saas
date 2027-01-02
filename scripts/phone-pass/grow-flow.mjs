// MS-GROW — a draft from the till, the shop's home page, stock and tables in one answer, booking by chat, the sales record, the owner's website, receipts across shops.
//   bash scripts/phone-pass/start.sh &   then   node scripts/phone-pass/grow-flow.mjs --out <dir> [--size phone|desk] [--only a,b]
import { createHash, randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { browser, database } from '../team-bars/lib.mjs'
const opt = (k, d) => { const i = process.argv.indexOf('--' + k); return i < 0 ? d : process.argv[i + 1] }
const out = opt('out', '/tmp/grow-flow'), BASE = opt('base', 'http://127.0.0.1:3199'), FAKE = opt('fake', 'http://127.0.0.1:54399'), size = opt('size', 'phone'), only = opt('only', 'home,chat,item,receipts,record,social,links,site'), OWNER = '99999999-9999-4999-8999-999999999999'
mkdirSync(out, { recursive: true }); const db = database(FAKE); await db.reset()
const biz = (await db.rows('businesses'))[0], ago = (d, h = 1) => new Date(Date.now() - d * 864e5 - h * 36e5).toISOString(), ymd = n => new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Melbourne' }).format(new Date(Date.now() + n * 864e5))
let bad = 0, n = 0
const is = (what, got, want) => { if (JSON.stringify(got) !== JSON.stringify(want)) throw new Error(`${what}: ${JSON.stringify(got)}, wanted ${JSON.stringify(want)}`) }, ok = (what, x) => { if (!x) throw new Error(what) }
const look = async (p, name, full = true) => { await p.waitForTimeout(700); await p.screenshot({ path: `${out}/${size}-${String(++n).padStart(2, '0')}-${name}.png`, fullPage: full }); const w = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth); if (w > 1) { bad++; console.log('LOOK', name, w + 'px too wide') } }
const step = async (p, name, f, full) => { try { await f(); console.log('ok  ', name) } catch (e) { bad++; console.log('FAIL', name, '::', String(e.message).split('\n').slice(0, 4).join(' ')) } await look(p, name.replace(/[^a-z0-9]+/gi, '-').slice(0, 40), full).catch(() => {}) }
const arrive = async (w, path, sel) => { for (let i = 0; ; i++) try { await w.go(path); await w.p.locator(sel).first().waitFor({ timeout: 90000 }); return } catch (e) { if (i > 1) throw e; await w.p.waitForTimeout(12000) } }
const post = (path, body, h = {}) => fetch(BASE + path, { method: 'POST', headers: { 'content-type': 'application/json', ...h }, body: JSON.stringify(body) }).then(async r => ({ status: r.status, j: await r.json().catch(() => ({})) }))

await db.patch('businesses', 'id=eq.' + biz.id, { user_id: OWNER, is_active: true, bookings_enabled: true, booking_table_mode: 'auto', address: '12 High Street', suburb: 'Kew', business_state: 'VIC', postcode: '3101', phone: '03 9000 0000', google_average_rating: 4.6, google_total_reviews: 118, google_reviews_last_synced: ago(2), google_review_link: 'https://g.page/r/x', hub_visible_features: ['loyalty', 'booking', 'community', 'review', 'website'], community_bio: 'Coffee and toasties on the corner since 2014.' })
for (const t of ['business_hours', 'booking_availability', 'bookings', 'google_reviews', 'community_posts', 'social_posts', 'social_connections', 'widget_configs', 'widget_conversations']) await db.del(t, 'id=not.is.null').catch(e => console.log('     clear', t, e.message.slice(0, 90)))
await db.del('agent_settings', 'business_id=not.is.null')
for (let d = 0; d < 7; d++) { await db.put('business_hours', { business_id: biz.id, day_of_week: d, open_time: d ? '07:00' : null, close_time: d ? '22:00' : null, is_closed: !d }); await db.put('booking_availability', { business_id: biz.id, day_of_week: d, start_time: '07:00', end_time: '22:00', buffer_minutes: 0, is_available: !!d }) }
const own = n => `/icons/icon-192.png?n=${n}`
await db.put('google_reviews', [5, 2, 4].map((rating, i) => ({ business_id: biz.id, review_id: 'r' + i, rating, reviewer_name: ['Priya Nair', 'Tom Hale', 'Lin Wu'][i], comment: ['Best toastie on the street and the staff remember your order.', 'Waited twenty minutes for a coffee on a Tuesday.', 'Lovely spot. Gets loud after ten.'][i], review_date: ago(3 + i) })))
await db.put('community_posts', [1, 2, 3].map(i => ({ business_id: biz.id, title: i === 1 ? 'New winter toasties' : 'Post ' + i, body: 'Three new ones on the board this week.', status: 'published', is_story: false, published_at: ago(i), media_urls: [own(i)] })))
const light = async w => { if (process.argv.includes('--light')) await w.c.addInitScript(() => { for (const k of ['aria-theme', 'aria_theme', 'theme', 'dashboard-theme']) localStorage.setItem(k, 'light') }) }
const session = async as => (await fetch(FAKE + '/__session' + (as ? '?as=' + as : ''))).json()

if (/home|chat|item/.test(only)) {
  const w = await browser(BASE, FAKE, size, await session()), p = w.p
  await w.c.clearCookies()
  if (only.includes('home')) await step(p, 'shop home', async () => { await arrive(w, '/' + biz.slug, '[data-home-top]'); await p.getByText(/Open until|Closed/).first().waitFor(); is('directions', await p.getByRole('link', { name: 'Directions' }).count(), 1); ok('review shown', await p.getByText('Waited twenty minutes').count()); ok('links kept', await p.getByText('Visit our website').count() || !biz.website) })
  if (only.includes('item')) { const it = (await db.rows('pos_products', '&business_id=eq.' + biz.id + '&is_active=eq.true&limit=1'))[0]; await db.patch('pos_products', 'id=eq.' + it.id, { track_stock: true, track_inventory: true, stock_quantity: 737, status: 'active' }); await step(p, 'item: in stock or ask', async () => { await arrive(w, `/${biz.slug}/item/${it.id}`, '[data-stock]'); ok('no count in the page', !(await p.content()).includes('737')) }, false) }
  if (only.includes('chat')) {
    await db.put('widget_configs', { business_id: biz.id, chat_token: 'talk-token', enabled: true, appointments_enabled: false }).catch(e => console.log('     seed widget', e.message.slice(0, 200)))
    await step(p, 'chat: book a table', async () => {
      const said = []; let cid; const say = async message => { const r = await post('/api/public/widget/chat', { chat_token: 'talk-token', message, conversation_id: cid, visitor_id: 'v1' }); cid = r.j.conversation_id ?? cid; said.push('> ' + message, r.status + ' ' + (r.j.reply ?? r.j.error)); return r.j }
      const d = new Date(ymd(1) + 'T12:00:00Z').getUTCDay() === 0 ? ymd(2) : ymd(1)
      await say(`Can I book a table for 2 on ${d} at 6 pm?`); await say('Mia Chen'); const back = await say('0412 345 678'); ok('read back: ' + said.join(' | '), /^To check: a table for 2/.test(back.reply)); is('nothing yet', (await db.rows('bookings')).length, 0); const done = await say('yes'); console.log('     ' + said.join('\n     ')); ok('booked', done.booking_created)
      const b = (await db.rows('bookings'))[0]; is('the booking', [b.customer_name, b.party_size, b.source], ['Mia Chen', 2, 'website'])
    }, false)
  }
  await w.close()
}
if (only.includes('receipts')) {
  const cx = (await db.rows('cx_sessions', '&limit=1'))[0], me = (await db.rows('pos_customers', '&limit=1'))[0], other = randomUUID(), cust2 = randomUUID(), sale = (await db.rows('pos_sales', '&limit=1'))[0]
  await db.patch('cx_sessions', 'id=eq.' + cx.id, { token_hash: createHash('sha256').update('visitor').digest('hex'), business_id: biz.id, revoked_at: null, expires_at: ago(-9) })
  await db.patch('pos_customers', 'id=eq.' + me.id, { business_id: biz.id, loyalty_identity_id: cx.loyalty_identity_id, deleted_at: null })
  await db.put('businesses', { ...biz, id: other, user_id: OWNER, name: 'Bread, Butter & Co', slug: 'bread-butter', logo_url: null, booking_table_mode: 'auto' }); await db.put('pos_customers', { ...me, id: cust2, business_id: other, loyalty_identity_id: cx.loyalty_identity_id, deleted_at: null })
  await db.put('pos_sales', [0, 1, 2, 3].map(i => ({ ...sale, id: randomUUID(), business_id: i % 2 ? other : biz.id, customer_id: i % 2 ? cust2 : me.id, status: i === 3 ? 'refunded' : 'completed', total_amount: i === 3 ? -14.5 : 9.5 + i, receipt_token: i === 2 ? null : 'tok' + i, sale_number: 'R' + i, created_at: ago(i * 9 + 1), idempotency_key: null })))
  const w = await browser(BASE, FAKE, size, await session()), p = w.p; await w.c.clearCookies(); await step(p, 'receipts: signed out', async () => { await arrive(w, `/${biz.slug}/receipts`, 'h1'); await p.getByText('Sign in to see').waitFor() }, false)
  await w.c.addCookies([{ name: 'cx_session', value: 'visitor', url: BASE }]); await step(p, 'receipts: both shops', async () => { await arrive(w, `/${biz.slug}/receipts`, '[data-receipts]'); ok('the other shop', await p.getByText('Bread, Butter & Co').count()); ok('this shop', await p.getByText(biz.name).count()) })
  await step(p, 'history links to it', async () => { await arrive(w, `/${biz.slug}/history`, '[data-all-receipts]') }, false); await w.close()
}
if (/record|social|links/.test(only)) {
  const w = await browser(BASE, FAKE, size, await session('manager')), p = w.p; await light(w)
  const sale = (await db.rows('pos_sales', '&limit=1'))[0], item = (await db.rows('pos_products', '&business_id=eq.' + biz.id + '&is_active=eq.true&is_age_restricted=not.is.true&limit=1'))[0], sales = [], lines = []
  await db.del('pos_sale_items', 'id=not.is.null'); await db.del('pos_sales', 'id=not.is.null')
  for (let d = 400; d > 0; d -= d > 60 ? 9 : 1) for (let i = 0; i < 2; i++) { const id = randomUUID(); sales.push({ ...sale, id, business_id: biz.id, customer_id: null, status: 'completed', total_amount: 88, tax_amount: 8, tax_total: 8, sale_number: `G${d}-${i}`, created_at: ago(d, i), original_sale_id: null, parent_sale_id: null, receipt_token: null, idempotency_key: null }); lines.push({ business_id: biz.id, sale_id: id, product_id: item.id, product_name: item.name, quantity: d === 1 ? 20 : 3, returned_quantity: 0, unit_price: 4, line_total: 12, created_at: ago(d, i) }) }
  for (let i = 0; i < sales.length; i += 200) { await db.put('pos_sales', sales.slice(i, i + 200)); await db.put('pos_sale_items', lines.slice(i, i + 200)) }
  if (only.includes('record')) {
    let url = ''
    await step(p, 'record: the owner', async () => { await arrive(w, '/print/trading-record?business_id=' + biz.id, 'table'); await p.getByText('Trading days', { exact: true }).waitFor() })
    await step(p, 'record: link and code', async () => { await p.getByRole('button', { name: 'Make a link and code' }).click(); await p.locator('[data-check]').waitFor({ timeout: 90000 }); url = (await p.locator('[data-check] p').last().innerText()).trim(); ok('a link: ' + url, /\/record\//.test(url)) })
    const v = await browser(BASE, FAKE, size, await session()); await v.c.clearCookies(); const path = () => url.replace(/^https?:\/\/[^/]+/, '')
    await step(v.p, 'record: what the reader sees', async () => { await arrive(v, path(), '[data-code]'); const t = await v.p.locator('main').innerText(); ok('no wages or bills', !/wages|supplier bills|bank/i.test(t)) })
    await step(p, 'record: stopped', async () => { await p.getByRole('button', { name: 'Stop this link' }).first().click(); await p.getByText('That link no longer opens.').waitFor(); await arrive(v, path(), 'h1'); await v.p.getByText('This link does not open a record').waitFor() }); await v.close()
  }
  if (only.includes('social')) {
    await db.put('social_connections', { business_id: biz.id, platform: 'facebook', platform_page_id: '1', is_active: true, access_token: 'x' }).catch(e => console.log('     seed', e.message.slice(0, 200))); await db.patch('pos_products', 'id=eq.' + item.id, { show_online: true, quality_hold: false, requires_script: false, is_schedule_drug: false, is_age_restricted: false, age_restricted: false, alcohol_percentage: null })
    await db.put('social_posts', [{ business_id: biz.id, platform: 'facebook', caption: 'Toasties are back on the board.', status: 'published', approval_status: 'approved', published_at: ago(2, 5), created_at: ago(2, 6) }])
    await step(p, 'social: one draft from the till', async () => { for (let i = 0; i < 2; i++) { const r = await fetch(BASE + '/api/cron/till-drafts', { headers: { authorization: 'Bearer stub' } }), j = await r.json(); console.log('     cron', r.status, JSON.stringify(j)) } const d = (await db.rows('social_posts')).filter(x => x.status === 'draft'); is('one draft, pending', d.map(x => x.approval_status), ['pending']); console.log('     ' + d[0].caption.replace('\n', ' / ') + ' :: ' + d[0].aria_reasoning); p.on('pageerror', e => console.log('     page error', e.message.slice(0, 200))); for (const u of ['/dashboard/social', '/api/social/posts?business_id=' + biz.id, '/api/social/preferences?business_id=' + biz.id, '/api/social/till-drafts', '/api/cx-app', '/api/social/analytics', '/dashboard/social']) await p.request.get(BASE + u, { timeout: 240000 }).catch(() => {}); await arrive(w, '/dashboard/social', '[data-till-drafts]'); for (let i = 0; i < 6 && !(await p.getByText('What your till showed:').count()); i++) { await p.waitForTimeout(12000); if (!(await p.locator('[data-till-drafts]').count())) await arrive(w, '/dashboard/social', '[data-till-drafts]'); await p.getByRole('button', { name: 'Retry', exact: true }).first().click({ timeout: 2000 }).catch(() => {}) } await p.getByText('What your till showed:').scrollIntoViewIfNeeded() })
    await step(p, 'social: off', async () => { await p.locator('[data-till-drafts] button').click(); await p.locator('[data-till-drafts]').getByText('Off', { exact: true }).waitFor(); is('saved', (await db.rows('agent_settings', '&agent_type=eq.social_drafts')).map(x => x.enabled), [false]) }, false)
    await step(p, 'social: sales around a post', async () => { await p.getByRole('button', { name: /Analytics/ }).click(); await p.locator('[data-around]').waitFor({ timeout: 90000 }); await p.locator('[data-around]').scrollIntoViewIfNeeded() }, false)
  }
  for (const t of ['pos_loyalty_config', 'pos_online_settings']) { const r = (await db.rows(t))[0]; await db.del(t, 'business_id=not.is.null'); if (r) await db.put(t, { ...r, business_id: biz.id }) }
  if (only.includes('links')) await step(p, 'links: own web address', async () => { await arrive(w, '/dashboard/share', '[data-own-domain]'); await p.getByLabel('Your web address').fill('www.sipcafe.com.au'); await p.getByText('Forward sipcafe.com.au to').waitFor(); await p.locator('[data-own-domain]').scrollIntoViewIfNeeded() }, false)
  await w.close()
}
if (only.includes('site')) {
  const w = await browser(BASE, FAKE, size, await session('manager')), p = w.p; await db.del('business_onboarding', 'business_id=not.is.null').catch(() => {})
  const day = (d, open, close) => ({ day_of_week: d, is_closed: false, open, close })
  await w.c.route('**/api/site-preview', r => r.fulfill({ json: { ok: true, finalUrl: 'https://sipcafe.com.au/', title: 'Sip', description: null, ogImage: null, favicon: null, domain: 'sipcafe.com.au', isHttps: true, facts: { name: 'Sip Café', phone: null, address: { line1: '12 High Street', suburb: 'Kew', state: 'VIC', postcode: '3101' }, hours: [1, 2, 3, 4, 5].map(d => day(d, '07:00', '15:00')), items: [{ name: 'Flat white', price: '4.50', category: 'Coffee' }, { name: 'Ham and cheese toastie', price: '11.00', category: 'Toasties' }], no_price: 1, missing: ['a phone number'] } } }))
  await step(p, 'onboarding: read my website', async () => { await arrive(w, '/onboarding', 'button'); await p.waitForTimeout(3000); if (!(await p.locator('[data-from-website]').count())) await p.getByRole('button', { name: /start|begin|set up|go|continue|next/i }).first().click(); await p.locator('[data-from-website]').waitFor(); await p.getByLabel('Your website').fill('sipcafe.com.au'); await p.getByRole('button', { name: 'Read it' }).click(); await p.locator('[data-found]').waitFor() })
  await step(p, 'onboarding: used', async () => { await p.getByRole('button', { name: 'Use what is ticked' }).click(); await p.getByText(/Filled in:/).waitFor(); is('name', await p.getByPlaceholder('e.g. Global Liquor').inputValue(), 'Sip Café') })
  await w.close()
}
console.log(bad ? bad + ' wrong' : 'all right'); process.exit(bad ? 1 : 0)
