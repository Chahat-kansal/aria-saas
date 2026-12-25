// Bar 3 — at 1366x768 at least 20 people show without scrolling, each with name, area, rostered and agreed hours and the difference.
// Name column and day row stay fixed. Sort by any column in one click. A week opens in under 2 seconds.
// Ported 25 Dec from the old schedule's markers to the names in CONTRACT.md, when the new grid was built.
// The roster is judged as it opens: nothing is switched on, hidden or scrolled first, because that is what a manager meets.
import { must, sel, rowsInSight, ms } from '../lib.mjs'

const h1 = n => String(+(+n).toFixed(1))
const NEEDED = 20, OPEN_MS = 2000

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
  // The old schedule drawing in the grid's place = not built.
  await w.go(path); await p.locator(`${sel('roster-grid')}, [aria-label="Schedule"]`).first().waitFor({ state: 'attached', timeout: 240000 }).catch(() => {})
  await must(p, 'roster-grid', {}, 5000)
  const ready = async () => { await p.locator(sel('roster-person-row')).first().waitFor({ timeout: 240000 }); await p.locator(`${sel('roster-person-row')} ${sel('shift-chip')}`).first().waitFor({ timeout: 240000 }) }
  // ── how long the week takes to open: five fresh opens after the first; the MIDDLE one is judged, so one lucky open cannot pass it ──
  await ready(); await p.waitForTimeout(2000)
  const times = []
  for (let i = 0; i < 5; i++) { const at = Date.now(); await w.go(path); await ready(); times.push(Date.now() - at); await p.waitForTimeout(1500) }
  await t.reload(w, ready); await p.waitForTimeout(2500)
  await t.shot(w, 'as-it-opens')

  // ── on the screen, as it opens ──
  const seen = await rowsInSight(p)
  const drawn = await p.locator(sel('roster-person-row')).evaluateAll(r => r.map(x => { const n = x.querySelector('[data-testid="roster-person-name"]'), cols = {}; let cut = 0; for (const c of x.querySelectorAll('[data-testid="roster-col"]')) { cols[c.getAttribute('data-col')] = { v: c.getAttribute('data-value'), text: c.innerText.replace(/\s+/g, ' ').trim() }; if (c.scrollWidth > c.clientWidth + 1 && c.getAttribute('data-col') === 'area') cut = 1 } return { id: x.getAttribute('data-staff-id'), name: (n?.innerText ?? '').replace(/\s+/g, ' ').trim(), nameCut: !!n && n.scrollWidth > n.clientWidth + 1, areaCut: !!cut, cols } }))
  const of = id => drawn.find(d => d.id === id)
  t.shown('all 35 stored people have a row on the roster', drawn.length === 35 && people.every(x => !!of(x.id)), `${drawn.length} rows`, '35')
  t.shown(`at least ${NEEDED} people rows wholly in sight without scrolling`, seen.in_sight >= NEEDED, `${seen.in_sight} of ${seen.total} in sight (a row is ${seen.row_height}px tall)`, `${NEEDED} or more`)

  // Each row's own words, column by column, against what is stored for that person. The number must be in the words, not only in the attribute.
  const has = { name: 0, area: 0, 'rostered hours': 0, 'agreed hours': 0, difference: 0 }, judged = { name: 35, area: 0, 'rostered hours': 35, 'agreed hours': 0, difference: 0 }
  const says = (c, n) => !!c && Number(c.v) === n && new RegExp(`(^|[^\\d.])${h1(Math.abs(n)).replace('.', '\\.')}(?![\\d.])`).test(c.text)
  for (const x of people) {
    const d = of(x.id), c = d?.cols ?? {}
    if (d?.name === x.name) has.name++
    if (says(c.hours, x.rostered)) has['rostered hours']++
    if (x.areas.length) { judged.area++; if (x.areas.every(a => c.area?.text.includes(a))) has.area++ }
    if (x.agreed === null) continue
    judged['agreed hours']++; if (says(c.agreed, x.agreed)) has['agreed hours']++
    const diff = +(x.rostered - x.agreed).toFixed(1)
    // Over and under must be told apart in the words (a sign, or "over" / "under"), not by colour alone.
    if (diff !== 0) { judged.difference++; if (says(c.diff, diff) && (diff > 0 ? /\+|over/i : /[-\u2212]|under/i).test(c.diff.text)) has.difference++ }
  }
  const full = c => judged[c] > 0 && has[c] === judged[c]
  t.shown('each row shows the name', full('name'), `${has.name} of 35`, '35 of 35')
  t.shown('each row shows the area or areas the person is rostered in', full('area'), `${has.area} of ${judged.area} rostered people`, `${judged.area} of ${judged.area}`)
  t.shown('each row shows the rostered hours stored for that person', full('rostered hours'), `${has['rostered hours']} of 35`, '35 of 35')
  t.shown('each row with agreed hours shows them', full('agreed hours'), `${has['agreed hours']} of ${judged['agreed hours']}`, `${judged['agreed hours']} of ${judged['agreed hours']}`)
  t.shown('each row whose rostered and agreed hours differ shows the difference, over or under', full('difference'), `${has.difference} of ${judged.difference}`, `${judged.difference} of ${judged.difference}`)
  t.note(`Cut short with dots on screen: ${drawn.filter(d => d.nameCut).length} names, ${drawn.filter(d => d.areaCut).length} areas. The full words are in the row but a person cannot read the end of them.`)

  // ── sort by any column in one click: each of the five the bar names has a heading, and ONE click on it puts the rows in that order ──
  const rowsNow = () => p.locator(sel('roster-person-row')).evaluateAll(r => r.map(x => ({ id: x.getAttribute('data-staff-id'), area: x.querySelector('[data-testid="roster-col"][data-col="area"]')?.innerText.replace(/\s+/g, ' ').trim() ?? '' })))
  const stored = Object.fromEntries(people.map(x => [x.id, { name: x.name, hours: x.rostered, agreed: x.agreed, diff: x.agreed === null ? null : +(x.rostered - x.agreed).toFixed(1) }])), unsorted = []
  for (const col of ['name', 'area', 'hours', 'agreed', 'diff']) {
    const h = p.locator(sel('roster-sort', { col })).first(); if (!(await h.count())) { unsorted.push(`${col} (no heading)`); continue }
    await h.click(); await p.waitForTimeout(500)
    const v = (await rowsNow()).map(r => (col === 'area' ? r.area : stored[r.id]?.[col])).filter(x => x !== null && x !== undefined && x !== ''), cmp = (a, b) => (typeof a === 'number' ? a - b : String(a).localeCompare(String(b)))
    if ((await h.getAttribute('aria-pressed')) !== 'true' || !v.length || !(v.every((x, i) => !i || cmp(v[i - 1], x) <= 0) || v.every((x, i) => !i || cmp(v[i - 1], x) >= 0))) unsorted.push(`${col} (not in order)`)
  }
  t.shown('one click on a heading sorts by it, for name, area, rostered hours, agreed hours and difference', !unsorted.length, unsorted.length ? 'not sorting: ' + unsorted.join(', ') : 'all five', 'all five')

  // ── the day row stays put (at 1366), then the name column in a 1000px window: at 1366 the whole week fits, so there is nothing to scroll there ──
  const NARROW = 1000, grid = p.locator(sel('roster-grid')).first()
  const pin = (axis, name) => grid.evaluate(async (b, [axis, name]) => {
    const wait = () => new Promise(r => setTimeout(r, 350)), all = b.querySelectorAll(`[data-testid="${name}"]`), e = all[Math.min(axis === 'x' ? 5 : 0, all.length - 1)], edge = () => e.getBoundingClientRect()[axis === 'x' ? 'left' : 'top'], k = axis === 'x' ? 'scrollLeft' : 'scrollTop'
    if (!e) return { why: `${name} was not found in the grid` }
    b.scrollLeft = 0; b.scrollTop = 0; await wait(); const from = edge()
    b[k] = 400; await wait(); const to = edge(), by = Math.round(b[k]); b[k] = 0; await wait()
    return { ok: by > 50 && Math.abs(to - from) < 1.5, by }
  }, [axis, name])
  const down = await pin('y', 'roster-day-heading')
  await p.setViewportSize({ width: NARROW, height: t.viewport.height }); await p.waitForTimeout(1200)
  const side = (await grid.count()) ? await pin('x', 'roster-person-name') : { why: `the grid is not drawn in a ${NARROW}px window` }
  await t.shot(w, 'narrow-window')
  const pinned = { name: !!side.ok, day: !!down.ok, movedX: side.by ?? 0, movedY: down.by ?? 0 }
  await p.setViewportSize(t.viewport)
  const told = (r, what) => r.why ?? (r.by > 50 ? `${r.ok ? 'fixed over' : 'moved with'} a ${r.by}px scroll` : `${what} did not scroll, so this could not be tried`)
  t.shown('the name column stays fixed when the week is scrolled sideways', pinned.name, `${told(side, 'the week')} (in a ${NARROW}px wide window)`, 'fixed')
  t.shown('the day row stays fixed when the people are scrolled down', pinned.day, told(down, 'the people'), 'fixed')

  // ── the time ──
  const middle = [...times].sort((a, b) => a - b)[2]
  t.shown('the week opens in under 2 seconds', middle < OPEN_MS, `${ms(middle)}, the middle of five opens (${times.map(x => (x / 1000).toFixed(2)).join(', ')} s)`, 'under 2 s')
  t.note('The time is from asking for the page to the first person row and the first shift being drawn.')
  t.measured(`${seen.in_sight} of 35 people in sight without scrolling (needs ${NEEDED}); week opened in ${(middle / 1000).toFixed(2)} s, middle of five (needs under 2 s); row shows ${Object.keys(has).filter(full).join(', ') || 'none of the five'}; name column ${pinned.name ? 'fixed' : 'not fixed'}, day row ${pinned.day ? 'fixed' : 'not fixed'}; sorts by ${5 - unsorted.length} of 5`)
}
