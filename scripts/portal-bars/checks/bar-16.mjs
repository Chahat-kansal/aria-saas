// Bar 16 — right or wrong: "These hours are right" or "Something is wrong", which reaches the manager's exceptions; a manager's change shows old, new, who and why.
import { addDays, attrs, go, has, must, PAGES, phone, reload, sel, text, timeWords, venueHm, venueYmd } from '../lib.mjs'

export default async function (t) {
  const { db, key, me, boss, asOwner, call } = t, L = key.last_week_start, w = await phone(t), p = w.p, sheets = async () => (await db.rows('pos_timesheets', `&staff_member_id=eq.${me.id}&order=clock_in`)).filter(s => { const d = venueYmd(s.clock_in, key.timezone); return d >= L && d <= addDays(L, 6) }), hm = v => venueHm(v, key.timezone)
  await go(w, PAGES.hours); await (await must(p, 'timecard-confirm', { week: L })).first().click(); await p.waitForTimeout(2000)
  t.stored('"These hours are right" is stored for the week', (await sheets()).every(s => s.staff_confirmed_at), `${(await sheets()).filter(s => s.staff_confirmed_at).length} of ${(await sheets()).length}`, 'all')
  if (key.today <= addDays(key.week_start, 6)) { const early = await has(p, 'timecard-confirm', { week: key.week_start, state: 'waiting' }); await reload(t, w); t.shown('it is not offered before the week has ended', early === 0, early ? 'offered for this week' : 'not offered', 'not offered') }
  // ── the manager changes a time ──
  const s = (await sheets())[4], out = new Date(Date.parse(s.clock_out) - 45 * 60000).toISOString(); await boss('PATCH', `/api/staff/timesheets/${s.id}`, { clock_out: out, reason: 'Left early, seen on the door' })
  await t.sabotage('the stored finish is quietly put back, with no record of a change', () => db.patch('pos_timesheets', `id=eq.${s.id}`, { clock_out: s.clock_out, allowances: s.allowances, staff_confirmed_at: s.staff_confirmed_at ?? new Date().toISOString() }))
  t.stored('the manager\'s change takes my confirmation off', !(await sheets())[4].staff_confirmed_at, (await sheets())[4].staff_confirmed_at ? 'still confirmed' : 'taken off', 'taken off')
  await go(w, PAGES.hours); await reload(t, w); const c = (await must(p, 'hours-change')).first(), words = await text(c)
  t.shown('the change shows old, new, who and why', timeWords(hm(s.clock_out)).test(words) && timeWords(hm(out)).test(words) && /seen on the door/.test(words) && /sam|manager|owner/i.test(words), words.slice(0, 150), `${hm(s.clock_out)}, ${hm(out)}, who, why`)
  // ── something is wrong ──
  const x = (await sheets())[1], day = venueYmd(x.clock_in, key.timezone); await (await must(p, 'hours-wrong', { week: L })).first().click(); await (await must(p, 'wrong-day', { day })).first().click(); await (await must(p, 'wrong-in')).first().fill('07:30'); await (await must(p, 'wrong-out')).first().fill('16:45'); await (await must(p, 'wrong-why')).first().fill('I opened up that day'); await (await must(p, 'wrong-send')).first().click(); const at = Date.now(); await p.waitForTimeout(1500)
  let flag = ''; await asOwner(async () => { const m = await phone(t, { session: t.bossSession }); while (Date.now() - at < 60000) { await go(m, `/dashboard/staff/timesheets?week=${L}`, 2500); const f = m.p.locator(sel('exceptions-row', { 'staff-id': me.id })).locator(sel('exception-flag', { kind: 'staff_says_wrong' })).first(); if (await f.count()) { flag = await text(f); break } await m.p.waitForTimeout(4000) } })
  t.shown('it reaches the manager\'s exceptions within a minute, with the times asked for', timeWords('07:30').test(flag) && timeWords('16:45').test(flag), flag.slice(0, 140) || 'not there after a minute', '7:30 to 16:45')
  t.stored('the stored times are still the manager\'s to change', (await sheets())[1].clock_in === x.clock_in, 'unchanged', 'unchanged')
  await reload(t, w); const mine = (await attrs(p, 'hours-claim'))[0]; t.shown('my page says it is waiting', mine?.state === 'waiting' && /wait|sent|manager/i.test(mine.words), mine?.words.slice(0, 100) ?? 'nothing', 'waiting'); void call
  t.measured(`change shown: ${/seen on the door/.test(words) ? 'yes' : 'no'}; claim reached the manager: ${flag ? 'yes' : 'no'}`)
}
