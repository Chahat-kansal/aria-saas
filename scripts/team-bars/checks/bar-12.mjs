// Bar 12 — breaking a rule shows a named alert on that shift within a second, in words.
// Two rules are broken on purpose in a draft week: too little rest between two shifts, and a shift on a day of approved leave.
// The words on the shift must be the roster check's own words (the check that publishing uses), asked for the same shifts.
import { must, sel, openRoster, saveDraft, seedDraft, weekShifts, addDays, person, ms } from '../lib.mjs'

const LIMIT = 1000
export default async function (t) {
  const { db, key } = t, W = addDays(key.week_start, 7), al = person(t.staff, 'Al'), nadia = person(t.staff, 'Nadia'), mon = W, tue = addDays(W, 1)
  await seedDraft(db, key, W, [{ who: al, day: mon, start: '13:54', end: '22:00', brk: 30 }])
  const leave = (await db.rows('staff_leave', `&staff_id=eq.${nadia.id}&status=eq.approved`)).filter(l => l.start_date <= tue && l.end_date >= tue)
  t.stored('set up: Al finishes at 10 pm on Monday, and Nadia has approved leave on Tuesday', (await weekShifts(db, W)).length === 1 && leave.length === 1, `${(await weekShifts(db, W)).length} shift, ${leave.length} leave row`, '1 and 1')
  await t.sabotage("Al's Monday late shift is taken out of the stored week, so nothing is broken by a 6 am start", async () => { const r = (await db.rows('pos_rosters', `&week_start=eq.${W}`))[0]; await db.patch('pos_rosters', `id=eq.${r.id}`, { shifts: [] }) })
  const w = await t.open(), p = w.p
  await openRoster(w, W, 'person')
  /** Type a shift into a cell; the time from Enter to the alert being on that person's chip for that day. */
  const breakRule = async (who, day, typed, rule) => {
    await (await must((await must(p, 'roster-cell', { 'staff-id': who.id, day })).first(), 'roster-add')).first().click()
    const box = (await must(p, 'roster-type-shift')).first(); await box.fill(typed); const at = Date.now(); await box.press('Enter')
    const chip = p.locator(sel('shift-chip', { 'staff-id': who.id, day })).first()
    const seen = await p.waitForFunction(([s, r]) => { const c = document.querySelector(s); if (!c) return false; const id = c.getAttribute('data-shift-id'); return Number(c.getAttribute('data-alerts')) > 0 && !!document.querySelector(`[data-testid="shift-alert"][data-shift-id="${id}"][data-rule="${r}"]`) }, [sel('shift-chip', { 'staff-id': who.id, day }), rule], { timeout: 6000, polling: 50 }).then(() => Date.now() - at, () => null)
    if (!(await chip.count())) await must(p, 'shift-chip', { 'staff-id': who.id, day })
    const id = await chip.getAttribute('data-shift-id'), words = seen === null ? '' : (await p.locator(sel('shift-alert', { 'shift-id': id, rule })).first().innerText()).replace(/\s+/g, ' ')
    return { took: seen, id, words }
  }
  const rest = await breakRule(al, tue, '6-2', 'rest'), away = await breakRule(nadia, tue, '4p-10p', 'on_leave')
  await saveDraft(p)
  const stored = await weekShifts(db, W)
  t.stored('both shifts are stored in the draft week', [rest.id, away.id].every(id => stored.some(s => s.id === id)), `${stored.length} shifts stored`, '3, with both new ones')
  // The check publishing uses, asked about the stored week.
  const said = await p.evaluate(async ([week, shifts]) => { const r = await fetch('/api/staff/roster/check', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ week_start: week, shifts }) }); return (await r.json().catch(() => ({}))).breaches ?? [] }, [W, stored])
  const theirs = (id, kind) => said.find(b => b.shift_id === id && b.kind === kind)?.text ?? null
  t.stored("the roster check itself names a rest break on Al's shift and leave on Nadia's", !!theirs(rest.id, 'rest') && !!theirs(away.id, 'on_leave'), `rest: ${theirs(rest.id, 'rest') ? 'yes' : 'no'}; on leave: ${theirs(away.id, 'on_leave') ? 'yes' : 'no'}`, 'both')
  t.stored(`the rest alert was on Al's shift within 1 second`, rest.took !== null && rest.took <= LIMIT, rest.took === null ? 'never appeared' : ms(rest.took), 'within 1 s')
  t.stored(`the leave alert was on Nadia's shift within 1 second`, away.took !== null && away.took <= LIMIT, away.took === null ? 'never appeared' : ms(away.took), 'within 1 s')
  await t.reload(w, async () => { await must(p, 'roster-grid', {}, 240000); await p.waitForTimeout(2500) })
  await t.shot(w, 'alerts')
  const after = async (id, rule) => (await p.locator(sel('shift-alert', { 'shift-id': id, rule })).first().innerText().catch(() => '')).replace(/\s+/g, ' ')
  const same = (mine, check) => !!mine && !!check && mine.includes(check.replace(/\s+/g, ' ').trim())
  t.shown("after a reload Al's shift still carries the alert, in the roster check's own words", same(await after(rest.id, 'rest'), theirs(rest.id, 'rest')), (await after(rest.id, 'rest')).slice(0, 90) || 'no alert', (theirs(rest.id, 'rest') ?? 'the check gave none').slice(0, 90))
  t.shown("after a reload Nadia's shift still carries the alert, in the roster check's own words", same(await after(away.id, 'on_leave'), theirs(away.id, 'on_leave')), (await after(away.id, 'on_leave')).slice(0, 90) || 'no alert', (theirs(away.id, 'on_leave') ?? 'the check gave none').slice(0, 90))
  t.measured(`rest alert in ${rest.took === null ? 'never' : ms(rest.took)}, leave alert in ${away.took === null ? 'never' : ms(away.took)} (each needs 1 s or less)`)
}
