// Bar 13 — leave takes only the days I would have worked: shown before sending, and the same figure on the manager's side and the pay slip.
// The days wanted are worked out here from the stored rosters: the days this person is rostered in an ordinary week, less public holidays.
import { addDays, allShifts, go, has, must, near, NotBuilt, PAGES, phone, reload, sel, text, told } from '../lib.mjs'

const dow = d => new Date(d + 'T12:00:00Z').getUTCDay()
export default async function (t) {
  const { db, key, me, as, boss, asOwner, call } = t, bo = t.others.find(o => o.first_name === 'Bo'), mon = addDays(key.week_start, 42), w = await phone(t), p = w.p, wrong = [], done = []
  // A holiday this person would have worked, from the app's own table where it lists one ahead; otherwise Australia Day.
  const hol = (key.public_holidays_ahead ?? []).map(h => h.date).find(d => [1, 2, 3, 4, 5].includes(dow(d))) ?? [0, 1, 2].map(i => `${+key.today.slice(0, 4) + i}-01-26`).find(d => d > addDays(key.today, 14) && [1, 2, 3, 4, 5].includes(dow(d))), hm = addDays(hol, -((dow(hol) + 6) % 7))
  const usual = async who => { const s = (await allShifts(db)).filter(x => x.staff_member_id === who.id && x.week === key.last_week_start); return { days: new Set(s.map(x => dow(x.start_time.slice(0, 10)))), hours: +(s.reduce((n, x) => n + Number(x.hours), 0) / new Set(s.map(x => x.start_time.slice(0, 10))).size).toFixed(2) } }
  const U = await usual(me), V = await usual(bo), count = (u, from, to) => { let n = 0; for (let d = from; d <= to; d = addDays(d, 1)) if (u.days.has(dow(d)) && d !== hol) n++; return n }
  const bal = async () => (await call('GET', '/api/staff/portal/leave')).body.balances?.find(b => b.leave_type === 'annual')?.remaining_days
  const ask = async ({ from, to, part, u, name, send }) => {
    const days = part ? null : count(u, from, to), hours = part ? 4 : +(days * u.hours).toFixed(2), now = await bal()
    await go(w, PAGES.leave); await (await must(p, 'leave-ask')).first().click(); await (await must(p, 'leave-type')).first().selectOption('annual'); await (await must(p, 'leave-from')).first().fill(from); await (await must(p, 'leave-to')).first().fill(to)
    if (part) { await (await must(p, 'leave-part')).first().click(); await (await must(p, 'leave-part-from')).first().fill(part[0]); await (await must(p, 'leave-part-to')).first().fill(part[1]) }
    await p.waitForTimeout(2000); const v = (await must(p, 'leave-preview')).first(), d = await v.evaluate(e => ({ ...e.dataset })), say = await told(v), miss = []
    if (!near(d.hours, hours, .05)) miss.push(`${d.hours} hours, not ${hours}`); if (days !== null && !near(d.days, days)) miss.push(`${d.days} days, not ${days}`); if (!near(d.balanceNow, now)) miss.push(`balance ${d.balanceNow}, not ${now}`); if (!(Number(d.balanceThen) >= 0) || d.shifts === undefined) miss.push('no balance on the date, or no shifts affected')
    for (const x of [d.hours, d.balanceNow, d.balanceThen]) if (x && !say.includes(String(+(+x).toFixed(2)))) miss.push(`${x} is not in the words`)
    if (send) { await (await must(p, 'leave-send')).first().click(); await p.waitForTimeout(2000) }
    if (miss.length) wrong.push(`${name}: ${miss.join(', ')}`); else done.push(name); return { hours, days, d }
  }
  const waitBefore = await ask({ name: 'full time, Monday to Sunday', from: mon, to: addDays(mon, 6), u: U, send: true })
  const mine = async f => (await db.rows('staff_leave', `&staff_id=eq.${me.id}&start_date=eq.${f}`))[0], full = await mine(mon)
  await t.sabotage('the stored days of that request are changed to 7', () => db.patch('staff_leave', `id=eq.${full.id}`, { days_taken: 7 }))
  t.stored('the request is stored with the days I would have worked', near((await mine(mon))?.days_taken, waitBefore.days), `${(await mine(mon))?.days_taken ?? 'nothing'} days`, `${waitBefore.days} days`)
  await ask({ name: 'public holiday inside', from: hm, to: addDays(hm, 6), u: U }); await ask({ name: 'part of a day', from: addDays(mon, 14), to: addDays(mon, 14), part: ['09:00', '13:00'], u: U })
  const later = await ask({ name: 'a second one while the first waits', from: addDays(mon, 7), to: addDays(mon, 8), u: U })
  if (!near(Number(later.d.balanceNow) - Number(later.d.balanceThen), waitBefore.days, 1.6) || Number(later.d.balanceThen) > Number(later.d.balanceNow)) wrong.push(`the waiting ${waitBefore.days} days are not counted in the balance on the date (${later.d.balanceNow} now, ${later.d.balanceThen} then)`)
  // ── the same again, overlapping ──
  await go(w, PAGES.leave); await (await must(p, 'leave-ask')).first().click(); await p.locator(sel('leave-from')).first().fill(addDays(mon, 3)); await p.locator(sel('leave-to')).first().fill(addDays(mon, 9)); await p.waitForTimeout(1500); const b = p.locator(sel('leave-send')).first(); if (await b.isEnabled()) await b.click(); await p.waitForTimeout(1500)
  const no = (await has(p, 'leave-error')) ? await text(p.locator(sel('leave-error')).first()) : '', n = (await db.rows('staff_leave', `&staff_id=eq.${me.id}`)).filter(l => l.start_date === addDays(mon, 3)).length
  t.stored('an overlapping request is refused', n === 0, `${n} stored`, '0')
  await as(bo, () => ask({ name: 'part time, Monday to Sunday', from: mon, to: addDays(mon, 6), u: V }))
  // ── the manager's side ──
  const was = await bal(); await boss('PATCH', `/api/staff/leave/${full.id}`, { status: 'approved', approved_at: new Date().toISOString() }); const is = await bal()
  t.stored('the balance falls by the same days once the manager says yes', near(was - is, waitBefore.days, .02), `${was} to ${is}`, `${waitBefore.days} days`)
  // The pay slip: the same leave, moved back whole weeks into last fortnight, in a pay run.
  const back = Math.round((Date.parse(mon) - Date.parse(key.last_week_start)) / 604800000) * 7; await db.patch('staff_leave', `id=eq.${full.id}`, { start_date: addDays(mon, -back), end_date: addDays(mon, 6 - back) }); await db.patch('pos_timesheets', `staff_member_id=eq.${me.id}`, { approved: false, status: 'completed' })
  const run = await asOwner(() => call('POST', '/api/staff/payroll', { period_start: key.last_week_start, period_end: addDays(key.last_week_start, 6) })); if (run.body.run_id) await boss('POST', '/api/staff/payroll/approve', { run_id: run.body.run_id })
  const slip = (await call('GET', '/api/staff/payslips/me')).body.payslips?.[0], paid = slip?.leave?.reduce((x, l) => x + Number(l.hours), 0)
  t.stored('the pay slip pays the same hours of leave', near(paid, waitBefore.hours, .05), slip ? `${paid} hours` : `no slip: ${run.text.slice(0, 100)}`, `${waitBefore.hours} hours`)
  await go(w, PAGES.leave); await reload(t, w)
  t.shown('before sending: hours, balance today, balance on the date and shifts, right in every case', !wrong.length && done.length === 5, wrong.length ? wrong.join('; ') : done.join(', '), 'five cases')
  t.shown('an overlap is refused in words', /already|overlap/i.test(no) && no.length > 15, no.slice(0, 120) || 'nothing said', 'names the request already there'); void NotBuilt
  t.measured(`${done.length} of 5 cases right; stored ${full?.days_taken} days for ${waitBefore.days}; balance ${was} to ${is}; pay slip ${paid ?? 'none'} h; overlap ${n ? 'ACCEPTED' : 'refused'}`)
}
