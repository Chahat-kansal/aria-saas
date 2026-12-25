// Bar 23 — exception to timecard to roster and back in 3 clicks, person and week kept, with next and previous person.
// Roster and timecard can be open side by side on a laptop.
// The person is one of last week's seeded problems (started 18 minutes late). Every click the check makes is counted.
import { must, openMenu, sel, sheetsOf, venueHm, venueYmd, addDays } from '../lib.mjs'

export default async function (t) {
  const { db, key } = t, W = key.last_week_start, late = key.problems.find(x => x.kind === 'late_in'), id = late.staff_member_id
  const sheet = (await sheetsOf(db, key, id, W)).find(s => s.id === late.sheet_id)
  t.stored('the person has a stored late start in last week', !!sheet, sheet ? `${late.name}, ${late.date}, in at ${venueHm(sheet.clock_in, key.timezone)}` : 'not found', 'found')
  await t.sabotage('the stored late start is put right before the screen opens, so the person has nothing flagged', () => db.patch('pos_timesheets', `id=eq.${late.sheet_id}`, { clock_in: new Date(Date.parse(sheet.clock_in) - (late.minutes + 2) * 60000).toISOString() }))
  const w = await t.open(), p = w.p, card = () => p.locator(sel('timecard', { 'staff-id': id, from: W })).first()
  await w.go('/dashboard/staff/timesheets?week=' + W)
  await p.locator(`${sel('exceptions-row')}, [aria-label="Timesheet check"]`).first().waitFor({ state: 'attached', timeout: 240000 }).catch(() => {})
  const row = (await must(p, 'exceptions-row', { 'staff-id': id }, 15000)).first()
  let clicks = 0; const kept = []
  // click 1: to the timecard
  await (await must(row, 'exception-open-timecard')).first().click(); clicks++
  kept.push((await card().waitFor({ timeout: 30000 }).then(() => true, () => false)) ? 'timecard' : 'timecard LOST')
  if (!kept[0].endsWith('LOST')) await must(p, 'timecard', { 'staff-id': id, from: W })
  // click 2: to the roster, same person and week
  await (await must(p, 'timecard-to-roster')).first().click(); clicks++
  const grid = p.locator(sel('roster-grid', { from: W })).first(), focus = p.locator(sel('roster-person-row', { 'staff-id': id, focus: 'true' })).first()
  kept.push((await grid.waitFor({ timeout: 30000 }).then(() => true, () => false)) && (await focus.count()) ? 'roster' : 'roster LOST')
  await must(p, 'roster-grid', { from: W })
  // click 3: back to the timecard
  // The contract lets the way back be on the row or in the person's menu. Opening a menu is a click too, and is counted: the bar is 3 in all.
  const way = p.locator(sel('roster-to-timecard')).first(), onRow = await way.waitFor({ timeout: 3000 }).then(() => true, () => false)
  if (!onRow) { await (await must(focus, 'roster-person-name')).first().click({ button: 'right' }); clicks++; await openMenu(p); await must(p, 'roster-to-timecard') }
  await way.click(); clicks++
  kept.push((await card().waitFor({ timeout: 30000 }).then(() => true, () => false)) ? 'timecard' : 'timecard LOST')
  // A reload must land on the same person and week: the address has to hold both.
  await t.reload(w, async () => { await must(p, 'timecard', {}, 240000); await p.waitForTimeout(1500) })
  const inShown = await card().locator(sel('timecard-day', { day: late.date })).locator(sel('timecard-in')).first().getAttribute('data-value').catch(() => null)
  t.shown('exception to timecard to roster and back took 3 clicks, and person and week were kept at each step', clicks === 3 && kept.join() === 'timecard,roster,timecard', `${clicks} clicks: ${kept.join(', ')}${onRow ? '' : '; the way back is inside the right-click menu, which is one click more'}`, '3 clicks: timecard, roster, timecard')
  t.shown('after a reload it is still that person and week, showing the stored late start', (await card().count()) === 1 && inShown === venueHm(sheet.clock_in, key.timezone), `${(await card().count()) ? 'same person and week' : 'person or week lost'}, in shown as ${inShown ?? 'nothing'}`, `same, ${venueHm(sheet.clock_in, key.timezone)}`)
  // ── next and previous person, same week ──
  const who = async () => ({ id: await p.locator(sel('timecard')).first().getAttribute('data-staff-id'), from: await p.locator(sel('timecard')).first().getAttribute('data-from') })
  await (await must(p, 'timecard-next')).first().click(); await p.waitForTimeout(1500); const next = await who()
  await (await must(p, 'timecard-prev')).first().click(); await p.waitForTimeout(1500); const back = await who()
  t.shown('next goes to another person in the same week, and previous comes back', !!next.id && next.id !== id && next.from === W && back.id === id && back.from === W && t.staff.some(s => s.id === next.id), `next: ${t.staff.find(s => s.id === next.id)?.first_name ?? 'nobody'} (${next.from}); previous: ${back.id === id ? late.name : 'someone else'}`, 'another person, then back')
  // ── side by side ──
  if (t.size === 'laptop') {
    await (await must(p, 'split-open')).first().click(); await p.waitForTimeout(1500)
    const split = (await must(p, 'split-view')).first()
    const both = await split.evaluate(s => { const g = s.querySelector('[data-testid="roster-grid"]')?.getBoundingClientRect(), c = s.querySelector('[data-testid="timecard"]')?.getBoundingClientRect(); return g && c ? { grid: Math.round(g.width), card: Math.round(c.width), apart: g.right <= c.left + 1 || c.right <= g.left + 1, seen: g.top < innerHeight && c.top < innerHeight } : null })
    const same = (await split.locator(sel('timecard', { 'staff-id': id, from: W })).count()) === 1 && (await split.locator(sel('roster-grid', { from: W })).count()) === 1
    t.shown('roster and timecard are open side by side, each at least 500px wide, on the same person and week', !!both && both.apart && both.seen && both.grid >= 500 && both.card >= 500 && same, both ? `roster ${both.grid}px, timecard ${both.card}px, ${both.apart ? 'side by side' : 'overlapping'}${same ? '' : ', person or week lost'}` : 'one of the two is missing', '500px or more each')
    await t.shot(w, 'side-by-side')
  }
  t.measured(`${clicks} clicks (needs 3); kept: ${kept.join(', ')}; next and previous: ${next.id && next.id !== id && back.id === id ? 'yes' : 'no'}`)
}
