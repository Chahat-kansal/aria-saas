// Bar 5 — my roster by week and by month: four weeks ahead and four back, each day work, leave, can't work or off by shape and word.
import { addDays, allShifts, attrs, go, must, near, PAGES, phone, publishAhead, reload, sel, timeWords, told } from '../lib.mjs'

export default async function (t) {
  const { db, key, me } = t, W = key.week_start; await publishAhead(t, 4)
  // A day of approved leave and a one-off "can't work", both ahead and on days with no shift.
  const mine = (await allShifts(db)).filter(s => s.staff_member_id === me.id), busy = new Set(mine.map(s => s.start_time.slice(0, 10))), free = Array.from({ length: 28 }, (_, i) => addDays(W, 7 + i)).filter(d => !busy.has(d)), leaveDay = free[0], cantDay = free[2]
  await db.put('staff_leave', { business_id: me.business_id, staff_id: me.id, staff_name: me.first_name, leave_type: 'annual', start_date: leaveDay, end_date: leaveDay, days_taken: 1, status: 'approved', created_at: new Date().toISOString() })
  await db.put('staff_availability', { business_id: me.business_id, staff_member_id: me.id, day_of_week: null, specific_date: cantDay, unavailable_from: null, unavailable_until: null, is_recurring: false, reason: null, created_at: new Date().toISOString() })
  const kind = d => (busy.has(d) ? 'work' : d === leaveDay ? 'leave' : d === cantDay ? 'cant' : 'off'), hours = w => +mine.filter(s => s.week === w).reduce((n, s) => n + Number(s.hours), 0).toFixed(2), weeks = [-4, -3, -2, -1, 1, 2, 3, 4].map(k => addDays(W, k * 7))
  t.stored('before: eight published weeks around this one', weeks.every(w => hours(w) > 0), weeks.map(hours).join(', ') + ' hours', 'hours in each')
  await t.sabotage('one stored week loses a shift after the right hours were noted', async () => { const r = (await db.rows('pos_rosters', `&week_start=eq.${weeks[5]}`))[0]; await db.patch('pos_rosters', `id=eq.${r.id}`, { shifts: r.shifts.filter(s => s.id !== r.shifts.find(x => x.staff_member_id === me.id).id) }) })
  const w = await phone(t), p = w.p; await go(w, PAGES.schedule); await (await must(p, 'roster-view', { view: 'week' })).first().click(); await reload(t, w)
  const got = new Map(), cells = new Map(), read = async () => { for (const x of await attrs(p, 'roster-week')) got.set(x.week, x); for (const c of await attrs(p, 'day-cell')) cells.set(c.day, c) }
  for (const way of ['roster-earlier', 'roster-later']) for (let i = 0; i < (way === 'roster-later' ? 9 : 4); i++) { await read(); const b = (await must(p, way)).first(); if (!(await b.isEnabled())) break; await b.click(); await p.waitForTimeout(900) } await read()
  const h = weeks.filter(x => got.has(x) && near(got.get(x).hours, hours(x)) && new RegExp(`(^|[^\\d.])${String(+hours(x).toFixed(2)).replace('.', '\\.')}(?![\\d])|${Math.floor(hours(x))} ?h`).test(got.get(x).words)).length
  t.shown('weekly hours equal the stored roster, four weeks back and four ahead', h === 8, `${h} of 8 weeks${h < 8 ? ` (${weeks.filter(x => !got.has(x)).length} not reached)` : ''}`, '8 of 8')
  const WORD = { work: /\d/, leave: /leave/i, cant: /can.?t|unavailable/i, off: /off|free|no shift/i }, days = weeks.flatMap(x => Array.from({ length: 7 }, (_, i) => addDays(x, i)))
  const wrong = days.filter(d => cells.get(d)?.kind !== kind(d) || !WORD[kind(d)].test(cells.get(d).words))
  t.shown('each day says work, leave, can\'t work or off, in words', !wrong.length, wrong.length ? `${days.length - wrong.length} of ${days.length}; ${wrong[0]} should say ${kind(wrong[0])} and has "${cells.get(wrong[0])?.words?.slice(0, 40) ?? 'no cell'}"` : `${days.length} days`, 'all')

  // ── the month, and one tap to a day ──
  await go(w, PAGES.schedule); await (await must(p, 'roster-view', { view: 'month' })).first().click(); await p.waitForTimeout(900); await t.shot(w, 'month')
  const month = await attrs(p, 'day-cell'), off = month.filter(c => c.day >= weeks[0] && c.day <= addDays(weeks[7], 6) && c.kind !== (kind(c.day)))
  t.shown('the month shows a whole month of days with the right kind', month.length >= 28 && !off.length, `${month.length} days, ${off.length} wrong`, '28 or more, 0 wrong')
  // By shape: with every colour taken away, the four kinds must still look different.
  const looks = await p.evaluate(s => { const o = {}; for (const c of document.querySelectorAll(s)) { const st = getComputedStyle(c), kids = [...c.querySelectorAll('*')].map(k => { const q = getComputedStyle(k); return [k.tagName, q.borderStyle, q.backgroundImage !== 'none', k.children.length ? '' : (k.textContent ?? '').replace(/\d/g, '')].join() }).join('|'); o[c.dataset.kind] ??= [st.borderStyle, st.borderWidth, st.backgroundImage !== 'none', (c.textContent ?? '').replace(/\d/g, '').trim(), kids].join('/') } return o }, sel('day-cell'))
  t.shown('the kinds differ by shape or mark, not only by colour', Object.keys(looks).length >= 3 && new Set(Object.values(looks)).size === Object.keys(looks).length, Object.keys(looks).join(', '), 'each its own')
  const s = mine.find(x => month.some(c => c.day === x.start_time.slice(0, 10)) && x.week >= W), day = s.start_time.slice(0, 10); await p.locator(sel('day-cell', { day })).first().click(); const d = await told((await must(p, 'day-details', { day })).first())
  t.shown('one tap on a day gives its details', timeWords(s.start_time.slice(11, 16)).test(d) && timeWords(s.end_time.slice(11, 16)).test(d) && d.includes(s.area_name), d.slice(0, 120), 'times and area')
  t.measured(`${h} of 8 weeks' hours right; ${days.length - wrong.length} of ${days.length} days right; month of ${month.length} days`)
}
