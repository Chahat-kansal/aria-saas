// Bar 10 — a 1 to 4 week repeating pattern per person fills future weeks. A one-off change does not break it.
// Ines is given three shifts in next week's draft; they are made her pattern; the three weeks after must fill. One shift is then taken off
// in the first filled week, the pattern is filled again, and that shift must stay off while the later weeks stay whole.
import { must, sel, openRoster, saveDraft, seedDraft, weekShifts, addDays, person, menuPick } from '../lib.mjs'

export default async function (t) {
  const { db, key } = t, W1 = addDays(key.week_start, 7), ines = person(t.staff, 'Ines'), ahead = [2, 3, 4].map(n => addDays(key.week_start, n * 7))
  await seedDraft(db, key, W1, [0, 2, 4].map(d => ({ who: ines, day: addDays(W1, d), start: '07:00', end: '11:00', area: 2 })))
  const mine = async week => (await weekShifts(db, week)).filter(s => s.staff_member_id === ines.id && !s.absent)
  t.stored('before: Ines has 3 shifts next week, none in the three weeks after, and no pattern', (await mine(W1)).length === 3 && (await Promise.all(ahead.map(mine))).every(x => !x.length) && !(await db.rows('staff_members', `&id=eq.${ines.id}`))[0].custom_fields?.pattern, '3, then 0, 0, 0; no pattern', '3, then 0, 0, 0; no pattern')
  const w = await t.open(), p = w.p, name = async () => (await must(p.locator(sel('roster-person-row', { 'staff-id': ines.id })), 'roster-person-name')).first()
  await openRoster(w, W1, 'person')
  const fill = async () => { await menuPick(p, await name(), 'repeating'); const f = (await must(p, 'pattern-form')).first(); return f }
  let f = await fill()
  await (await must(f, 'pattern-weeks')).first().selectOption('1'); await (await must(f, 'pattern-from-week')).first().click(); await (await must(f, 'pattern-save')).first().click(); await p.waitForTimeout(800)
  await (await must(p, 'pattern-fill')).first().click(); await p.waitForTimeout(2500); await p.keyboard.press('Escape')
  const pat = (await db.rows('staff_members', `&id=eq.${ines.id}`))[0].custom_fields?.pattern, filled = await Promise.all(ahead.map(mine))
  const same = list => list.length === 3 && list.every(s => s.start_time.slice(11, 16) === '07:00' && s.end_time.slice(11, 16) === '11:00' && [1, 3, 5].includes(new Date(s.start_time.slice(0, 10) + 'T12:00:00Z').getUTCDay()))
  t.stored('the pattern is stored: 1 week, 3 shifts', pat?.weeks === 1 && pat?.shifts?.length === 3, pat ? `${pat.weeks} week, ${pat.shifts?.length} shifts` : 'no pattern stored', '1 week, 3 shifts')
  t.stored('the three weeks ahead each hold her 3 shifts, same days and times', filled.every(same), filled.map(x => x.length).join(', '), '3, 3, 3')
  // ── a one-off change: take Wednesday off in the first filled week, then fill again ──
  await openRoster(w, ahead[0], 'person')
  await menuPick(p, (await must(p, 'shift-chip', { 'staff-id': ines.id, day: addDays(ahead[0], 2) })).first(), 'take-off'); await saveDraft(p)
  f = await fill(); await (await must(p, 'pattern-fill')).first().click(); await p.waitForTimeout(2500); await p.keyboard.press('Escape')
  await t.sabotage("Ines's stored shifts in the last filled week are taken away", async () => { const r = (await db.rows('pos_rosters', `&week_start=eq.${ahead[2]}`))[0]; if (r) await db.patch('pos_rosters', `id=eq.${r.id}`, { shifts: r.shifts.filter(s => s.staff_member_id !== ines.id) }) })
  const again = await Promise.all(ahead.map(mine))
  t.stored('the shift taken off stays off after filling again, and the later weeks are still whole', again[0].length === 2 && same(again[1]) && same(again[2]), again.map(x => x.length).join(', '), '2, 3, 3')
  await openRoster(w, ahead[2], 'person')
  await t.reload(w, async () => { await must(p, 'roster-grid', {}, 240000); await p.waitForTimeout(2000) })
  const chips = await p.locator(sel('shift-chip', { 'staff-id': ines.id })).evaluateAll(c => c.map(x => `${x.getAttribute('data-day')} ${x.getAttribute('data-start')}`))
  t.shown('four weeks out, after a reload, her three pattern shifts are on her row', chips.length === 3 && chips.every(c => c.endsWith('07:00')), chips.join(', ') || 'none', '3 at 07:00')
  t.measured(`weeks ahead filled: ${filled.map(x => x.length).join(', ')} (needs 3, 3, 3); after a one-off change and a refill: ${again.map(x => x.length).join(', ')} (needs 2, 3, 3)`)
}
