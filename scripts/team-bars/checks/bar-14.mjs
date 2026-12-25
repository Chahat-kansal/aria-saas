// Bar 14 — one entry for many people at once (a public holiday, a meeting).
// Five people are ticked, one Meeting entry is made for Tuesday 2 pm to 3 pm, saved once, and each of the five must then have it.
import { must, sel, openRoster, saveDraft, weekShifts, addDays, person } from '../lib.mjs'

export default async function (t) {
  const { db, key } = t, W = addDays(key.week_start, 7), tue = addDays(W, 1), five = ['Zara', 'Ravi', 'Ines', 'Pita', 'Kit'].map(n => person(t.staff, n))
  t.stored('next week is empty before the entry', (await weekShifts(db, W)).length === 0, `${(await weekShifts(db, W)).length} shifts`, '0')
  const w = await t.open(), p = w.p
  await openRoster(w, W, 'person')
  // Everyone at once is offered too.
  await (await must(p, 'roster-select-all')).first().click(); await p.waitForTimeout(300)
  const everyone = Number(await (await must(p, 'roster-many-bar')).first().getAttribute('data-count'))
  await p.locator(sel('roster-select-all')).first().click(); await p.waitForTimeout(300)
  for (const x of five) await (await must(p, 'roster-select', { 'staff-id': x.id })).first().click()
  const ticked = Number(await (await must(p, 'roster-many-bar')).first().getAttribute('data-count'))
  await (await must(p, 'roster-many-action', { action: 'entry' })).first().click()
  const f = (await must(p, 'roster-many-form')).first()
  await (await must(f, 'roster-many-kind')).first().selectOption('meeting'); await (await must(f, 'roster-many-day')).first().fill(tue); await (await must(f, 'roster-many-start')).first().fill('14:00'); await (await must(f, 'roster-many-end')).first().fill('15:00')
  await (await must(f, 'roster-many-save')).first().click(); await p.waitForTimeout(800)
  await saveDraft(p)
  await t.sabotage('two of the five stored entries are taken away after it was saved', async () => { const r = (await db.rows('pos_rosters', `&week_start=eq.${W}`))[0]; if (r) await db.patch('pos_rosters', `id=eq.${r.id}`, { shifts: r.shifts.filter(s => ![five[0].id, five[1].id].includes(s.staff_member_id)) }) })
  const stored = await weekShifts(db, W), has = x => stored.filter(s => s.staff_member_id === x.id && s.start_time === `${tue}T14:00:00` && s.end_time === `${tue}T15:00:00`).length === 1
  t.stored('one save stored the entry for each of the five, and for nobody else', five.every(has) && stored.length === 5, `${five.filter(has).length} of 5 have it, ${stored.length} entries stored in all`, '5 of 5, 5 in all')
  await t.reload(w, async () => { await must(p, 'roster-grid', {}, 240000); await p.waitForTimeout(2000) })
  await t.shot(w, 'meeting-for-five')
  let seen = 0; for (const x of five) { const c = p.locator(sel('shift-chip', { 'staff-id': x.id, day: tue, start: '14:00', end: '15:00' })); if ((await c.count()) === 1 && /meeting/i.test(await c.first().innerText())) seen++ }
  t.shown('after a reload each of the five has it on Tuesday, and it says Meeting', seen === 5, `${seen} of 5`, '5 of 5')
  t.shown('ticking everyone counts all 35, and ticking five counts five', everyone === 35 && ticked === 5, `everyone: ${everyone}, five: ${ticked}`, '35 and 5')
  t.measured(`one entry reached ${five.filter(has).length} of 5 people in stored data and ${seen} of 5 on screen`)
}
