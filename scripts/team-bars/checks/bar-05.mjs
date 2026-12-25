// Bar 5 — availability and approved leave are painted on every row before the first shift is added.
// Judged on next week, which has no roster at all in the seed: what is painted must come from what people said and the leave approved.
import { must, sel, openRoster, weekShifts, addDays } from '../lib.mjs'

export default async function (t) {
  const { db, key } = t, W = addDays(key.week_start, 7), days = Array.from({ length: 7 }, (_, i) => addDays(W, i)), dow = d => new Date(d + 'T12:00:00Z').getUTCDay()
  const avail = await db.rows('staff_availability'), leave = (await db.rows('staff_leave', '&status=eq.approved')).filter(l => l.start_date <= days[6] && l.end_date >= W)
  // person|day -> 'cannot' (the whole day) or 'part' (some hours)
  const cant = new Map()
  for (const a of avail) for (const d of days) if (a.specific_date ? a.specific_date === d : a.day_of_week === dow(d)) { const k = a.staff_member_id + '|' + d, whole = !a.unavailable_from && !a.unavailable_until; cant.set(k, whole || cant.get(k) === 'cannot' ? 'cannot' : 'part') }
  const off = new Set(leave.flatMap(l => days.filter(d => d >= l.start_date && d <= l.end_date).map(d => l.staff_id + '|' + d)))
  t.stored('next week has no shifts yet, and availability and approved leave are stored for it', (await weekShifts(db, W)).length === 0 && cant.size >= 60 && off.size >= 4, `${(await weekShifts(db, W)).length} shifts, ${cant.size} person-days of can't work for ${new Set([...cant.keys()].map(k => k.split('|')[0])).size} people, ${off.size} person-days of approved leave`, '0 shifts, 60 or more, 4 or more')
  await t.sabotage('the stored availability of 8 people and the approved leave are wiped after the expected picture was read', async () => {
    for (const id of [...new Set(avail.map(a => a.staff_member_id))].slice(0, 8)) await db.del('staff_availability', `staff_member_id=eq.${id}`)
    for (const l of leave) await db.del('staff_leave', `id=eq.${l.id}`)
  })

  const w = await t.open(), p = w.p
  await openRoster(w, W, 'person')
  await t.reload(w, async () => { await must(p, 'roster-grid', {}, 240000); await p.waitForTimeout(2000) })
  await t.shot(w, 'empty-week')
  await must(p, 'roster-cell')
  const cells = await p.locator(sel('roster-cell')).evaluateAll(c => c.map(x => ({ k: x.getAttribute('data-staff-id') + '|' + x.getAttribute('data-day'), a: x.getAttribute('data-availability'), l: x.getAttribute('data-leave'), block: !!x.querySelector('[data-testid="roster-cant-work"]'), bar: !!x.querySelector('[data-testid="roster-leave-bar"]'), words: x.innerText.replace(/\s+/g, ' ') })))
  const by = new Map(cells.map(c => [c.k, c])), chips = await p.locator(sel('shift-chip')).count()
  t.shown('the week on screen is empty: no shift has been added', chips === 0, `${chips} shifts drawn`, '0')
  let right = 0, drawn = 0; const wrong = []
  for (const [k, kind] of cant) { const c = by.get(k); if (c?.a === kind) right++; else if (wrong.length < 4) wrong.push(`${t.staff.find(s => s.id === k.split('|')[0])?.first_name} ${k.split('|')[1]}: ${c ? c.a ?? 'nothing' : 'no cell'} (stored ${kind})`); if (c?.block) drawn++ }
  t.shown("every stored can't-work day is marked on that person's row, whole day or part", right === cant.size, `${right} of ${cant.size}${wrong.length ? '; for example ' + wrong.join('; ') : ''}`, `${cant.size} of ${cant.size}`)
  t.shown("each of them is painted as a can't-work block, not only marked", drawn === cant.size, `${drawn} of ${cant.size}`, `${cant.size} of ${cant.size}`)
  const extra = cells.filter(c => (c.a === 'cannot' || c.a === 'part') && !cant.has(c.k)).length
  t.shown("nobody is painted as can't work on a day they did not say", extra === 0, `${extra} cells`, '0')
  let onLeave = 0; for (const k of off) { const c = by.get(k); if (c?.l === 'approved' && c.bar && /leave|away/i.test(c.words)) onLeave++ }
  t.shown('every day of approved leave is painted on that person\'s row, with the word', onLeave === off.size, `${onLeave} of ${off.size}`, `${off.size} of ${off.size}`)
  t.measured(`can't work painted on ${right} of ${cant.size} person-days, approved leave on ${onLeave} of ${off.size}, before any shift`)
}
