// Bar 6 — add a shift in one drag in under 3 seconds. Move it in one drag. Copy it to 4 other days in 3 actions.
// On a phone the plan asks for one shift added (or moved): tap "+", tap a usual shift.
// Next week is empty in the seed, so everything on it afterwards was put there by this check. The paths are in CONTRACT.md.
import { must, openMenu, sel, openRoster, setView, saveDraft, weekShifts, addDays, person, ms } from '../lib.mjs'

const ADD_MS = 3000
export default async function (t) {
  const { db, key } = t, W = addDays(key.week_start, 7), mon = W, wed = addDays(W, 2), zara = person(t.staff, 'Zara')
  t.stored('next week is empty before anything is added', (await weekShifts(db, W)).length === 0, `${(await weekShifts(db, W)).length} shifts`, '0')
  const w = await t.open(), p = w.p, phone = t.size === 'phone'
  const cell = async (who, day) => (await must(p, 'roster-cell', { 'staff-id': who.id, day })).first()
  const chipsOf = (who, day) => p.locator(sel('shift-chip', { 'staff-id': who.id, ...(day ? { day } : {}) }))
  const mid = async l => { await l.scrollIntoViewIfNeeded(); const b = await l.boundingBox(); if (!b) throw new Error('not on the screen'); return b }
  let other = null, usualOffered = true
  let actions = 0, took = null, copied = 0, moved = false

  if (phone) {
    await openRoster(w, W)
    const c = await cell(zara, mon), plus = (await must(c, 'roster-add')).first(), at = Date.now()
    // The path is two taps. When no usual shift is offered that is a red line of its own, and the shift is typed instead so the rest is still measured.
    await plus.tap(); await must(p, 'roster-type-shift'); usualOffered = (await p.locator(sel('roster-usual-shift')).count()) > 0
    if (usualOffered) await p.locator(sel('roster-usual-shift')).first().tap(); else { const box = p.locator(sel('roster-type-shift')).first(); await box.fill('6-12'); await box.press('Enter') }
    await chipsOf(zara, mon).first().waitFor({ timeout: 10000 }).catch(() => {}); took = Date.now() - at
  } else {
    // ── add: one drag on the person's day, timed from the press to the chip being there ──
    await openRoster(w, W, 'day')
    const b = await mid(await cell(zara, mon)), y = b.y + b.height / 2, at = Date.now()
    await p.mouse.move(b.x + b.width * .3, y); await p.mouse.down(); for (let i = 1; i <= 12; i++) await p.mouse.move(b.x + b.width * (.3 + .3 * i / 12), y); await p.mouse.up()
    await chipsOf(zara, mon).first().waitFor({ timeout: 10000 }).catch(() => {}); took = Date.now() - at
  }
  const added = await chipsOf(zara, mon).count()
  await saveDraft(p)
  const first = (await weekShifts(db, W)).filter(s => s.staff_member_id === zara.id && s.start_time.slice(0, 10) === mon)
  const chip0 = added ? { start: await chipsOf(zara, mon).first().getAttribute('data-start'), end: await chipsOf(zara, mon).first().getAttribute('data-end') } : null
  if (phone) t.stored('after "+" a usual shift is offered, so the second tap adds it', usualOffered, usualOffered ? 'offered' : 'none offered on a week with no shifts yet: it had to be typed', 'offered')
  t.stored(phone ? 'the shift is added, and it is stored for that person and day' : 'one drag adds a shift, and it is stored for that person and day with the times on the chip', added === 1 && first.length === 1 && (!chip0 || (first[0].start_time.slice(11, 16) === chip0.start && first[0].end_time.slice(11, 16) === chip0.end)), `${added} on screen, ${first.length} stored${first[0] ? ` (${first[0].start_time.slice(11, 16)} to ${first[0].end_time.slice(11, 16)})` : ''}`, '1 and 1, same times')
  t.stored(`the shift was there in under ${ADD_MS / 1000} seconds`, added === 1 && took < ADD_MS, added ? ms(took) : 'never appeared', 'under 3 s')

  if (!phone) {
    // ── move: one drag of the chip onto another person's Wednesday ──
    await setView(p, 'person'); await p.waitForTimeout(800)
    // The person to move it to: the nearest row to Zara's that is in sight with hers and free from Wednesday to Sunday. (It was always Ines, whose
    // row can be off the screen: scrolling to it moved the chip away from where the mouse went down. The check's own fault.)
    // The panel the new shift opened is closed, and the row is put clear of the pinned rows above: under them the mouse goes down on the heading,
    // not on the shift (the check's own fault). Neither is part of the one drag.
    await p.locator(sel('shift-panel-done')).first().click({ timeout: 3000 }).catch(() => {})
    await chipsOf(zara, mon).first().evaluate(e => { const g = e.closest('[data-testid="roster-grid"]'), b = e.getBoundingClientRect(), q = g.getBoundingClientRect(); g.scrollTop += b.top - q.top - 120 }); await p.waitForTimeout(400)
    const near = await p.locator(sel('roster-person-row')).evaluateAll((rows, [me, days]) => { const at = rows.findIndex(r => r.getAttribute('data-staff-id') === me), g = document.querySelector('[data-testid="roster-grid"]').getBoundingClientRect()
      return rows.map((r, i) => ({ id: r.getAttribute('data-staff-id'), far: Math.abs(i - at), q: r.getBoundingClientRect(), clear: days.every(d => { const c = r.querySelector(`[data-testid="roster-cell"][data-day="${d}"]`); return c && !['cannot', 'part'].includes(c.getAttribute('data-availability')) && !c.getAttribute('data-leave') }) })).filter(x => x.far && x.clear && x.q.top > g.top + 60 && x.q.bottom < g.bottom - 60).sort((a, b) => a.far - b.far)[0]?.id ?? null }, [zara.id, [2, 3, 4, 5, 6].map(n => addDays(W, n))])
    if (!near) throw new Error('nobody in sight is free from Wednesday to Sunday to move the shift to')
    other = t.staff.find(s => s.id === near)
    if (!(await chipsOf(zara, mon).first().evaluate(e => { const b = e.getBoundingClientRect(), hit = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2); return e.contains(hit) }))) throw new Error('the shift to move is covered by something, so a hand could not pick it up')
    const from = await chipsOf(zara, mon).first().boundingBox(), to = await (await cell(other, wed)).boundingBox()
    await p.mouse.move(from.x + from.width / 2, from.y + from.height / 2); await p.mouse.down(); for (let i = 1; i <= 14; i++) await p.mouse.move(from.x + from.width / 2 + (to.x + to.width / 2 - from.x - from.width / 2) * i / 14, from.y + from.height / 2 + (to.y + to.height / 2 - from.y - from.height / 2) * i / 14); await p.mouse.up(); await p.waitForTimeout(700)
    await saveDraft(p)
    const after = await weekShifts(db, W)
    moved = after.length === 1 && after[0].staff_member_id === other.id && after[0].start_time.slice(0, 10) === wed && after[0].start_time.slice(11, 16) === first[0]?.start_time.slice(11, 16)
    t.stored('one drag moves it to another person and day, same times, and that is what is stored', moved, after.length === 1 ? `stored for ${after[0].staff_name} on ${after[0].start_time.slice(0, 10)} at ${after[0].start_time.slice(11, 16)}` : `${after.length} shifts stored`, `${other.first_name} on ${wed}, same times`)
    // ── copy to 4 other days: right-click, Copy, one drag across four cells of the row ──
    await chipsOf(other, wed).first().click({ button: 'right' }); actions++; await openMenu(p);
    await (await must(p, 'roster-menu-item', { action: 'copy' })).first().click(); actions++
    const a = await mid(await cell(other, addDays(W, 3))), z = await mid(await cell(other, addDays(W, 6)))
    await p.mouse.move(a.x + a.width / 2, a.y + a.height / 2); await p.mouse.down(); for (let i = 1; i <= 16; i++) await p.mouse.move(a.x + a.width / 2 + (z.x + z.width / 2 - a.x - a.width / 2) * i / 16, a.y + a.height / 2); await p.mouse.up(); actions++
    await p.waitForTimeout(700); await saveDraft(p)
    const all = (await weekShifts(db, W)).filter(s => s.staff_member_id === other.id), want = [3, 4, 5, 6].map(n => addDays(W, n))
    copied = want.filter(d => all.some(s => s.start_time.slice(0, 10) === d && s.start_time.slice(11, 16) === first[0]?.start_time.slice(11, 16))).length
    t.stored('copied to 4 other days in 3 actions, and all 4 copies are stored with the same times', copied === 4 && all.length === 5 && actions <= 3, `${copied} of 4 copies stored, ${all.length} shifts for ${other.first_name} in all, ${actions} actions`, '4 of 4, 5 in all, 3 actions or fewer')
  }
  await t.sabotage('every shift stored for the week is taken away after it was saved', async () => { const r = (await db.rows('pos_rosters', `&week_start=eq.${W}`))[0]; if (r) await db.patch('pos_rosters', `id=eq.${r.id}`, { shifts: [] }) })
  const kept = await weekShifts(db, W)
  t.stored('what was added is still stored at the end', kept.length === (phone ? 1 : 5), `${kept.length} shifts stored`, phone ? '1' : '5')
  await t.reload(w, async () => { await must(p, 'roster-grid', {}, 240000); await p.waitForTimeout(2000) })
  if (!phone) await setView(p, 'person')
  await t.shot(w, 'after-reload')
  const who = phone ? zara : other, drawn = await chipsOf(who).count(), label = drawn ? (await chipsOf(who).first().innerText()).replace(/\s+/g, ' ') : ''
  t.shown('after a reload the shifts are on the right person\'s row, with the time in words', drawn === (phone ? 1 : 5) && /\d/.test(label), `${drawn} on ${who.first_name}'s row${label ? `, the first reads "${label.slice(0, 40)}"` : ''}`, phone ? '1' : '5')
  t.measured(phone ? `added in ${took === null ? 'never' : ms(took)} (needs under 3 s)` : `added in ${ms(took)} (needs under 3 s); moved in one drag: ${moved ? 'yes' : 'no'}; ${copied} of 4 copies in ${actions} actions (needs 3 or fewer)`)
}
