// M16 — what Aria decides about people: all off, then some on, and the owner's words follow.   node scripts/phone-pass/decisions-flow.mjs --out <dir> [--width 390]   (start.sh must be running)
import { p, FAKE, BASE, step, see, rows, is, finish, out, width } from './till-browser.mjs'
const H = { apikey: 'stub', authorization: 'Bearer stub', 'content-type': 'application/json', prefer: 'return=representation' }
const api = async (m, path, body) => { const r = await fetch(`${FAKE}/rest/v1/${path}`, { method: m, headers: H, body: body && JSON.stringify(body) }); if (!r.ok) throw new Error(path + ': ' + await r.text()) }
const biz = (await rows('staff_members', '&limit=1'))[0].business_id
await api('DELETE', 'agent_settings?agent_type=in.(team_rules,auto_roster,early_pay,team_hiring)'); await api('DELETE', 'pos_loyalty_config?business_id=eq.' + biz)
await p.addLocatorHandler(p.getByRole('button', { name: 'Dismiss for today' }), async x => { await x.click() })
await p.addLocatorHandler(p.getByText('Skip tour', { exact: true }), async x => { await x.click() }, { noWaitAfter: true })
const snap = async name => { await p.waitForTimeout(900); const h = await p.locator('#main-content').evaluate(e => e.scrollHeight + innerHeight - e.clientHeight); await p.setViewportSize({ width, height: Math.max(812, Math.min(h, 3600)) }); await p.waitForTimeout(400); await p.screenshot({ path: `${out}/${name}.png` }); await p.setViewportSize({ width, height: 812 }) }
const on = () => p.getByTestId('decision').evaluateAll(a => a.filter(x => x.dataset.decides === 'aria').length)
let before = 0
await step('everything off', async () => { await p.goto(BASE + '/dashboard/compliance/decisions', { waitUntil: 'domcontentloaded', timeout: 240000 }); await see(/kinds of decision about people by itself/); await see(/None of the decisions these words cover/); before = await on(); await snap('1-off') })
await step('two on', async () => {
  await api('POST', 'agent_settings', { business_id: biz, agent_type: 'team_rules', config: { timesheet_auto_approve: true, timesheet_tolerance_min: 5, block_rest: true } })
  await p.reload(); await see(/kinds of decision about people by itself/); is('two more', await on(), before + 2)
  const w = await p.getByTestId('policy-words').innerText(); is('words', [/approving a staff timesheet/.test(w), /refusing a shift swap/.test(w), /applicant|roster,/.test(w)].join(), 'true,true,false'); await snap('2-on')
})
await step('reached from Compliance', async () => { await p.goto(BASE + '/dashboard/compliance', { waitUntil: 'domcontentloaded' }); await p.getByRole('link', { name: 'What Aria decides about people' }).click(); await see(/kinds of decision about people/) })
await finish()
