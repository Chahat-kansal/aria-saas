// REACH-1 — 1,300 customers: the number first, out of credit halfway, carry on, nobody twice.   node scripts/phone-pass/reach-flow.mjs --out <dir> [--width 390]
// start.sh must be running with CLICKSEND_USERNAME and CLICKSEND_API_KEY set to stub. fake-sms.cjs answers for clicksend.com.
import fs from 'node:fs'
import { p, FAKE, BASE, step, rows, is, finish, out, width } from './till-browser.mjs'
const H = { apikey: 'stub', authorization: 'Bearer stub', 'content-type': 'application/json', prefer: 'return=representation' }
const api = async (m, path, body) => { const r = await fetch(`${FAKE}/rest/v1/${path}`, { method: m, headers: H, body: body && JSON.stringify(body) }); if (!r.ok) throw new Error(path + ': ' + (await r.text()).slice(0, 300)); return r.json().catch(() => null) }
const biz = (await rows('staff_members', '&limit=1'))[0].business_id, log = () => (fs.existsSync('/tmp/sms.log') ? fs.readFileSync('/tmp/sms.log', 'utf8').trim().split('\n').filter(Boolean) : [])
fs.rmSync('/tmp/sms.log', { force: true }); fs.writeFileSync('/tmp/sms.cap', '700')
for (const t of ['campaign_recipients', 'campaigns', 'customer_winback_recipients', 'customer_winback_campaigns', 'sms_send_log', 'sms_suppression']) await api('DELETE', `${t}?id=not.is.null`).catch(e => console.log('skip', e.message.slice(0, 120)))
await api('DELETE', 'pos_customers?name=like.Reach*')
await api('PATCH', 'pos_customers?name=not.like.Reach*', { segment: 'regular' })
const mk = (i, o = {}) => ({ business_id: biz, name: 'Reach ' + i, phone: '+614' + String(20_000_000 + i), sms_consent: true, marketing_consent: true, segment: 'at_risk', ...o })
const all = [...Array.from({ length: 1300 }, (_, i) => mk(i)), ...Array.from({ length: 40 }, (_, i) => mk(5000 + i, { sms_consent: false })), ...Array.from({ length: 7 }, (_, i) => mk(6000 + i, { phone: null }))]
for (let i = 0; i < all.length; i += 200) await api('POST', 'pos_customers', all.slice(i, i + 200))
await api('POST', 'sms_suppression', { business_id: biz, phone: '+61420000003', reason: 'stop' })
const clear = async () => { for (const b of [p.getByRole('button', { name: 'Dismiss for today' }), p.getByText('Skip tour', { exact: true })]) { await b.first().waitFor({ timeout: 9000 }).catch(() => {}); if (await b.first().isVisible().catch(() => false)) await b.first().click({ timeout: 5000 }).catch(() => {}) } }
const head = p.getByTestId('reach-head'), until = async (re, ms = 200000) => { const t = Date.now(); for (;;) { const s = await head.innerText().catch(() => ''); if (re.test(s)) return s; if (Date.now() - t > ms) throw new Error('head is: ' + s); await p.waitForTimeout(300) } }
const shot = n => p.screenshot({ path: `${out}/${n}.png` })
const made = () => rows('campaigns', '&name=eq.Reach%20test').then(a => a[0])
await step('the number comes first and nothing has gone', async () => {
  await p.goto(BASE + '/dashboard/marketing', { waitUntil: 'domcontentloaded', timeout: 240000 })
  await clear(); await p.getByRole('button', { name: '+ Create Campaign' }).click(); await p.getByRole('button', { name: /^At risk/ }).click(); await p.getByRole('button', { name: 'Continue →' }).click()
  await p.getByPlaceholder('e.g. Weekend winback blast').fill('Reach test'); await p.locator('textarea').first().fill('Hi {first_name}, coffee is on us this week at {business_name}.'); await p.getByRole('button', { name: 'Review →' }).click()
  await p.getByRole('button', { name: 'Check the number and send' }).click()
  const s = await until(/Text .* people\?/); await p.waitForTimeout(500); await shot('1-number'); console.log(s, '|', (await p.getByTestId('reach-out').innerText()).replace(/\n/g, '; ')); is('asks', /1,299 people/.test(s), true); is('sent so far', log().length, 0)
})
await step('a send without the right number is refused', async () => {
  const c = await made(), go = b => p.evaluate(async ([u, b]) => { const r = await fetch(u, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }); return r.status }, [`/api/marketing/campaigns/${c.id}/send`, b])
  is('none', await go({}), 409); is('wrong', await go({ confirm_count: 5 }), 409); is('sent so far', log().length, 0)
})
await step('out of credit after 700, and it says so', async () => {
  await p.getByRole('button', { name: /^Text 1,299 people/ }).click(); const s = await until(/Sent to/); console.log(s); await shot('2-stopped'); is('texts', log().length, 700); is('says', s, 'Sent to 700 people'); is('campaign', (await made()).status, 'active')
})
await step('carry on reaches the rest, and nobody twice', async () => {
  fs.writeFileSync('/tmp/sms.cap', '99999'); await p.locator('dialog').getByRole('button', { name: 'Close', exact: true }).click(); await p.getByRole('button', { name: 'Carry on' }).first().click()
  is('left', await until(/Text the other/), 'Text the other 599 people?'); await p.getByRole('button', { name: /^Text 599/ }).click(); await until(/Sent to/)
  const l = log(); is('texts', l.length, 1299); is('different numbers', new Set(l).size, 1299); is('opted out person', l.includes('+61420000003'), false); const c = await made(); is('campaign', [c.status, c.sent_count].join(), 'completed,1299')
})
await step('a second send is refused', async () => { const c = await made(); is('status', await p.evaluate(async u => (await fetch(u, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"confirm_count":1299}' })).status, `/api/marketing/campaigns/${c.id}/send`), 409); is('texts', log().length, 1299) })
await step('winback: number, send, done', async () => {
  fs.rmSync('/tmp/sms.log', { force: true }); await p.goto(BASE + '/dashboard/customers/winback/new', { waitUntil: 'domcontentloaded', timeout: 240000 }); await p.getByRole('button', { name: 'Next →' }).click(); await p.getByRole('button', { name: 'Review →' }).click(); await p.getByRole('button', { name: 'Check the number and send' }).click()
  await until(/Text 1,299 people\?/); await shot('3-winback'); is('before', log().length, 0); await p.getByRole('button', { name: /^Text 1,299/ }).click(); await until(/Sent to 1,299/); is('texts', new Set(log()).size, 1299); is('lines', log().length, 1299)
})
const post = (u, b) => p.evaluate(async ([u, b]) => { const r = await fetch(u, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }); return { status: r.status, ...(await r.json()) } }, [u, b])
await step('survey: past 1,000 sales, not twice in 90 days', async () => {
  fs.rmSync('/tmp/sms.log', { force: true }); await api('DELETE', 'sms_send_log?id=not.is.null'); await api('DELETE', 'pos_sales?sale_number=like.RCH*')
  const who = (await rows('pos_customers', '&name=like.Reach*&sms_consent=eq.true&phone=not.is.null&limit=1000')).slice(0, 400)
  const sales = Array.from({ length: 1400 }, (_, i) => ({ business_id: biz, customer_id: who[Math.floor(i / 3.5)].id, sale_number: 'RCH' + i, status: 'completed', total_amount: 5, created_at: new Date(Date.now() - i * 60000).toISOString() }))
  for (let i = 0; i < sales.length; i += 200) await api('POST', 'pos_sales', sales.slice(i, i + 200))
  const look = await post('/api/aria/nps', { business_id: biz, preview: true }); is('reaches', look.count >= 399 && look.count <= 400, true); is('two texts each, an emoji', look.texts > look.count, true); is('before', log().length, 0)
  is('no number', (await post('/api/aria/nps', { business_id: biz })).status, 409); const r = await post('/api/aria/nps', { business_id: biz, confirm_count: look.count }); is('sent', r.sent, look.count); is('texts', new Set(log()).size, look.count)
  const again = await post('/api/aria/nps', { business_id: biz, preview: true }); is('asked again', again.count, 0); await api('DELETE', 'pos_sales?sale_number=like.RCH*')
})
await step('the fourth sender', async () => {
  fs.rmSync('/tmp/sms.log', { force: true }); const u = '/api/aria/marketing-campaigns', c = (await post(u, { name: 'Reach four', channel: 'sms', campaign_type: 'manual', message_template: 'Hi {name}' })).campaign
  const look = await post(u, { action: 'send_campaign', campaign_id: c.id, preview: true }); is('past 200', look.count > 1299, true); is('no number', (await post(u, { action: 'send_campaign', campaign_id: c.id })).status, 409)
  const r = await post(u, { action: 'send_campaign', campaign_id: c.id, confirm_count: look.count }); is('sent', r.sent, look.count); is('texts', new Set(log()).size, look.count); is('lines', log().length, look.count)
})
await step('planned for later: approved now, sent by the job, and it can be stopped', async () => {
  fs.rmSync('/tmp/sms.log', { force: true }); await p.goto(BASE + '/dashboard/marketing', { waitUntil: 'domcontentloaded', timeout: 240000 }); await clear()
  const plan = async name => {
    await p.getByRole('button', { name: '+ Create Campaign' }).click(); await p.getByRole('button', { name: /^At risk/ }).click(); await p.getByRole('button', { name: 'Continue →' }).click()
    await p.getByPlaceholder('e.g. Weekend winback blast').fill(name); await p.locator('textarea').first().fill('Hi {first_name}, see you Saturday.')
    const d = new Date(Date.now() + 26 * 3600e3); await p.locator('input[type=datetime-local]').fill(d.toISOString().slice(0, 10) + 'T09:00'); await p.getByRole('button', { name: 'Review →' }).click(); await p.getByRole('button', { name: 'Check the number and plan it' }).click()
    await until(/Text 1,299 people on .*9:00 am\?/); await shot('4-plan'); await p.getByRole('button', { name: /^Yes, text 1,299/ }).click(); console.log(await until(/^Set for/)); await p.locator('dialog').getByRole('button', { name: 'Close', exact: true }).click(); await p.getByText(/Goes to 1,299 people on/).first().waitFor()
  }
  const cron = async () => { const r = await fetch(BASE + '/api/cron/campaigns-due', { headers: { authorization: 'Bearer stub' } }); return { status: r.status, ...(await r.json()) } }, get = n => rows('campaigns', '&name=eq.' + encodeURIComponent(n)).then(a => a[0])
  await plan('Reach stop'); await shot('5-list'); await p.getByRole('button', { name: 'Stop it' }).first().click(); await p.waitForTimeout(1500); await api('PATCH', 'campaigns?name=eq.Reach%20stop', { scheduled_at: new Date(Date.now() - 60000).toISOString() })
  await plan('Reach later'); is('not before its time', [(await cron()).started, log().length].join(), '0,0')
  await api('PATCH', 'campaigns?name=eq.Reach%20later', { scheduled_at: new Date(Date.now() - 60000).toISOString() })
  const [a, b] = await Promise.all([cron(), cron()]); is('two runs at once start it once', a.started + b.started, 1); const l = log(); is('texts', l.length, 1299); is('different numbers', new Set(l).size, 1299)
  const c = await get('Reach later'); is('campaign', [c.status, c.sent_count].join(), 'completed,1299'); is('the stopped one', (await get('Reach stop')).status, 'scheduled'); is('no login', (await fetch(BASE + '/api/cron/campaigns-due')).status, 401)
})
await finish()
