// Bar 26 — a correction after closing keeps the old value, needs a reason, and appears in the next pay.
// The week is closed the same way bar 25 closes it. Then one day's finish is corrected: first with no reason (must be refused),
// then with one. The record's own finish must not move; the correction sits beside it; and a pay run for the following week carries it.
import { must, sel, openTimecard, sheetsOf, approveOthers, closeWeek, appFetch, venueYmd, venueHm, addDays } from '../lib.mjs'

const WHY = 'Stayed back to cover the close, agreed with the store manager'
export default async function (t) {
  const { db, key } = t, W = key.last_week_start, me = (await db.rows('staff_members', '&portal_enabled=eq.true'))[0]
  await approveOthers(db, key, W, me.id)
  const w = await t.open(), p = w.p
  await closeWeek(t, w, me, W)
  const before = await sheetsOf(db, key, me.id, W), s0 = before[2], day = venueYmd(s0.clock_in, key.timezone), oldOut = venueHm(s0.clock_out, key.timezone)
  t.stored('the week is closed with the person\'s 5 records approved', before.length === 5 && before.every(s => s.approved), `${before.filter(s => s.approved).length} of 5 approved`, '5 of 5')
  let card = await openTimecard(w, me.id, W)
  const correct = async reason => {
    await (await must(card, 'timecard-correct', { day })).first().click()
    await (await must(p, 'correction-out')).first().fill('17:00'); await (await must(p, 'correction-reason')).first().fill(reason)
    await (await must(p, 'correction-save')).first().click(); await p.waitForTimeout(1200)
  }
  // ── no reason: refused ──
  await correct('')
  const refused = (await p.locator(sel('correction-refused')).first().innerText().catch(() => '')).replace(/\s+/g, ' '), none = await card.locator(sel('correction-row')).count()
  t.stored('a correction with no reason is refused and nothing is kept', !!refused && none === 0 && (await db.rows('pos_timesheets', `&id=eq.${s0.id}`))[0].clock_out === s0.clock_out, refused ? `"${refused.slice(0, 80)}", ${none} corrections` : `no refusal shown, ${none} corrections`, 'refused in words, 0 corrections')
  await p.keyboard.press('Escape'); await p.waitForTimeout(300)
  // ── with a reason (in the broken run the reason is left out again, so no correction can exist) ──
  const broken = await t.sabotage('the real correction is also sent with no reason, so none can be kept', async () => {})
  await correct(broken ? '' : WHY)
  const now = (await db.rows('pos_timesheets', `&id=eq.${s0.id}`))[0], everywhere = JSON.stringify(now) + JSON.stringify(await db.rows('pay_corrections').catch(() => [])) + JSON.stringify(await db.rows('timesheet_edits').catch(() => []))
  t.stored('the record keeps its old finish: the closed value is not overwritten', now.clock_out === s0.clock_out, `finish stored ${venueHm(now.clock_out, key.timezone)} (was ${oldOut})`, oldOut)
  t.stored('the correction is stored with its reason, word for word', everywhere.includes(WHY), everywhere.includes(WHY) ? 'kept' : 'the reason is not on the record or in a corrections table', 'kept')
  await t.reload(w, async () => { await must(p, 'timecard', { 'staff-id': me.id }, 240000); await p.waitForTimeout(1500) })
  await t.shot(w, 'correction'); card = p.locator(sel('timecard', { 'staff-id': me.id })).first()
  const rows = await card.locator(sel('correction-row', { day })).evaluateAll(r => r.map(x => ({ old: x.getAttribute('data-old'), now: x.getAttribute('data-new'), words: x.innerText.replace(/\s+/g, ' ') })))
  const shownOut = await card.locator(sel('timecard-day', { day })).locator(sel('timecard-out')).first().getAttribute('data-value').catch(() => null)
  t.shown('after a reload the correction shows the old finish, the new one and the reason', rows.length === 1 && rows[0].old === oldOut && rows[0].now === '17:00' && rows[0].words.includes(WHY), rows.length ? `${rows[0].old} to ${rows[0].now}: "${rows[0].words.slice(0, 80)}"` : 'no correction shown', `${oldOut} to 17:00, with the reason`)
  t.shown('the day still shows the finish that was closed', shownOut === oldOut, `finish shown ${shownOut ?? 'nothing'}`, oldOut)
  // ── the next pay: a run for the week after the closed one carries the correction for this person ──
  const run = await appFetch(p, 'POST', '/api/staff/payroll', { period_start: addDays(W, 7), period_end: addDays(W, 13) })
  const line = run.body.run_id ? (await db.rows('payroll_line_items', `&payroll_run_id=eq.${run.body.run_id}&staff_member_id=eq.${me.id}`))[0] : null
  const extra = Math.round(((Date.parse(`${day}T17:00:00Z`) - Date.parse(`${day}T${oldOut}:00Z`)) / 3600000) * 100) / 100
  t.stored('a pay run for the following week has a line for the person that names the correction', !!line && /correct/i.test(JSON.stringify(line)) && Number(line.gross_pay_cents) > 0, run.body.run_id ? (line ? `line of ${line.hours_worked} h, $${(line.gross_pay_cents / 100).toFixed(2)}: ${/correct/i.test(JSON.stringify(line)) ? 'names the correction' : 'does not name it'}` : 'no line for the person') : `no run was made: ${run.status} ${String(run.body.error ?? '').slice(0, 70)}`, `a line with the ${extra} h correction`)
  if (run.body.run_id) { await w.go('/dashboard/staff/payroll/' + run.body.run_id); await p.waitForTimeout(4000) }
  const pay = run.body.run_id ? (await p.locator(sel('pay-run-row', { 'staff-id': me.id })).first().innerText().catch(() => '')).replace(/\s+/g, ' ') : ''
  t.shown('the pay run page shows the correction on that person\'s row', /correct/i.test(pay), pay ? `"${pay.slice(0, 90)}"` : 'no row for the person on the pay run page', 'the word correction on their row')
  t.measured(`no-reason refused: ${refused ? 'yes' : 'no'}; old finish kept: ${now.clock_out === s0.clock_out ? 'yes' : 'no'}; correction shown: ${rows.length ? 'yes' : 'no'}; in the next pay: ${line && /correct/i.test(JSON.stringify(line)) ? 'yes' : 'no'}`)
}
