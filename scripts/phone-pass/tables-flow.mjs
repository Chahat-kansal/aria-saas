// A party over several tables, real buttons, against the pretend database, in any till design.
//   node scripts/phone-pass/tables-flow.mjs --out <dir> [--design docket] [--theme light] [--width 384]     (start.sh must be running)
import { p, c, BASE, step, tap, rows, until, is, small, add, finish } from './till-browser.mjs'
const i = process.argv.indexOf('--design'), design = i < 0 ? '' : process.argv[i + 1]
if (design) await c.addInitScript(d => localStorage.setItem('aria_till_design', d), design)
const item = add, see = t => p.getByText(t).locator('visible=true').first().waitFor()
const held = async () => (await rows('pos_tables')).filter(t => t.current_sale_id).map(t => t.name).sort()

await p.goto(BASE + '/pos/terminal', { waitUntil: 'domcontentloaded', timeout: 240000 })
await step('till opens', async () => { await p.locator('[data-product-id]').first().waitFor({ state: 'attached', timeout: 90000 }); await p.waitForTimeout(3000); const stay = p.getByRole('button', { name: 'Stay' }); if (await stay.count()) await stay.click() })
await step('order for table 3', async () => { await item(1); await item(2); await tap('Table or tab'); await see('Free tables'); await tap(/^Table 3/); await see('For') })
await step('add tables 4 and 5 before sending', async () => { await tap('Add tables'); await see('Which tables are they at?'); await tap(/^Table 4/); await tap(/^Table 5/); is('small controls', await small(), []) })
await step('the order says all three', async () => { await tap('Use these 3 tables'); await see('Tables 3 + 4 + 5') })
await step('sent: all three taken, docket names them', async () => { await tap('Send to kitchen'); await until('tables', held, ['3', '4', '5']); await until('docket', async () => [...new Set((await rows('pos_kds_tickets')).map(t => t.table_label))], ['Tables 3 + 4 + 5']) })
await step('the bill', async () => { await p.goto(BASE + '/pos/terminal?table_id=' + (await rows('pos_tables')).find(t => t.name === '5').id, { waitUntil: 'domcontentloaded' }); await see('Change tables'); await see('Tables 3 + 4 + 5') })
await step('swap 5 for 6', async () => { await tap('Change tables'); await tap(/^Table 5/); await tap(/^Table 6/); await tap('Use these 3 tables'); await until('tables', held, ['3', '4', '6']); await see('Tables 3 + 4 + 6') })
await step('pay it all', async () => { await tap(/^Pay A\$/); await p.waitForTimeout(800); await see(/Paying/); await see('Tables 3 + 4 + 6') })
await step('paid: all free', async () => {
  if (!(await p.getByRole('button', { name: /Confirm Payment/i }).isVisible().catch(() => false))) await p.getByRole('button', { name: /Take payment|^Charge/i }).locator('visible=true').first().click()
  await p.waitForTimeout(1200); const done = p.getByRole('button', { name: /Confirm Payment|^(Paid|Done|Approved|Complete|It went through)/i }).locator('visible=true'); if (await done.count()) await done.first().click()
  await until('tables', held, []); is('left open', (await rows('pos_sales', '&source=eq.open_bill&status=in.(draft,partial_paid)')).length, 0) })
await finish()
