// Bar 15 — publishing tells each person their shifts. Changing a published shift inside the notice period warns the manager and records
// that the person was told.
// Next week's draft holds three people's shifts, one of them the person with a staff login, so what they are told can be read on their phone.
import { must, sel, openRoster, saveDraft, seedDraft, weekShifts, addDays, person, menuPick, maybe, bodyText, timeWords } from '../lib.mjs'

export default async function (t) {
  const { db, key } = t, W = addDays(key.week_start, 7), me = (await db.rows('staff_members', '&portal_enabled=eq.true'))[0], tue = addDays(W, 1)
  const made = await seedDraft(db, key, W, [{ who: me, day: tue, start: '08:00', end: '16:00', brk: 30 }, { who: person(t.staff, 'Zara'), day: tue, start: '06:00', end: '12:00', brk: 30 }, { who: person(t.staff, 'Ravi'), day: addDays(W, 2), start: '06:00', end: '12:00', brk: 30, area: 1 }])
  const row = async () => (await db.rows('pos_rosters', `&week_start=eq.${W}`))[0]
  t.stored('before: a draft of 3 shifts that staff cannot see', (await row()).published !== true && made.length === 3, `published: ${(await row()).published}`, 'not published')
  const w = await t.open(), p = w.p
  await openRoster(w, W, 'person')
  // A change is saved first (one press) and published with the next, as the contract's status button does.
  const publish = async () => { await saveDraft(p); const b = (await must(p, 'roster-status-button', { state: 'publish' })).first(); await b.click(); await maybe(p, 'publish-confirm'); await p.locator(sel('roster-status-button', { state: 'published' })).first().waitFor({ timeout: 30000 }).catch(() => {}); await p.waitForTimeout(800) }
  await publish()
  let r = await row(), shifts = (r.shifts ?? []).filter(s => s.start_time)
  // The app keeps "published" on the week, not on each shift, so that is where it is read; what the bar asks is that each person is told, and that is on each shift.
  t.stored('published: the week says so, and each shift records what its person was told', r.published === true && r.status === 'published' && shifts.length === 3 && shifts.every(s => s.told === `${s.start_time}|${s.end_time}`), `published: ${r.published}; ${shifts.filter(s => s.told === `${s.start_time}|${s.end_time}`).length} of ${shifts.length} shifts record what was told`, 'published, 3 of 3')
  // ── change it inside the notice period: the start moves from 8:00 to 10:00 ──
  const chip = () => p.locator(sel('shift-chip', { 'shift-id': made[0].id })).first()
  await menuPick(p, chip(), 'edit')
  await (await must(p, 'shift-start')).first().fill('10:00'); await (await must(p, 'shift-panel-done')).first().click(); await p.waitForTimeout(800)
  const warn = (await must(p, 'notice-warning', {}, 8000)).first(), words = (await warn.innerText()).replace(/\s+/g, ' '), days = await warn.getAttribute('data-days')
  await publish()
  await t.sabotage('the stored week is marked not published and the record of what was told is wiped', async () => { const x = await row(); await db.patch('pos_rosters', `id=eq.${x.id}`, { published: false, status: 'draft', shifts: x.shifts.map(({ told: _t, moved_from: _m, ...s }) => s) }) })
  r = await row(); const mine = (r.shifts ?? []).find(s => s.id === made[0].id)
  t.stored('the manager was warned about the notice period, by name and in days', /\d/.test(words) && words.includes(me.first_name) && Number(days) >= 1, `"${words.slice(0, 100)}" (${days} days)`, 'a warning naming the person and the days')
  t.stored('the changed shift records the old times and that the person was told the new ones', !!mine && mine.start_time === `${tue}T10:00:00` && mine.told === `${mine.start_time}|${mine.end_time}` && mine.moved_from?.start?.slice(11, 16) === '08:00', mine ? `now ${mine.start_time.slice(11, 16)}, told ${mine.told ? 'the new times' : 'nothing'}, moved from ${mine.moved_from?.start?.slice(11, 16) ?? 'not recorded'}` : 'the shift is gone', 'now 10:00, told, moved from 08:00')
  // ── what the person is told, on their phone, after a fresh load ──
  await w.go('/staff/portal/schedule'); await p.waitForTimeout(3000)
  await t.reload(w, async () => { await p.waitForTimeout(5000) }); await t.shot(w, 'their-phone')
  const text = await bodyText(p), dayName = new Date(tue + 'T12:00:00Z').toLocaleDateString('en-AU', { weekday: 'short', timeZone: 'UTC' })
  t.shown('the person sees the shift on their phone with its new time, in words', text.includes(dayName) && timeWords('10:00').test(text) && r.published === true, `${dayName}: ${timeWords('10:00').test(text) ? '10 am found' : '10 am not found'}`, `${dayName}, 10 am`)
  t.shown('and is told it was moved', /moved|changed|was 8/i.test(text) && !!mine?.moved_from, /moved|changed|was 8/i.test(text) ? 'says it moved' : 'nothing says it moved', 'words saying it moved')
  t.measured(`published ${shifts.length} shifts; warning: ${words ? 'yes' : 'no'} (${days} days); person told the new time: ${mine?.told === `${mine?.start_time}|${mine?.end_time}` ? 'yes' : 'no'}`)
}
