// Bar 15 — publishing tells each person their shifts. Changing a published shift inside the notice period warns the manager and records
// that the person was told.
// Next week's draft holds three people's shifts, one of them the person with a staff login, so what they are told can be read on their phone.
import { must, sel, openRoster, saveDraft, seedDraft, weekShifts, addDays, person, menuPick, maybe, bodyText, timeWords, appFetch } from '../lib.mjs'

// What a person was told is kept as "start|end", to the minute or to the second: both say the same thing. (Only seconds were taken: the check's own fault.)
const toldOf = s => { const [a, b] = String(s?.told ?? '').split('|'); return !!b && a.slice(0, 16) === s.start_time.slice(0, 16) && b.slice(0, 16) === s.end_time.slice(0, 16) }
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
  t.stored('published: the week says so, and each shift records what its person was told', r.published === true && r.status === 'published' && shifts.length === 3 && shifts.every(s => toldOf(s)), `published: ${r.published}; ${shifts.filter(s => toldOf(s)).length} of ${shifts.length} shifts record what was told`, 'published, 3 of 3')
  // ── nobody's shift is called changed when nobody changed it: this week (published, untouched) and the week just published ──
  // (42 false warnings were found on 26 Dec with this bar green, because it only looked at the warning it asked for.)
  const notices = async (week, list) => { const a = await appFetch(p, 'POST', '/api/staff/roster/check', { week_start: week, shifts: list }); return a.status === 200 && Array.isArray(a.body.breaches) ? a.body.breaches.filter(b => b.kind === 'short_notice') : null }
  const now = (await weekShifts(db, key.week_start)), quiet = [await notices(key.week_start, now), await notices(W, shifts)], moved = await notices(W, shifts.map(s => (s.id === made[0].id ? { ...s, start_time: `${tue}T10:00:00` } : s)))
  t.stored('no warning on a shift nobody changed', quiet.every(q => q?.length === 0), `${now.length} untouched shifts this week: ${quiet[0]?.length ?? 'no answer'} warnings; the ${shifts.length} just published: ${quiet[1]?.length ?? 'no answer'}${quiet.flat().find(Boolean)?.text ? ` ("${quiet.flat().find(Boolean).text.slice(0, 80)}")` : ''}`, '0 and 0')
  t.stored('and with one of the three moved, only that one is warned about', moved?.length === 1 && moved[0].shift_id === made[0].id, moved ? `${moved.length} warned${moved[0] ? `, ${moved[0].shift_id === made[0].id ? 'the moved one' : 'another shift'}` : ''}` : 'no answer', '1, the moved one')
  // ── change it inside the notice period: the start moves from 8:00 to 10:00 ──
  const chip = () => p.locator(sel('shift-chip', { 'shift-id': made[0].id })).first()
  await menuPick(p, chip(), 'edit')
  await (await must(p, 'shift-start')).first().fill('10:00'); await (await must(p, 'shift-panel-done')).first().click(); await p.waitForTimeout(800)
  const warn = (await must(p, 'notice-warning', {}, 8000)).first(), words = (await warn.innerText()).replace(/\s+/g, ' '), days = await warn.getAttribute('data-days')
  await publish()
  await t.sabotage('the stored week is marked not published and the record of what was told is wiped', async () => { const x = await row(); await db.patch('pos_rosters', `id=eq.${x.id}`, { published: false, status: 'draft', shifts: x.shifts.map(({ told: _t, moved_from: _m, ...s }) => s) }) })
  r = await row(); const mine = (r.shifts ?? []).find(s => s.id === made[0].id)
  t.stored('the manager was warned about the notice period, by name and in days', /\d/.test(words) && words.includes(me.first_name) && Number(days) >= 1, `"${words.slice(0, 100)}" (${days} days)`, 'a warning naming the person and the days')
  t.stored('the changed shift records the old times and that the person was told the new ones', !!mine && mine.start_time === `${tue}T10:00:00` && toldOf(mine) && mine.moved_from?.start?.slice(11, 16) === '08:00', mine ? `now ${mine.start_time.slice(11, 16)}, told ${mine.told ? 'the new times' : 'nothing'}, moved from ${mine.moved_from?.start?.slice(11, 16) ?? 'not recorded'}` : 'the shift is gone', 'now 10:00, told, moved from 08:00')
  // ── the same on the screen: this week's list of problems has no notice warning in it ──
  await openRoster(w, key.week_start, 'person'); await t.reload(w, async () => { await must(p, 'roster-grid', {}, 240000); await p.waitForTimeout(2500) }); await (await must(p, 'roster-drawer-tab', { tab: 'problems' })).first().click(); await p.waitForTimeout(4000)
  const list = (await p.locator(sel('roster-drawer')).first().innerText()).replace(/\s+/g, ' '), calls = list.match(/shift is (changed|new) with/g) ?? []
  t.shown("this week's list of problems, with nothing changed, has no notice warning", /Problems \d+/.test(list) && calls.length === 0, `${/Problems \d+/.exec(list)?.[0] ?? 'the list did not open'}, ${calls.length} of them about notice`, '0 about notice')
  // ── what the person is told, on their phone, after a fresh load ──
  await w.go('/staff/portal/schedule'); await p.waitForTimeout(3000)
  await t.reload(w, async () => { await p.waitForTimeout(5000) }); await t.shot(w, 'their-phone')
  const text = await bodyText(p), dayName = new Date(tue + 'T12:00:00Z').toLocaleDateString('en-AU', { weekday: 'short', timeZone: 'UTC' })
  t.shown('the person sees the shift on their phone with its new time, in words', text.includes(dayName) && timeWords('10:00').test(text) && r.published === true, `${dayName}: ${timeWords('10:00').test(text) ? '10 am found' : '10 am not found'}`, `${dayName}, 10 am`)
  t.shown('and is told it was moved', /moved|changed|was 8/i.test(text) && !!mine?.moved_from, /moved|changed|was 8/i.test(text) ? 'says it moved' : 'nothing says it moved', 'words saying it moved')
  t.measured(`published ${shifts.length} shifts; warning: ${words ? 'yes' : 'no'} (${days} days); person told the new time: ${toldOf(mine) ? 'yes' : 'no'}`)
}
