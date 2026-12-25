// Bar 8 — from the roster, give someone leave on a day (whole day or hours, repeat for N days). Their shift becomes an open shift.
// The leave shows on their row, then on the timecard, then in pay.
import { must, openMenu, sel, openRoster, saveDraft, seedDraft, weekShifts, openShifts, addDays, person, venueYmd, venueHm } from '../lib.mjs'

export default async function (t) {
  const { db, key } = t, W = addDays(key.week_start, 7), zara = person(t.staff, 'Zara'), ravi = person(t.staff, 'Ravi'), wed = addDays(W, 2), thu = addDays(W, 3), fri = addDays(W, 4)
  const made = await seedDraft(db, key, W, [{ who: zara, day: wed, start: '06:00', end: '12:00', brk: 30 }, { who: zara, day: thu, start: '06:00', end: '12:00', brk: 30 }, { who: ravi, day: fri, start: '06:00', end: '12:00', brk: 30, area: 1 }])
  const leaveOf = async who => (await db.rows('staff_leave', `&staff_id=eq.${who.id}`)).filter(l => l.start_date <= addDays(W, 6) && l.end_date >= W), open0 = (await openShifts(db)).length
  t.stored('before: three shifts stored, and neither person has leave that week', (await weekShifts(db, W)).length === 3 && !(await leaveOf(zara)).length && !(await leaveOf(ravi)).length, '3 shifts, no leave', '3 shifts, no leave')
  const w = await t.open(), p = w.p
  await openRoster(w, W, 'person')
  const give = async (shiftId, fill) => {
    await (await must(p, 'shift-chip', { 'shift-id': shiftId })).first().click({ button: 'right' }); await openMenu(p)
    await (await must(p, 'roster-menu-item', { action: 'leave' })).first().click()
    const f = (await must(p, 'roster-leave-form')).first(); await (await must(f, 'roster-leave-type')).first().selectOption('annual'); await fill(f)
    await (await must(f, 'roster-leave-save')).first().click(); await p.waitForTimeout(800); await saveDraft(p)
  }
  // Zara: the whole day, repeated for 2 days.
  await give(made[0].id, async f => { await (await must(f, 'roster-leave-whole-day')).first().check(); await (await must(f, 'roster-leave-days')).first().fill('2') })
  // Ravi: hours only, 9 am to 12 noon, one day.
  await give(made[2].id, async f => { await (await must(f, 'roster-leave-whole-day')).first().uncheck(); await (await must(f, 'roster-leave-from')).first().fill('09:00'); await (await must(f, 'roster-leave-to')).first().fill('12:00'); await (await must(f, 'roster-leave-days')).first().fill('1') })
  await t.sabotage('the stored leave rows are deleted after they were saved', async () => { for (const who of [zara, ravi]) for (const l of await leaveOf(who)) await db.del('staff_leave', `id=eq.${l.id}`) })

  // ── stored ──
  const zl = await leaveOf(zara), rl = await leaveOf(ravi), week = await weekShifts(db, W), open = (await openShifts(db)).filter(o => [wed, thu].includes(venueYmd(o.start_time, key.timezone)))
  t.stored('Zara: ONE approved annual leave row covering both days', zl.length === 1 && zl[0].start_date === wed && zl[0].end_date === thu && zl[0].leave_type === 'annual' && zl[0].status === 'approved', zl.length ? zl.map(l => `${l.leave_type} ${l.start_date} to ${l.end_date}, ${l.status}`).join('; ') : 'no leave row', `1 row, annual, ${wed} to ${thu}, approved`)
  t.stored('Zara no longer has those two shifts', !week.some(s => s.staff_member_id === zara.id && !s.absent), `${week.filter(s => s.staff_member_id === zara.id && !s.absent).length} still hers`, '0')
  t.stored('each became an open shift with the same times', open.length === 2 && open.every(o => venueHm(o.start_time, key.timezone) === '06:00' && venueHm(o.end_time, key.timezone) === '12:00'), `${open.length} open shifts on those days (there were ${open0} open before)`, '2, 6:00 to 12:00')
  t.stored('Ravi: one leave row for Friday that holds the hours 9:00 to 12:00', rl.length === 1 && rl[0].start_date === fri && rl[0].end_date === fri && /09:00/.test(JSON.stringify(rl[0])) && /12:00/.test(JSON.stringify(rl[0])), rl.length ? JSON.stringify({ from: rl[0].start_date, to: rl[0].end_date, days: rl[0].days_taken, notes: rl[0].notes }).slice(0, 140) : 'no leave row', `1 row on ${fri} with 09:00 and 12:00 in it`)

  // ── on the roster after a reload ──
  await t.reload(w, async () => { await must(p, 'roster-grid', {}, 240000); await p.waitForTimeout(2000) })
  await t.shot(w, 'roster-after-leave')
  const bars = async (who, day) => p.locator(sel('roster-leave-bar', { 'staff-id': who.id, day, status: 'approved' })).count()
  const zRow = (await p.locator(sel('roster-person-row', { 'staff-id': zara.id })).first().innerText().catch(() => '')).replace(/\s+/g, ' ')
  // The shift that became open stays on her row as a struck mark reading "Absent". It is not a shift she has, so it is not counted as one, but it must say so.
  const still = await p.locator(sel('shift-chip', { 'staff-id': zara.id })).evaluateAll(c => c.filter(x => !/absent/i.test(x.innerText + ' ' + (x.getAttribute('aria-label') ?? '') + ' ' + [...x.querySelectorAll('[aria-label]')].map(y => y.getAttribute('aria-label')).join(' '))).length)
  t.shown('the leave shows on Zara\'s row on both days, in words, and her shifts are gone from it', (await bars(zara, wed)) === 1 && (await bars(zara, thu)) === 1 && /leave/i.test(zRow) && still === 0, `Wed ${await bars(zara, wed)}, Thu ${await bars(zara, thu)} leave bars; ${still} working shifts on her row`, '1 and 1, 0 shifts')
  const openChips = await p.locator(sel('roster-open-row')).first().locator(`${sel('shift-chip', { 'staff-id': 'open' })}, ${sel('roster-open-more')}`).evaluateAll(c => c.map(x => x.getAttribute('data-day')))
  t.shown('the two open shifts are in the open row on those days', openChips.includes(wed) && openChips.includes(thu), `open row has chips on ${openChips.join(', ') || 'no day'}`, `${wed} and ${thu}`)
  const rBar = (await p.locator(sel('roster-leave-bar', { 'staff-id': ravi.id, day: fri })).first().innerText().catch(() => '')).replace(/\s+/g, ' ')
  t.shown('Ravi\'s part-day leave shows its hours on his row', /9/.test(rBar) && /12/.test(rBar), rBar ? `reads "${rBar.slice(0, 50)}"` : 'no leave bar on Friday', '9 to 12 in words')

  // ── then the timecard ──
  await w.go(`/dashboard/staff/timecard?staff=${zara.id}&week=${W}`)
  const card = (await must(p, 'timecard', { 'staff-id': zara.id }, 30000)).first(), day = (await must(card, 'timecard-day', { day: wed })).first()
  const line = day.locator(sel('pay-line', { type: 'leave' })), hours = await line.first().getAttribute('data-hours').catch(() => null)
  t.shown('the leave shows on Zara\'s timecard for Wednesday, as leave hours', (await line.count()) >= 1 && Number(hours) > 0, (await line.count()) ? `${hours} leave hours` : 'no leave line on that day', 'a leave line with hours')
  // ── then pay: a pay run over that week has the leave in Zara's row ──
  const run = await p.evaluate(async ([a, b]) => { const r = await fetch('/api/staff/payroll', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ period_start: a, period_end: b }) }); return { status: r.status, body: await r.json().catch(() => ({})) } }, [W, addDays(W, 6)])
  // Leave is kept on the run itself, on that person's line (hours and dollars), and it has to be the same hours the timecard showed.
  const stored = run.body.run_id ? (await db.rows('payroll_runs', `&id=eq.${run.body.run_id}`))[0] : null, items = (stored?.line_items ?? []).filter(l => l.staff_member_id === zara.id), paidLeave = (items[0]?.leave_items ?? []).reduce((n, l) => ({ hours: n.hours + Number(l.hours), cents: n.cents + Number(l.cents) }), { hours: 0, cents: 0 })
  t.stored('a pay run over that week pays Zara the two days of leave: the hours the timecard shows, and dollars', items.length === 1 && paidLeave.cents > 0 && Math.abs(paidLeave.hours - 2 * Number(hours)) <= 0.02, run.body.run_id ? (items.length ? `her line pays ${paidLeave.hours} h of leave, $${(paidLeave.cents / 100).toFixed(2)}; the timecard shows ${hours} h a day` : 'no line for Zara in the run') : `the pay run was not made: ${run.status} ${String(run.body.error ?? '').slice(0, 80)}`, `${2 * Number(hours)} h of leave, paid`)
  t.measured(`leave rows stored: Zara ${zl.length}, Ravi ${rl.length}; open shifts made: ${open.length} of 2; on the timecard: ${(await line.count()) ? 'yes' : 'no'}; in pay: ${paidLeave.hours} h, $${(paidLeave.cents / 100).toFixed(2)}`)
}
