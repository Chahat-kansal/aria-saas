// Bar 7 — every right-click item (empty time, a shift, a person) is reachable in at most 2 clicks.
// The right-click is click one; every item on the list must be in sight in the menu that opens, so that choosing it is click two.
// One item is then really used (Lock) and followed into the stored week and back onto the screen.
import { must, openMenu, sel, openRoster, saveDraft, seedDraft, weekShifts, addDays, person } from '../lib.mjs'

const ITEMS = {
  shift: ['edit', 'copy', 'cut', 'paste', 'give', 'find-cover', 'break', 'leave', 'unassign', 'lock', 'comment', 'take-off'],
  empty: ['add', 'paste', 'usual', 'leave', 'cant-work', 'restore'],
  person: ['repeating', 'availability', 'leave', 'leave-balance', 'week-outline', 'call'],
}
export default async function (t) {
  const { db, key } = t, W = addDays(key.week_start, 7), zara = person(t.staff, 'Zara'), tue = addDays(W, 1), thu = addDays(W, 3)
  const made = await seedDraft(db, key, W, [{ who: zara, day: tue, start: '06:00', end: '12:00', brk: 30 }])
  t.stored('a draft week with one unlocked shift is stored to work on', (await weekShifts(db, W)).length === 1 && !(await weekShifts(db, W))[0].locked, '1 shift, not locked', '1 shift, not locked')
  const w = await t.open(), p = w.p
  await openRoster(w, W, 'person')
  const chip = () => p.locator(sel('shift-chip', { 'shift-id': made[0].id })).first()
  await must(p, 'shift-chip', { 'shift-id': made[0].id })
  const menu = async (target, kind) => {
    await p.keyboard.press('Escape'); await p.waitForTimeout(200); await target.click({ button: 'right' })
    const m = (await must(p, 'roster-menu', { for: kind })).first(); await p.waitForTimeout(300)
    const seen = await m.locator(sel('roster-menu-item')).evaluateAll(i => i.filter(x => { const r = x.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.top >= 0 && r.bottom <= innerHeight }).map(x => x.getAttribute('data-action')))
    return ITEMS[kind].filter(a => !seen.includes(a))
  }
  const miss = { shift: await menu(chip(), 'shift'), empty: await menu((await must(p, 'roster-cell', { 'staff-id': zara.id, day: thu })).first(), 'empty'), person: await menu((await must(p.locator(sel('roster-person-row', { 'staff-id': zara.id })), 'roster-person-name')).first(), 'person') }
  // ── use one: Lock, right-click then the item ──
  await p.keyboard.press('Escape'); await chip().click({ button: 'right' }); await openMenu(p); await (await must(p, 'roster-menu-item', { action: 'lock' })).first().click(); await p.waitForTimeout(500)
  await saveDraft(p)
  await t.sabotage('the stored shift is unlocked again after it was saved', async () => { const r = (await db.rows('pos_rosters', `&week_start=eq.${W}`))[0]; await db.patch('pos_rosters', `id=eq.${r.id}`, { shifts: r.shifts.map(s => ({ ...s, locked: false })) }) })
  const s = (await weekShifts(db, W)).find(x => x.id === made[0].id)
  t.stored('Lock, two clicks from the shift, is stored on that shift', s?.locked === true, s ? `locked: ${s.locked === true}` : 'the shift is gone', 'locked')
  await t.reload(w, async () => { await must(p, 'roster-grid', {}, 240000); await p.waitForTimeout(2000) })
  const locked = (await chip().getAttribute('data-locked')) === 'true', words = (await chip().innerText()).replace(/\s+/g, ' ')
  t.shown('after a reload the shift says it is locked', locked && /locked/i.test(words), `marked ${locked ? 'locked' : 'not locked'}, reads "${words.slice(0, 50)}"`, 'marked and the word Locked')
  for (const k of ['shift', 'empty', 'person']) t.shown(`every item for ${k === 'empty' ? 'empty time' : 'a ' + k} is in the menu a right-click opens (${ITEMS[k].length} items)`, !miss[k].length, miss[k].length ? `${ITEMS[k].length - miss[k].length} of ${ITEMS[k].length}; missing: ${miss[k].join(', ')}` : `${ITEMS[k].length} of ${ITEMS[k].length}`, 'all of them')
  const total = Object.values(ITEMS).flat().length, gone = Object.values(miss).flat().length
  t.measured(`${total - gone} of ${total} menu items reachable in 2 clicks`)
}
