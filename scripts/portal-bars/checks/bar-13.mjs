// Bar 13 — leave takes only the days I would have worked: shown before sending, and the same figure on the manager's side and the pay slip.
// The days wanted are worked out here from the stored rosters: the days this person is rostered in an ordinary week, less public holidays.
import { addDays, allShifts, go, instantOf, must, near, NotBuilt, PAGES, phone, reload, sel, text, told } from '../lib.mjs'

const hoursIn = h => { const m = Math.round(h * 60); return `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ''}` } // how the app writes hours
const dow = d => new Date(d + 'T12:00:00Z').getUTCDay()
export default async function (t) {
  const { db, key, me, biz, as, boss, asOwner, call } = t, bo = t.others.find(o => o.first_name === 'Bo'), mon = addDays(key.week_start, 42), w = await phone(t), p = w.p, wrong = [], done = []
  // A holiday this person would have worked, from the app's own table where it lists one ahead; otherwise Australia Day.
  const ahead = (key.public_holidays_ahead ?? []).map(h => h.date), hol = ahead.find(d => [1, 2, 3, 4, 5].includes(dow(d))) ?? [0, 1, 2].map(i => `${+key.today.slice(0, 4) + i}-01-26`).find(d => d > addDays(key.today, 14) && [1, 2, 3, 4, 5].includes(dow(d))), hm = addDays(hol, -((dow(hol) + 6) % 7))
  // Leave is for ordinary hours. In a shop, a part-timer's hours past the agreed ones are overtime, so Bo, who agreed to 16.5 and works 22, uses 16.5. In a café they count up to 38.
  const usual = async who => { const s = (await allShifts(db)).filter(x => x.staff_member_id === who.id && x.week === key.last_week_start); return { week: who.employment_type === 'part_time' && !/caf|restaurant|hospitality/i.test(biz.industry ?? '') ? who.custom_fields?.hr?.week_hours ?? 38 : 38, days: new Set(s.map(x => dow(x.start_time.slice(0, 10)))), hours: +(s.reduce((n, x) => n + Number(x.hours), 0) / new Set(s.map(x => x.start_time.slice(0, 10))).size).toFixed(2) } }
  const U = await usual(me), V = await usual(bo), count = (u, from, to) => { let n = 0; for (let d = from; d <= to; d = addDays(d, 1)) if (u.days.has(dow(d)) && d !== hol && !ahead.includes(d)) n++; return n }
  const bal = async () => (await call('GET', '/api/staff/portal/leave')).body.balances?.find(b => b.leave_type === 'annual')?.remaining_days
  const ask = async ({ from, to, part, u, name, send }) => {
    const on = part ? 0 : count(u, from, to), hours = part ? 3 : +Math.min(on * u.hours, u.week).toFixed(2), days = part ? null : +(hours / u.hours).toFixed(2), now = await bal()
    await go(w, PAGES.leave); await (await must(p, 'leave-ask')).first().click(); await p.getByLabel('Kind of leave').selectOption('annual'); await (await must(p, 'leave-from')).first().fill(from); await (await must(p, 'leave-to')).first().fill(to)
    if (part) { const box = p.getByRole('dialog'); await box.getByRole('button', { name: 'Part of it' }).click(); await box.locator('input[type=time]').nth(0).fill(part[0]); await box.locator('input[type=time]').nth(1).fill(part[1]) }
    await p.waitForTimeout(2000); const v = (await must(p, 'leave-preview')).first(), d = await v.evaluate(e => ({ ...e.dataset })), say = await told(v), miss = []
    if (!near(d.hours, hours, .05)) miss.push(`${d.hours} hours, not ${hours}`); if (days !== null && !near(d.days, days)) miss.push(`${d.days} days, not ${days}`); if (!near(d.balanceToday, now)) miss.push(`balance ${d.balanceToday}, not ${now}`); if (!(Number(d.balanceThen) >= 0) || d.shifts === undefined) miss.push('no balance on the date, or no shifts affected')
    if (!say.includes(hoursIn(Number(d.hours))) && !say.includes(`${+Number(d.hours).toFixed(2)} h`)) miss.push('the hours are not in the words')
    for (const x of [d.balanceToday, d.balanceThen, ...(days === null ? [] : [d.days])]) if (!say.includes(String(+(+x).toFixed(2)))) miss.push(`${x} is not in the words`)
    if (send) { await (await must(p, 'leave-send')).first().click(); await p.waitForTimeout(2000) }
    if (miss.length) wrong.push(`${name}: ${miss.join(', ')}`); else done.push(name); return { hours, days, d }
  }
  const free = await ask({ name: 'later dates, with nothing waiting', from: addDays(mon, 7), to: addDays(mon, 8), u: U })
  const waitBefore = await ask({ name: 'full time, Monday to Sunday', from: mon, to: addDays(mon, 6), u: U, send: true })
  const mine = async f => (await db.rows('staff_leave', `&staff_id=eq.${me.id}&start_date=eq.${f}`))[0], full = await mine(mon)
  await t.sabotage('the stored days of that request are changed to 7', () => db.patch('staff_leave', `id=eq.${full.id}`, { days_taken: 7 }))
  t.stored('the request is stored with the days I would have worked', near((await mine(mon))?.days_taken, waitBefore.days), `${(await mine(mon))?.days_taken ?? 'nothing'} days`, `${waitBefore.days} days`)
  await ask({ name: 'public holiday inside', from: hm, to: addDays(hm, 6), u: U }); await ask({ name: 'part of a day', from: addDays(mon, 14), to: addDays(mon, 14), part: ['08:00', '11:00'], u: U })
  const later = await ask({ name: 'a second one while the first waits', from: addDays(mon, 7), to: addDays(mon, 8), u: U })
  // The same dates were looked at before anything was waiting, so the only difference between the two is the waiting request.
  if (!near(Number(free.d.balanceThen) - Number(later.d.balanceThen), waitBefore.days, .02)) wrong.push(`the waiting ${waitBefore.days} days are not counted in the balance on the date (${free.d.balanceThen} before, ${later.d.balanceThen} with them waiting)`)
  // ── the same again, overlapping ──
  await go(w, PAGES.leave); await (await must(p, 'leave-ask')).first().click(); await p.locator(sel('leave-from')).first().fill(addDays(mon, 3)); await p.locator(sel('leave-to')).first().fill(addDays(mon, 9)); await p.waitForTimeout(1500); const b = p.locator(sel('leave-send')).first(); if (await b.isEnabled()) await b.click(); await p.waitForTimeout(1500)
  const no = await text(p.getByRole('dialog').getByRole('alert').first()), n = (await db.rows('staff_leave', `&staff_id=eq.${me.id}`)).filter(l => l.start_date === addDays(mon, 3)).length
  t.stored('an overlapping request is refused', n === 0, `${n} stored`, '0')
  await as(bo, () => ask({ name: 'part time, Monday to Sunday', from: mon, to: addDays(mon, 6), u: V }))
  // ── the manager's side ──
  const was = await bal(); await boss('PATCH', `/api/staff/leave/${full.id}`, { status: 'approved', approved_at: new Date().toISOString() }); const is = await bal()
  t.stored('the balance falls by the same days once the manager says yes', near(was - is, waitBefore.days, .02), `${was} to ${is}`, `${waitBefore.days} days`)
  // The pay slip: the same leave, moved back whole weeks into last fortnight, in a pay run.
  const back = Math.round((Date.parse(mon) - Date.parse(key.last_week_start)) / 604800000) * 7; await db.patch('staff_leave', `id=eq.${full.id}`, { start_date: addDays(mon, -back), end_date: addDays(mon, 6 - back) }); // One short approved shift on the Saturday, and nothing else worked that week, so hours and leave cannot be mixed up.
  { const L = key.last_week_start, all = (await db.rows('pos_timesheets', `&staff_member_id=eq.${me.id}`)).filter(s => s.clock_in >= new Date(instantOf(`${L}T00:00:00`)).toISOString() && s.clock_in < new Date(instantOf(`${addDays(L, 7)}T00:00:00`)).toISOString()), sat = addDays(L, 5)
    for (const s of all.slice(1)) await db.del('pos_timesheets', `id=eq.${s.id}`); await db.patch('pos_timesheets', `id=eq.${all[0].id}`, { clock_in: new Date(instantOf(`${sat}T09:00:00`)).toISOString(), clock_out: new Date(instantOf(`${sat}T12:00:00`)).toISOString(), break_minutes: 0, hours_worked: 3, approved: true, status: 'approved', approved_at: new Date().toISOString() }) }
  const run = await asOwner(() => call('POST', '/api/staff/payroll', { period_start: key.last_week_start, period_end: addDays(key.last_week_start, 6) })); if (run.body.run_id) await boss('POST', '/api/staff/payroll/approve', { run_id: run.body.run_id })
  const slip = (await call('GET', '/api/staff/payslips/me')).body.payslips?.[0], paid = slip?.leave?.reduce((x, l) => x + Number(l.hours), 0)
  t.stored('the pay slip pays the same hours of leave', near(paid, waitBefore.hours, .05), slip ? `${paid} hours` : `no slip: ${run.text.slice(0, 100)}`, `${waitBefore.hours} hours`)
  await go(w, PAGES.leave); await reload(t, w)
  t.shown('before sending: hours, balance today, balance on the date and shifts, right in every case', !wrong.length && done.length === 6, wrong.length ? wrong.join('; ') : done.join(', '), 'six cases')
  t.shown('an overlap is refused in words', /already|overlap/i.test(no) && no.length > 15, no.slice(0, 120) || 'nothing said', 'names the request already there'); void NotBuilt
  t.measured(`${done.length} of 6 cases right; stored ${full?.days_taken} days for ${waitBefore.days}; balance ${was} to ${is}; pay slip ${paid ?? 'none'} h; overlap ${n ? 'ACCEPTED' : 'refused'}`)
}
