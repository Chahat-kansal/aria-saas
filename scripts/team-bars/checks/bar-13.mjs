// Bar 13 — open shifts sit in a top row. People needed against rostered shows per hour, by area, while editing.
import { must, sel, openRoster, weekShifts, openShifts, addDays, person, venueYmd, ms } from '../lib.mjs'

export default async function (t) {
  const { db, key } = t, W = key.week_start, sat = addDays(W, 5), areas = await db.rows('staff_areas'), shifts = await weekShifts(db, W)
  const open = (await openShifts(db)).filter(o => { const d = venueYmd(o.start_time, key.timezone); return d >= W && d <= addDays(W, 6) })
  t.stored('this week has 3 open shifts stored', open.length === 3, `${open.length}`, '3')
  await t.sabotage('the 3 stored open shifts are marked filled after they were counted', async () => { for (const o of open) await db.patch('staff_shifts', `id=eq.${o.id}`, { status: 'filled' }) })
  // People on, hour by hour, for one area on Saturday, from the stored week (a shift with parts counts in the area of each part's hours).
  const at = naive => Date.parse(naive.slice(0, 16) + ':00Z'), hourStart = h => at(`${sat}T00:00`) + h * 3600000
  const onAt = (area, hour) => shifts.filter(s => !s.absent && s.area_id === area && !s.parts && at(s.start_time) <= hourStart(hour) && at(s.end_time) >= hourStart(hour + 1)).length
  const w = await t.open(), p = w.p
  await openRoster(w, W, 'person')
  await t.reload(w, async () => { await must(p, 'roster-grid', {}, 240000); await p.waitForTimeout(2000) })
  // ── the open row ──
  const row = (await must(p, 'roster-open-row')).first(), firstPerson = (await must(p, 'roster-person-row')).first()
  const above = (await row.boundingBox())?.y < (await firstPerson.boundingBox())?.y, ids = await row.locator(sel('shift-chip', { 'staff-id': 'open' })).evaluateAll(c => c.map(x => x.getAttribute('data-shift-id')))
  t.shown('the open row is above every person row and holds the 3 stored open shifts', above && ids.length === 3 && open.every(o => ids.includes(o.id)), `${above ? 'above' : 'not above'} the people, ${ids.length} open chips`, 'above, 3')
  // ── the shape: needed against rostered, per hour, by area ──
  await (await must(p, 'roster-drawer-tab', { tab: 'shape' })).first().click(); await p.waitForTimeout(800)
  await must(p, 'roster-shape-hour')
  const cellsOf = () => p.locator(sel('roster-shape-hour', { day: sat })).evaluateAll(c => c.map(x => ({ hour: +x.getAttribute('data-hour'), area: x.getAttribute('data-area'), needed: x.getAttribute('data-needed'), rostered: x.getAttribute('data-rostered') })))
  const cells = await cellsOf(), hours = [7, 9, 11, 13, 15, 17, 19]
  let right = 0, tried = 0, known = 0; const wrong = []
  for (const a of areas) for (const h of hours) { tried++; const c = cells.find(x => x.area === a.id && x.hour === h), want = onAt(a.id, h); if (c && Number(c.rostered) === want) right++; else if (wrong.length < 3) wrong.push(`${a.name} ${h}:00 shows ${c ? c.rostered : 'nothing'}, stored ${want}`); if (c && c.needed !== 'unknown' && c.needed !== null && !isNaN(Number(c.needed))) known++ }
  t.shown('people rostered per hour, by area, on Saturday match the stored week', right === tried, `${right} of ${tried} area-hours${wrong.length ? '; ' + wrong.join('; ') : ''}`, `${tried} of ${tried}`)
  t.shown('people needed is a number for each of those area-hours', known === tried, `${known} of ${tried} have a number (the rest say unknown or nothing)`, `${tried} of ${tried}`)
  // ── while editing: add one shift, nothing saved, and the hour it covers goes up by one ──
  const ines = person(t.staff, 'Ines'), area = ines.department ? areas.find(a => a.name === ines.department) : areas[2], before = Number(cells.find(x => x.area === area.id && x.hour === 13)?.rostered)
  await (await must((await must(p, 'roster-cell', { 'staff-id': ines.id, day: sat })).first(), 'roster-add')).first().click()
  const box = (await must(p, 'roster-type-shift')).first(); await box.fill('12-4p'); const t0 = Date.now(); await box.press('Enter')
  const went = await p.waitForFunction(([s, n]) => Number(document.querySelector(s)?.getAttribute('data-rostered')) === n + 1, [sel('roster-shape-hour', { day: sat, hour: 13, area: area.id }), before], { timeout: 5000, polling: 50 }).then(() => Date.now() - t0, () => null)
  t.shown('while editing, the hour a new shift covers goes up by one in its area without saving', went !== null, went === null ? `stayed at ${before}` : `${before} to ${before + 1} in ${ms(went)}`, 'up by one')
  t.measured(`open row ${above && ids.length === 3 ? 'right' : 'wrong'}; rostered per hour by area right for ${right} of ${tried}; needed known for ${known} of ${tried}; live while editing: ${went === null ? 'no' : 'yes, ' + ms(went)}`)
}
