// M15 — super for each pay: due, marked as sent, late, and what is coming. Real page, real routes, pretend database.
//   node scripts/phone-pass/super-flow.mjs --out <dir> [--width 390]     (start.sh must be running)
import { p, FAKE, BASE, step, see, rows, is, finish, out, width } from './till-browser.mjs'
const H = { apikey: 'stub', authorization: 'Bearer stub', 'content-type': 'application/json', prefer: 'return=representation' }
const api = async (m, path, body) => { const r = await fetch(`${FAKE}/rest/v1/${path}`, { method: m, headers: H, body: body && JSON.stringify(body) }); if (!r.ok) throw new Error(path + ': ' + await r.text()) }
const day = n => new Date(Date.now() + n * 864e5).toLocaleDateString('en-CA', { timeZone: 'Australia/Melbourne' })
const id = n => `9caaaaaa-0000-4000-8000-${String(n).padStart(12, '0')}`
const staff = (await rows('staff_members', '&order=id&limit=3')), biz = staff[0].business_id
await api('DELETE', 'payroll_runs?id=not.is.null')
await api('PATCH', 'staff_members?id=not.is.null', { start_date: '2024-02-01' }); await api('PATCH', 'staff_members?id=eq.' + staff[2].id, { start_date: day(-9) })
const run = (n, from, to, paid, sent) => api('POST', 'payroll_runs', { id: id(n), business_id: biz, period_start: day(from), period_end: day(to), status: 'approved', pay_frequency: 'weekly', approved_at: new Date(Date.now() + paid * 864e5).toISOString(), updated_at: new Date().toISOString(), created_at: new Date().toISOString(), total_gross_cents: 300000, total_super_cents: 36000, total_net_estimate_cents: 250000, staff_count: 3,
  notes: [`Marked as paid on ${day(paid)}`, ...(sent ? [`Super sent on ${day(sent)}`] : [])].join('\n'), line_items: staff.slice(0, n === 2 ? 3 : 2).map((s, i) => ({ staff_member_id: s.id, staff_name: `${s.first_name} ${s.last_name ?? ''}`.trim(), super_cents: [14400, 12650, 8950][i], timesheet_ids: [] })) })
await run(1, -24, -18, -17, -16); await run(2, -10, -4, -3)
const main = p.locator('#main-content'), box = p.getByTestId('super-due')
await p.addLocatorHandler(p.getByRole('button', { name: 'Dismiss for today' }), async x => { await x.click() })
await p.addLocatorHandler(p.getByText('Skip tour', { exact: true }), async x => { await x.click() }, { noWaitAfter: true })
const snap = async name => { await box.scrollIntoViewIfNeeded(); await p.waitForTimeout(900); const h = await main.evaluate(e => e.scrollHeight + innerHeight - e.clientHeight); await p.setViewportSize({ width, height: Math.max(812, Math.min(h, 2400)) }); await p.waitForTimeout(400); await p.screenshot({ path: `${out}/${name}.png` }); await p.setViewportSize({ width, height: 812 }) }
await step('the next amount and its last day come first', async () => { await p.goto(BASE + '/dashboard/staff/payroll?tab=super', { waitUntil: 'domcontentloaded', timeout: 240000 }); await box.waitFor({ timeout: 60000 }); await see(/\$360\.00 in super, due by/); await see(/is new, so their \$89\.50 has until/); is('two pays', await p.getByTestId('super-pay').count(), 2); await snap('1-due') })
await step('mark it as sent', async () => { await box.getByRole('button', { name: 'I’ve sent it' }).click(); await box.getByRole('button', { name: 'Save' }).click(); await see('All super is marked as sent'); is('paid day kept', (await rows('payroll_runs', '&id=eq.' + id(2)))[0].notes, `Marked as paid on ${day(-3)}\nSuper sent on ${day(0)}`) })
await step('a late one is said plainly', async () => { await run(3, -40, -34, -33); await p.reload(); await see(/in super was due by/); await snap('2-late') })
await step('the BAS page shows the same', async () => { await p.goto(BASE + '/dashboard/bas', { waitUntil: 'domcontentloaded' }); await main.getByRole('button', { name: /super/i }).first().click(); await box.waitFor(); await see(/in super was due by/); await snap('3-bas') })
await finish()
