// Bar 28 — leave balances build up and come down, and the balance staff see equals the pay slip.
// The person with a staff login. Their annual leave balance is read from their own phone three times: at the start, after two days of
// approved leave are stored (it must come down by 2 days), and after last week's 38 worked hours are approved (it must go up). Then a pay
// run is made and approved and the balance on their pay slip must be the figure on their phone.
// They are made a part-timer agreed at 20 hours first. A full-timer's agreed 38 hours already count before anything is approved, so approving 38
// worked hours rightly changes nothing: asking for a rise there was the check's own fault. For a part-timer the hours worked above the agreed 20
// must build up leave, and by exactly the law's rate: 4 weeks in 52, so 1/13 of an hour for each ordinary hour, up to 38 a week (Fair Work, annual
// leave). The amount is asserted now, not only that it rose.
import { must, sel, sheetsOf, addDays, appFetch, bodyText } from '../lib.mjs'

export default async function (t) {
  const { db, key } = t, me = (await db.rows('staff_members', '&portal_enabled=eq.true'))[0], W = key.last_week_start
  const w = await t.open(), p = w.p
  const AGREED = 20, DAY = 7.6
  await db.patch('staff_members', `id=eq.${me.id}`, { employment_type: 'part_time', custom_fields: { ...(me.custom_fields ?? {}), hr: { ...(me.custom_fields?.hr ?? {}), week_hours: AGREED, day_hours: DAY } } })
  await db.patch('staff_leave_balances', `staff_member_id=eq.${me.id}`, { created_at: new Date(Date.now() - 42 * 86400000).toISOString() }) // counted from before last week, whatever day of the month it is
  const seen = async () => { await w.go('/staff/portal'); await p.getByText(/annual leave/i).first().waitFor({ timeout: 240000 }).catch(() => {}); await p.waitForTimeout(1500); const m = (await bodyText(p)).match(/([\d.]+) days annual leave/); return m ? Number(m[1]) : null }
  const b0 = await seen()
  t.stored('the person has an annual leave balance row stored', (await db.rows('staff_leave_balances', `&staff_member_id=eq.${me.id}&leave_type=eq.annual`)).length === 1 && b0 !== null, `their phone shows ${b0 ?? 'no figure'} days`, 'a balance')
  // ── down: two days of approved annual leave, three weeks out ──
  const from = addDays(key.week_start, 21)
  await db.put('staff_leave', { business_id: me.business_id, staff_id: me.id, staff_name: `${me.first_name} ${me.last_name}`, leave_type: 'annual', status: 'approved', start_date: from, end_date: addDays(from, 1), days_taken: 2, approved_at: new Date().toISOString(), created_at: new Date().toISOString() })
  const b1 = await seen()
  // ── up: last week's five records approved (38 hours worked) ──
  const mine = await sheetsOf(db, key, me.id, W); for (const s of mine) await db.patch('pos_timesheets', `id=eq.${s.id}`, { approved: true, status: 'approved', approved_at: new Date().toISOString() })
  const b2 = await seen(), worked = +mine.reduce((n, s) => n + Number(s.hours_worked), 0).toFixed(2)
  await t.sabotage('the stored leave is deleted again, so the balance cannot have come down', async () => { for (const l of await db.rows('staff_leave', `&staff_id=eq.${me.id}&start_date=eq.${from}`)) await db.del('staff_leave', `id=eq.${l.id}`) })
  t.stored('two days of approved leave are stored for the person', (await db.rows('staff_leave', `&staff_id=eq.${me.id}&start_date=eq.${from}`)).length === 1, `${(await db.rows('staff_leave', `&staff_id=eq.${me.id}&start_date=eq.${from}`)).length} rows`, '1')
  // ── the pay slip ──
  const run = await appFetch(p, 'POST', '/api/staff/payroll', { period_start: W, period_end: addDays(W, 6) }), ok = run.body.run_id ? await appFetch(p, 'POST', '/api/staff/payroll/approve', { run_id: run.body.run_id }) : null
  t.stored('a pay run over last week was made and approved', !!run.body.run_id && ok?.status === 200, `made ${run.status}, approved ${ok?.status ?? 'not tried'}`, '201 and 200')
  await t.reload(w, async () => { await p.getByText(/annual leave/i).first().waitFor({ timeout: 240000 }).catch(() => {}); await p.waitForTimeout(1500) })
  const b3 = ((await bodyText(p)).match(/([\d.]+) days annual leave/) ?? [])[1] ?? null
  t.shown('the balance came down by the 2 days of leave', b0 !== null && b1 !== null && Math.abs((b0 - b1) - 2) <= 0.011, `${b0} to ${b1} days`, `${b0 === null ? '?' : (b0 - 2).toFixed(2)}`)
  const due = (Math.min(38, worked) - AGREED) / 13 / DAY, rose = b1 !== null && b2 !== null ? b2 - b1 : null
  t.shown('approving the hours worked above the agreed 20 built up leave by exactly the law\'s rate, 1/13 of each ordinary hour', rose !== null && rose > 0 && Math.abs(rose - due) <= 0.021, `${b1} to ${b2} days (+${rose === null ? '?' : rose.toFixed(3)}) for ${worked} hours worked against ${AGREED} agreed`, `+${due.toFixed(3)} days (to the second decimal, rounded up)`)
  await w.go(`/dashboard/staff/payroll/${run.body.run_id ?? 'none'}`); await p.waitForTimeout(4000)
  const slip = (await must(p, 'payslip', { 'staff-id': me.id }, 20000)).first(), onSlip = await (await must(slip, 'payslip-leave-balance', { 'leave-type': 'annual' })).first().getAttribute('data-days')
  await t.shot(w, 'payslip')
  t.shown('the annual leave balance on the pay slip is the figure on the person\'s phone', b3 !== null && Math.abs(Number(onSlip) - Number(b3)) <= 0.011, `pay slip ${onSlip}, phone ${b3}`, 'the same')
  t.measured(`balance ${b0} then ${b1} after 2 days of leave (needs ${b0 === null ? '?' : (b0 - 2).toFixed(2)}), then ${b2} after ${worked} approved hours against 20 agreed (needs +${due.toFixed(2)}); pay slip ${onSlip} against phone ${b3}`)
}
