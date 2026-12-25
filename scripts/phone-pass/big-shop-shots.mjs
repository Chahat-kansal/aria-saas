// PHONE-PASS, the big shop — proof that it loads: the roster week and the timesheets page at laptop and phone size, with the numbers.
//   SHOP=big bash scripts/phone-pass/start.sh     then     node scripts/phone-pass/big-shop-shots.mjs --out <dir> [--base …] [--fake …]
// Each page is opened once to let the dev server build it, then timed on a second, fresh open.
import { mkdirSync, writeFileSync } from 'node:fs'
import { browser, database, rowsInSight, SIZES, ms } from '../team-bars/lib.mjs'
const opt = (k, d) => { const i = process.argv.indexOf('--' + k); return i < 0 ? d : process.argv[i + 1] }
const out = opt('out', '/tmp/big-shop-shots'), BASE = opt('base', 'http://127.0.0.1:3199'), FAKE = opt('fake', 'http://127.0.0.1:54399')
mkdirSync(out, { recursive: true })
const db = database(FAKE); await db.reset()
const key = await db.shop()
if (key.shop !== 'big') { console.log('The harness is running the small cafe. Start it with SHOP=big.'); process.exit(2) }
const staff = await db.rows('staff_members', '&status=eq.active')
if (staff.length !== 35) { console.log(`Expected 35 people, found ${staff.length}.`); process.exit(2) }
const session = await db.session(), report = { today: key.today, week: key.week_start, sizes: {} }

for (const size of Object.keys(SIZES)) {
  const w = await browser(BASE, FAKE, size, session), r = (report.sizes[size] = {})
  // The roster week.
  const roster = async () => { const t = Date.now(); await w.go('/dashboard/staff/roster?week=' + key.week_start); await w.p.locator('[data-person]').first().waitFor({ timeout: 240000 }); await w.p.locator('[data-shift]').first().waitFor({ timeout: 240000 }); return Date.now() - t }
  await roster(); await w.p.waitForTimeout(2500)
  r.roster_opened_in = ms(await roster()); await w.p.waitForTimeout(2500)
  const seen = await rowsInSight(w.p, true)
  r.roster_people_rows = seen.total; r.roster_people_in_sight_without_scrolling = seen.in_sight; r.roster_row_height_px = seen.row_height
  r.roster_shifts_drawn = await w.p.locator('[data-shift]').count()
  r.roster_wider_than_screen_px = await w.p.evaluate(() => document.documentElement.scrollWidth - innerWidth)
  await w.p.screenshot({ path: `${out}/roster-week-${SIZES[size].width}x${SIZES[size].height}.png` })
  // Timesheets, this week and then last week (where the 12 seeded problems are).
  for (const [name, week] of [['this-week', key.week_start], ['last-week', key.last_week_start]]) {
    const sheets = async () => { const t = Date.now(); await w.go('/dashboard/staff/timesheets?week=' + week); await w.p.getByRole('region', { name: 'Timesheet check' }).waitFor({ timeout: 240000 }); return Date.now() - t }
    await sheets(); const took = await sheets(); await w.p.waitForTimeout(1500)
    r[`timesheets_${name.replace('-', '_')}_opened_in`] = ms(took)
    r[`timesheets_${name.replace('-', '_')}_heading`] = (await w.p.getByRole('region', { name: 'Timesheet check' }).locator('h2').innerText()).replace(/\s+/g, ' ')
    await w.p.screenshot({ path: `${out}/timesheets-${name}-${SIZES[size].width}x${SIZES[size].height}.png` })
    if (name === 'last-week') await w.p.screenshot({ path: `${out}/timesheets-${name}-${SIZES[size].width}x${SIZES[size].height}-whole-page.png`, fullPage: true })
  }
  await w.close()
}
writeFileSync(`${out}/numbers.json`, JSON.stringify(report, null, 1))
console.log(JSON.stringify(report, null, 1))
