// Bar 13 — open shifts sit in a top row. People needed against rostered shows per hour, by area, while editing.
import { must, sel, openRoster, weekShifts, openShifts, addDays, venueYmd, ms } from '../lib.mjs'

export default async function (t) {
  const { db, key } = t, W = key.week_start, holidays = (key.public_holidays_this_week ?? []).map(h => h.date), day = [5, 2, 1, 0].map(n => addDays(W, n)).find(d => !holidays.includes(d)), dayWord = new Date(day + 'T12:00:00Z').toLocaleDateString('en-AU', { weekday: 'long', timeZone: 'UTC' }), areas = await db.rows('staff_areas'), shifts = await weekShifts(db, W)
  const open = (await openShifts(db)).filter(o => { const d = venueYmd(o.start_time, key.timezone); return d >= W && d <= addDays(W, 6) })
  t.stored('this week has 3 open shifts stored', open.length === 3, `${open.length}`, '3')
  // What an area needs can only be kept once 27_area_needs.sql is applied. Where the column is there, a different number is stored for each area and the
  // screen must show exactly that; where it is not, "by area" is red and says why.
  const byArea = (await db.columns('pos_staffing_rules')).includes('area_id'), needOf = a => areas.findIndex(x => x.id === a) + 1
  if (byArea) { const outlet = (await db.rows('pos_outlets', '&is_default=eq.true'))[0].id, dw = new Date(day + 'T12:00:00Z').getUTCDay(); await db.put('pos_staffing_rules', areas.flatMap(a => Array.from({ length: 16 }, (_, i) => ({ business_id: t.staff[0].business_id, outlet_id: outlet, day_of_week: dw, hour_of_day: 6 + i, min_staff: needOf(a.id), area_id: a.id })))) }
  await t.sabotage('the 3 stored open shifts are marked filled after they were counted', async () => { for (const o of open) await db.patch('staff_shifts', `id=eq.${o.id}`, { status: 'filled' }) })
  // People on, hour by hour, for one area on one day of the week (Saturday, or an earlier day when that is a public holiday: the app
  // does not say how many are needed on one), from the stored week (a shift with parts counts in the area of each part's hours).
  const at = naive => Date.parse(naive.slice(0, 16) + ':00Z'), hourStart = h => at(`${day}T00:00`) + h * 3600000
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
  const cellsOf = () => p.locator(sel('roster-shape-hour', { day })).evaluateAll(c => c.map(x => ({ hour: +x.getAttribute('data-hour'), area: x.getAttribute('data-area'), needed: x.getAttribute('data-needed'), rostered: x.getAttribute('data-rostered') })))
  const cells = await cellsOf(), hours = [7, 9, 11, 13, 15, 17, 19]
  let right = 0, tried = 0, known = 0; const wrong = []
  for (const a of areas) for (const h of hours) { tried++; const c = cells.find(x => x.area === a.id && x.hour === h), want = onAt(a.id, h); if (c && Number(c.rostered) === want) right++; else if (wrong.length < 3) wrong.push(`${a.name} ${h}:00 shows ${c ? c.rostered : 'nothing'}, stored ${want}`); if (c && c.needed !== 'unknown' && c.needed !== null && !isNaN(Number(c.needed)) && (!byArea || Number(c.needed) === needOf(a.id))) known++ }
  // The whole shop, hour by hour, on its own lines. This is what the app can know today: its need comes from the shop's sales, not from an area.
  // It is measured so that what works is seen. It does NOT stand in for "by area": the lines after it are the bar's own condition.
  const answer = await p.evaluate(async week => { const r = await fetch('/api/staff/roster/dayline?week_start=' + week); return r.ok ? r.json() : null }, W)
  const needAt = h => { const x = (answer?.needs?.find(n => n.date === day)?.hours ?? []).filter(y => y.hour === h); return x.length ? x.reduce((n, y) => n + y.people, 0) : null }
  const shop = h => cells.find(x => x.area === 'all' && x.hour === h), shopOn = h => shifts.filter(s => !s.absent && at(s.start_time) <= hourStart(h) && at(s.end_time) >= hourStart(h + 1)).length
  const shopRostered = hours.filter(h => Number(shop(h)?.rostered ?? NaN) === shopOn(h)).length, shopNeeded = hours.filter(h => needAt(h) !== null && Number(shop(h)?.needed ?? NaN) === needAt(h)).length
  t.shown(`whole shop: people rostered per hour on ${dayWord} match the stored week`, shopRostered === hours.length, `${shopRostered} of ${hours.length} hours`, `${hours.length} of ${hours.length}`)
  t.shown(`whole shop: people needed per hour on ${dayWord} is the number the app works out from sales`, shopNeeded === hours.length, `${shopNeeded} of ${hours.length} hours${hours.some(h => needAt(h) === null) ? '; the app itself gives no need for some of them' : ''}`, `${hours.length} of ${hours.length}`)
  t.shown('people rostered per hour, by area, match the stored week', right === tried, `${right} of ${tried} area-hours${wrong.length ? '; ' + wrong.join('; ') : ''}`, `${tried} of ${tried}`)
  t.shown('people needed is known for each area and hour, and is the number stored for that area', known === tried, `${known} of ${tried} right${known === tried ? '' : byArea ? '' : '. As production is today the app can keep people needed only for the whole shop, not per area (27_area_needs.sql is not applied), so this part of the bar is not met'}`, `${tried} of ${tried}`)
  // ── while editing: add one shift, nothing saved, and the hour it covers goes up by one ──
  const dow = new Date(day + 'T12:00:00Z').getUTCDay(), cant = (await db.rows('staff_availability')).filter(a => (a.specific_date ? a.specific_date === day : a.day_of_week === dow)).map(a => a.staff_member_id), away = (await db.rows('staff_leave')).filter(l => l.start_date <= day && l.end_date >= day).map(l => l.staff_id)
  const free = t.staff.find(s => !cant.includes(s.id) && !away.includes(s.id) && !shifts.some(x => x.staff_member_id === s.id && x.start_time.slice(0, 10) === day)), area = areas.find(a => a.name === free.department), before = Number(cells.find(x => x.area === area.id && x.hour === 13)?.rostered)
  await (await must((await must(p, 'roster-cell', { 'staff-id': free.id, day })).first(), 'roster-add')).first().click()
  const box = (await must(p, 'roster-type-shift')).first(); await box.fill('12-4p'); const t0 = Date.now(); await box.press('Enter')
  const went = await p.waitForFunction(([s, n]) => Number(document.querySelector(s)?.getAttribute('data-rostered')) === n + 1, [sel('roster-shape-hour', { day, hour: 13, area: area.id }), before], { timeout: 5000, polling: 50 }).then(() => Date.now() - t0, () => null)
  t.shown('while editing, the hour a new shift covers goes up by one in its area without saving', went !== null, went === null ? `stayed at ${before}` : `${before} to ${before + 1} in ${ms(went)}`, 'up by one')
  const shopNow = await p.locator(sel('roster-shape-hour', { day, hour: 13, area: 'all' })).first().getAttribute('data-rostered', { timeout: 1000 }).catch(() => null), shopWas = shop(13)?.rostered ?? null
  t.shown('while editing, the whole shop figure for that hour goes up by one too', shopWas !== null && Number(shopNow) === Number(shopWas) + 1, `${shopWas ?? 'not shown'} to ${shopNow ?? 'not shown'}`, 'up by one')
  t.measured(`open row ${above && ids.length === 3 ? 'right' : 'wrong'}; rostered per hour by area right for ${right} of ${tried}; people needed by area known for ${known} of ${tried} (the bar needs all); whole shop: rostered right ${shopRostered} of ${hours.length} hours, needed right ${shopNeeded} of ${hours.length}; live while editing: ${went === null ? 'no' : 'yes, ' + ms(went)}`)
}
