// CANOPY-SHIFT-1 — a whole day in a real browser against the pretend database: closed → open → run → close → open again.
//   DDL=drafts node scripts/phone-pass/fake-supabase.mjs 54399   ·   next start -p 3199   ·   node scripts/phone-pass/canopy-flow.mjs --all --width 1280
import { p, c, BASE, FAKE, shot, step, tap, see, rows, is, finish } from './till-browser.mjs'
const H = { apikey: 'stub', 'content-type': 'application/json' }, biz = '11111111-1111-4111-8111-111111111111'
const del = (t, q = 'id=not.is.null') => fetch(`${FAKE}/rest/v1/${t}?${q}`, { method: 'DELETE', headers: H })
const add = async (t, d) => { const r = await fetch(`${FAKE}/rest/v1/${t}`, { method: 'POST', headers: { ...H, prefer: 'return=representation' }, body: JSON.stringify(d) }); if (!r.ok) throw new Error(t + ' ' + await r.text()) }
const api = async (m, u, d) => { const r = await c.request.fetch(BASE + u, { method: m, data: d, headers: { 'content-type': 'application/json' } }); return { s: r.status(), j: await r.json().catch(() => null) } }
const at = (days, hour) => { const d = new Date(Date.now() - days * 864e5); d.setHours(hour, 20, 0, 0); return d.toISOString() }
process.env.TZ = 'Australia/Melbourne'
await del('canopy_shifts'); await del('pos_cash_sessions'); await del('pos_sales'); await del('pos_timesheets', 'clock_out=is.null')
const shape = { 7: 90, 8: 240, 9: 310, 10: 220, 11: 180, 12: 330, 13: 260, 14: 120, 15: 80 }
for (const w of [7, 14, 21]) for (const [h, v] of Object.entries(shape)) await add('pos_sales', { business_id: biz, status: 'completed', total_amount: v * (1 + w / 100), payment_method: 'card', created_at: at(w, Number(h)) })
const go = async () => { await p.goto(BASE + '/canopy'); await p.waitForTimeout(2500) }
await step('before: closed, says so, nothing invented', async () => { await go(); await see(/is closed$/); await shot('before') })
await step('open: the till opens with the cash typed, and the day is on record', async () => {
  await p.getByLabel('Cash in the drawer to start').fill('200'); await tap(/^Open /); await see(/is open$/); await p.waitForTimeout(1500); await shot('open')
  const s = await rows('pos_cash_sessions'); is('one till, $200', [s.length, Number(s[0].opening_float), s[0].status], [1, 200, 'open']); is('one day', (await rows('canopy_shifts')).map(x => x.status), ['open'])
})
await step('a second tap opens nothing twice', async () => { is('ok', (await api('POST', '/api/canopy/shift', { op: 'open' })).s, 200); is('still one', (await rows('canopy_shifts')).length, 1) })
await step('running: a cash and a card sale show up', async () => {
  const sid = (await rows('pos_cash_sessions'))[0].id
  for (const [m, a] of [['cash', 37.5], ['card', 412]]) await add('pos_sales', { business_id: biz, session_id: sid, status: 'completed', total_amount: a, payment_method: m, created_at: new Date().toISOString() })
  await add('pos_sales', { business_id: biz, session_id: sid, status: 'voided', total_amount: 99, payment_method: 'card', created_at: new Date().toISOString() })
  await go(); await see(/2 sales so far, \$449\.50/); await shot('running')
})
await step('it will not close with the till open', async () => { const r = await api('POST', '/api/canopy/shift', { op: 'close' }); is('refused', r.s, 409); console.log('    ', r.j.error) })
await step('close: count the cash, then the record', async () => {
  await tap(/Close for the day/); await shot('closing'); const box = p.getByRole('checkbox')
  await p.getByRole('button', { name: /^Close / }).last().click().catch(() => {}); if (await box.count()) await box.check()
  await p.getByLabel(/Cash in the drawer/).fill('235'); await p.getByLabel(/tomorrow/).fill('Milk comes at 6'); await p.getByRole('button', { name: /^Close (?!for)/ }).click()
  await see('How the day went'); await p.waitForTimeout(1200); await shot('closed'); await p.screenshot({ path: '/tmp/till-flow/record.png', fullPage: true })
  const s = (await rows('pos_cash_sessions'))[0], d = (await rows('canopy_shifts'))[0]
  is('expected 237.50, counted 235', [s.expected_cash_cents, s.actual_cash_cents, s.variance_cents, s.status], [23750, 23500, -250, 'closed'])
  is('record', [d.status, d.record.sales.total, d.record.sales.count, d.record.voids, d.record.tills[0].difference, d.record.note, d.record.unread], ['closed', 449.5, 2, 1, -2.5, 'Milk comes at 6', []]); console.log('    ', JSON.stringify(d.record))
})
await step('closing twice changes nothing', async () => { const a = JSON.stringify((await rows('canopy_shifts'))[0]); is('ok', (await api('POST', '/api/canopy/shift', { op: 'close' })).s, 200); is('same', JSON.stringify((await rows('canopy_shifts'))[0]), a) })
await step('open again carries on the same day', async () => { await tap(/Open again/); await see(/is open$/); is('one row', (await rows('canopy_shifts')).map(x => x.status), ['open']) })
await step('a day never closed is named the next day', async () => { await fetch(`${FAKE}/rest/v1/canopy_shifts?id=not.is.null`, { method: 'PATCH', headers: H, body: JSON.stringify({ business_date: '2026-12-20', opened_at: '2026-12-19T21:00:00Z' }) }); await go(); await see(/20 December was never closed/); await shot('overdue') })
await finish()
