// Bar 3 — at 1366x768 at least 20 people show without scrolling, each with name, area, rostered and agreed hours and the difference.
// Name column and day row stay fixed. Sort by any column in one click. A week opens in under 2 seconds.
// The roster is judged as it opens: nothing is switched on, hidden or scrolled first, because that is what a manager meets.
import { rowsInSight, ms } from '../lib.mjs'

const h1 = n => String(+(+n).toFixed(1))
const NEEDED = 20, OPEN_MS = 2000, COLUMNS = ['name', 'area', 'rostered hours', 'agreed hours', 'difference']

export default async function (t) {
  const { key, db } = t
  // ── stored: who and what should be on this week ──
  const week = (await db.rows('pos_rosters', `&week_start=eq.${key.week_start}`))[0], shifts = (week?.shifts ?? []).filter(s => s.start_time)
  const people = t.staff.map(p => {
    const mine = shifts.filter(s => s.staff_member_id === p.id), rostered = +mine.reduce((n, s) => n + Number(s.hours), 0).toFixed(2), agreed = p.custom_fields?.hr?.week_hours ?? (p.employment_type === 'full_time' ? 38 : null)
    return { id: p.id, name: `${p.first_name} ${p.last_name}`, rostered, agreed, areas: [...new Set(mine.map(s => s.area_name).filter(Boolean))] }
  })
  t.stored('35 people and the week of about 150 shifts are stored', people.length === 35 && shifts.length >= 130 && shifts.length <= 170, `${people.length} people, ${shifts.length} shifts`, '35 people, 130 to 170 shifts')

  const w = await t.open(), p = w.p, path = '/dashboard/staff/roster?week=' + key.week_start
  await t.sabotage('10 of the 35 people are dropped from what the screen is sent', () => p.route('**/api/staff/roster/dayline**', async route => {
    try {
      const r = await route.fetch(), j = await r.json(); if (Array.isArray(j.people)) j.people = j.people.slice(0, 25)
      await route.fulfill({ response: r, json: j })
    } catch { await route.abort().catch(() => {}) } // the page was closed while this was in the air
  }))
  const ready = async () => { await p.locator('[data-person]').first().waitFor({ timeout: 240000 }); await p.locator('[data-shift]').first().waitFor({ timeout: 240000 }) }
  // ── how long the week takes to open: three fresh opens after one to let the dev server build the page; the quickest is the one judged ──
  await w.go(path); await ready(); await p.waitForTimeout(2000)
  const times = []
  for (let i = 0; i < 3; i++) { const at = Date.now(); await w.go(path); await ready(); times.push(Date.now() - at); await p.waitForTimeout(1500) }
  await t.reload(w, ready); await p.waitForTimeout(2500)
  await t.shot(w, 'as-it-opens')

  // ── on the screen, as it opens ──
  const seen = await rowsInSight(p)
  const drawn = await p.evaluate(() => [...document.querySelectorAll('[data-person]')].map(r => ({ id: r.getAttribute('data-person'), text: (r.firstElementChild?.innerText ?? '').replace(/\s+/g, ' ').trim() })))
  t.shown('all 35 stored people have a row on the roster', drawn.length === 35 && people.every(x => drawn.some(d => d.id === x.id && d.text.includes(x.name))), `${drawn.length} rows`, '35, each with its stored name')
  t.shown(`at least ${NEEDED} people rows wholly in sight without scrolling`, seen.in_sight >= NEEDED, `${seen.in_sight} of ${seen.total} in sight (a row is ${seen.row_height}px tall)`, `${NEEDED} or more`)

  // Each row's own words against what is stored for that person.
  const has = { name: 0, area: 0, 'rostered hours': 0, 'agreed hours': 0, difference: 0 }, judged = { area: 0, 'agreed hours': 0, difference: 0 }
  for (const x of people) {
    const text = drawn.find(d => d.id === x.id)?.text ?? ''
    if (text.includes(x.name)) has.name++
    const rest = text.replace(x.name, ' ')
    if (new RegExp(`(^|[^\\d.])${h1(x.rostered).replace('.', '\\.')}(?![\\d.])`).test(rest)) has['rostered hours']++
    if (x.areas.length) { judged.area++; if (x.areas.every(a => rest.includes(a))) has.area++ }
    if (x.agreed !== null) {
      judged['agreed hours']++
      const agreedAt = new RegExp(`(^|[^\\d.])${h1(x.agreed).replace('.', '\\.')}(?![\\d.])[^\\d]*agreed`).test(rest)
      if (agreedAt) has['agreed hours']++
      // The difference has to be a figure of its own, beside the two it comes from: only judged where it is not zero.
      const diff = +(x.rostered - x.agreed).toFixed(1)
      if (diff !== 0) { judged.difference++; const others = rest.replace(new RegExp(`(^|[^\\d.])${h1(x.rostered).replace('.', '\\.')}(?![\\d.])`), ' ').replace(new RegExp(`(^|[^\\d.])${h1(x.agreed).replace('.', '\\.')}(?![\\d.])`), ' '); if (new RegExp(`(^|[^\\d.])${h1(Math.abs(diff)).replace('.', '\\.')}(?![\\d.])`).test(others)) has.difference++ }
    }
  }
  t.shown('each row shows the name', has.name === 35, `${has.name} of 35`, '35 of 35')
  t.shown('each row shows the area or areas the person is rostered in', has.area === judged.area, `${has.area} of ${judged.area} rostered people`, `${judged.area} of ${judged.area}`)
  t.shown('each row shows the rostered hours stored for that person', has['rostered hours'] === 35, `${has['rostered hours']} of 35`, '35 of 35')
  t.shown('each row with agreed hours shows them', has['agreed hours'] === judged['agreed hours'], `${has['agreed hours']} of ${judged['agreed hours']}`, `${judged['agreed hours']} of ${judged['agreed hours']}`)
  t.shown('each row whose rostered and agreed hours differ shows the difference', judged.difference > 0 && has.difference === judged.difference, `${has.difference} of ${judged.difference}`, `${judged.difference} of ${judged.difference}`)

  // ── the name column and the day row stay put ──
  const box = p.locator('[data-line-box]')
  const pinned = await box.evaluate(async b => {
    const wait = () => new Promise(r => setTimeout(r, 350))
    const row = [...b.querySelectorAll('[data-person]')][5], name = row?.firstElementChild, head = b.querySelector('button[aria-label^="Sort by"]')?.closest('div')?.parentElement
    if (!row || !name || !head) return { name: false, day: false, why: 'the rows or the day row were not found' }
    b.scrollLeft = 0; b.scrollTop = 0; await wait()
    const n0 = name.getBoundingClientRect().left, room = b.scrollWidth - b.clientWidth
    b.scrollLeft = Math.min(room, 400); await wait()
    const n1 = name.getBoundingClientRect().left, movedX = b.scrollLeft
    b.scrollLeft = 0; const d0 = head.getBoundingClientRect().top, tall = b.scrollHeight - b.clientHeight
    b.scrollTop = Math.min(tall, 400); await wait()
    const d1 = head.getBoundingClientRect().top, movedY = b.scrollTop
    b.scrollTop = 0; await wait()
    return { name: movedX > 50 && Math.abs(n1 - n0) < 1.5, day: movedY > 50 && Math.abs(d1 - d0) < 1.5, movedX, movedY }
  })
  t.shown('the name column stays fixed when the week is scrolled sideways', pinned.name, pinned.why ?? (pinned.movedX > 50 ? (pinned.name ? `fixed over a ${pinned.movedX}px scroll` : `moved with a ${pinned.movedX}px scroll`) : 'the week does not scroll sideways, so this could not be tried'))
  t.shown('the day row stays fixed when the people are scrolled down', pinned.day, pinned.why ?? (pinned.movedY > 50 ? (pinned.day ? `fixed over a ${pinned.movedY}px scroll` : `moved with a ${pinned.movedY}px scroll`) : 'the people do not scroll, so this could not be tried'))

  // ── sort by any column in one click: the five the bar names must each have a heading that sorts ──
  const heads = await p.locator('button[aria-label^="Sort by"]').evaluateAll(b => b.map(x => x.getAttribute('aria-label').replace(/^Sort by /, '')))
  const want = { name: /name/i, area: /area/i, 'rostered hours': /^hours$|rostered/i, 'agreed hours': /agreed/i, difference: /difference|over|under|owed/i }
  const missing = COLUMNS.filter(c => !heads.some(h => want[c].test(h)))
  let sorts = 0; const order = () => p.locator('[data-person]').evaluateAll(r => r.map(x => x.getAttribute('data-person')).join())
  for (const h of heads) { const before = await order(), b = p.getByRole('button', { name: 'Sort by ' + h, exact: true }); await b.click(); await p.waitForTimeout(500); if ((await b.getAttribute('aria-pressed')) === 'true' && ((await order()) !== before || h === heads[0])) sorts++ }
  t.shown('one click on a heading sorts by it, for name, area, rostered hours, agreed hours and difference', !missing.length && sorts === heads.length, `headings that sort: ${heads.join(', ') || 'none'}${missing.length ? `; none for ${missing.join(', ')}` : ''}`, 'all five')

  // ── the time ──
  const best = Math.min(...times)
  t.shown('the week opens in under 2 seconds', best < OPEN_MS, `${ms(best)} at best (three opens: ${times.map(ms).join(', ')})`, 'under 2 s')
  t.note('The time is from asking for the page to the first person row and the first shift being drawn, on the development server.')
  t.measured(`${seen.in_sight} of 35 people in sight without scrolling (needs ${NEEDED}); week opened in ${ms(best)} (needs under 2 s); row shows ${COLUMNS.filter(c => has[c] === (c === 'name' || c === 'rostered hours' ? 35 : judged[c]) && (judged[c] ?? 1) > 0).join(', ') || 'none of the five'}; name column ${pinned.name ? 'fixed' : 'not fixed'}, day row ${pinned.day ? 'fixed' : 'not fixed'}`)
}
