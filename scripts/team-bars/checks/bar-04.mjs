// Bar 4 — day, week, 4 weeks and custom dates, with presets (today, this week, next week, last week). Filter by area. Choose and sort the columns.
// Every view is judged against what is stored for the dates it says it is showing.
import { must, sel, count, openRoster, setView, weekShifts, openShifts, addDays, venueYmd } from '../lib.mjs'

export default async function (t) {
  const { db, key } = t, W = key.week_start
  // ── stored: what each range should hold ──
  const weeks = {}; for (const k of [-1, 0, 1]) weeks[addDays(W, k * 7)] = await weekShifts(db, addDays(W, k * 7))
  const open = await openShifts(db), all = Object.values(weeks).flat()
  const inRange = (from, to) => all.filter(s => s.start_time.slice(0, 10) >= from && s.start_time.slice(0, 10) <= to).length + open.filter(o => { const d = venueYmd(o.start_time, key.timezone); return d >= from && d <= to }).length
  const areas = await db.rows('staff_areas'), night = areas.find(a => a.name === 'Night Fill')
  const want = { day: inRange(key.today, key.today), week: inRange(W, addDays(W, 6)), last: inRange(addDays(W, -7), addDays(W, -1)), next: inRange(addDays(W, 7), addDays(W, 13)), custom: inRange(addDays(W, 1), addDays(W, 3)) }
  t.stored('this week and last week are stored with about 150 shifts each', want.week >= 130 && want.last >= 130, `this week ${want.week} (open shifts included), last week ${want.last}`, '130 or more each')
  await t.sabotage('20 stored shifts of this week are taken away after the expected numbers were read', async () => { const r = (await db.rows('pos_rosters', `&week_start=eq.${W}`))[0]; await db.patch('pos_rosters', `id=eq.${r.id}`, { shifts: r.shifts.slice(20) }) })

  const w = await t.open(), p = w.p
  await openRoster(w, W, 'person')
  // ── choose columns, then reload: the choice has to stay ──
  await (await must(p, 'roster-columns')).first().click()
  for (const [col, on] of [['area', true], ['diff', true], ['job', false]]) { const b = (await must(p, 'roster-column-toggle', { col })).first(); if (((await b.getAttribute('aria-pressed')) === 'true') !== on) await b.click() }
  await p.keyboard.press('Escape'); await p.waitForTimeout(500)
  await t.reload(w, async () => { await must(p, 'roster-grid', {}, 240000); await p.waitForTimeout(1500) })
  const cols = async col => count(p, 'roster-col', { col })
  t.shown('the columns chosen (area and difference on, job off) are still chosen after a reload', (await cols('area')) >= 35 && (await cols('diff')) >= 23 && (await cols('job')) === 0, `area on ${await cols('area')} rows, difference on ${await cols('diff')}, job on ${await cols('job')}`, 'area on 35, difference on 23 or more, job on 0')

  const grid = () => p.locator(sel('roster-grid')).first(), range = async () => `${await grid().getAttribute('data-from')} to ${await grid().getAttribute('data-to')}`, chips = () => count(p, 'shift-chip')
  const settle = () => p.waitForTimeout(1500)
  // ── the four views ──
  t.shown('week view shows Monday to Sunday and every stored shift of the week', (await range()) === `${W} to ${addDays(W, 6)}` && (await chips()) === want.week, `${await range()}, ${await chips()} shifts drawn`, `${W} to ${addDays(W, 6)}, ${want.week} shifts`)
  await setView(p, 'day'); await settle()
  t.shown('day view shows one day', (await grid().getAttribute('data-from')) === (await grid().getAttribute('data-to')), await range(), 'one day')
  await setView(p, 'weeks'); await settle()
  { const f = await grid().getAttribute('data-from'), to = await grid().getAttribute('data-to'); t.shown('4 weeks view shows 28 days', !!f && addDays(f, 27) === to, `${f} to ${to}`, '28 days') }
  await setView(p, 'area'); await settle()
  // A shift that changes area part-way is rightly drawn in both areas, so different shifts are counted here, not chips.
  { const ids = new Set(await p.locator(sel('shift-chip')).evaluateAll(c => c.map(x => x.getAttribute('data-shift-id')))).size; t.shown('week by area shows every stored shift of the week', ids === want.week, `${ids} different shifts drawn (${await chips()} chips)`, `${want.week}`) }
  await setView(p, 'person'); await settle()
  // ── presets, each one click ──
  const preset = async name => { await (await must(p, 'roster-preset', { preset: name })).first().click(); await settle() }
  await preset('last-week')
  t.shown('"last week" shows last week and its stored shifts', (await range()) === `${addDays(W, -7)} to ${addDays(W, -1)}` && (await chips()) === want.last, `${await range()}, ${await chips()} shifts drawn`, `${addDays(W, -7)} to ${addDays(W, -1)}, ${want.last} shifts`)
  await preset('next-week')
  t.shown('"next week" shows next week', (await range()) === `${addDays(W, 7)} to ${addDays(W, 13)}` && (await chips()) === want.next, `${await range()}, ${await chips()} shifts drawn`, `${addDays(W, 7)} to ${addDays(W, 13)}, ${want.next} shifts`)
  await preset('this-week')
  t.shown('"this week" comes back to this week', (await range()) === `${W} to ${addDays(W, 6)}`, await range(), `${W} to ${addDays(W, 6)}`)
  await preset('today')
  t.shown('"today" shows today and its stored shifts', (await range()) === `${key.today} to ${key.today}` && (await chips()) === want.day, `${await range()}, ${await chips()} shifts drawn`, `${key.today} to ${key.today}, ${want.day} shifts`)
  await preset('custom')
  await (await must(p, 'roster-date-from')).first().fill(addDays(W, 1)); await (await must(p, 'roster-date-to')).first().fill(addDays(W, 3)); await (await must(p, 'roster-date-apply')).first().click(); await settle()
  t.shown('custom dates show exactly those dates and their stored shifts', (await range()) === `${addDays(W, 1)} to ${addDays(W, 3)}` && (await chips()) === want.custom, `${await range()}, ${await chips()} shifts drawn`, `${addDays(W, 1)} to ${addDays(W, 3)}, ${want.custom} shifts`)
  await preset('this-week'); await setView(p, 'person'); await settle()

  // ── filter by area ──
  const inNight = new Set(weeks[W].filter(s => s.area_id === night.id || (s.parts ?? []).some(x => x.area_id === night.id)).map(s => s.staff_member_id))
  await (await must(p, 'roster-area-filter')).first().selectOption(night.id); await settle()
  const rows = await p.locator(sel('roster-person-row')).evaluateAll(r => r.filter(x => x.getBoundingClientRect().height > 0).map(x => x.getAttribute('data-staff-id')))
  t.shown('filtering by Night Fill leaves exactly the people rostered there', rows.length === inNight.size && rows.every(id => inNight.has(id)), `${rows.length} rows`, `${inNight.size} people`)
  await p.locator(sel('roster-area-filter')).first().selectOption(''); await settle()

  // ── sort by a click on each heading, a second click reverses ──
  const stored = Object.fromEntries(t.staff.map(s => { const mine = weeks[W].filter(x => x.staff_member_id === s.id), hours = +mine.reduce((n, x) => n + Number(x.hours), 0).toFixed(2), agreed = s.custom_fields?.hr?.week_hours ?? null; return [s.id, { name: `${s.first_name} ${s.last_name}`, hours, agreed, diff: agreed === null ? null : +(hours - agreed).toFixed(2), area: [...new Set(mine.map(x => x.area_name))].sort().join(', ') }] }))
  const order = () => p.locator(sel('roster-person-row')).evaluateAll(r => r.map(x => x.getAttribute('data-staff-id')))
  const sorted = (ids, col) => { const v = ids.map(id => stored[id]?.[col]).filter(x => x !== null && x !== ''), cmp = (a, b) => (typeof a === 'number' ? a - b : String(a).localeCompare(String(b))); const up = v.every((x, i) => !i || cmp(v[i - 1], x) <= 0), down = v.every((x, i) => !i || cmp(v[i - 1], x) >= 0); return up && down ? 'flat' : up ? 'up' : down ? 'down' : 'none' }
  const bad = []
  for (const col of ['name', 'hours', 'agreed', 'diff', 'area']) {
    const h = (await must(p, 'roster-sort', { col })).first()
    await h.click(); await p.waitForTimeout(600); const one = sorted(await order(), col)
    await h.click(); await p.waitForTimeout(600); const two = sorted(await order(), col)
    if (one === 'none' || two === 'none' || (one === two && one !== 'flat')) bad.push(`${col} (${one}, then ${two})`)
  }
  t.shown('one click on a heading sorts by that column, and a second click reverses it: name, hours, agreed, difference, area', !bad.length, bad.length ? 'not in order: ' + bad.join('; ') : 'all five in order both ways', 'all five')
  t.measured(`${t.bar.pass.length} conditions tried: views, presets, custom dates, area filter, columns kept after a reload, five sort headings`)
}
