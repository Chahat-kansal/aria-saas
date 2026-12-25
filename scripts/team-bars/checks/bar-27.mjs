// Bar 27 — hours can only be paid once.
// Two pay runs are asked for over the same two weeks through the app's own routes, and both are approved if the app lets them be.
// Then every timesheet is counted: it may be in the pay lines of at most one run that is not cancelled.
import { addDays, venueYmd } from '../lib.mjs'

export default async function (t) {
  const { db, key } = t, from = addDays(key.last_week_start, -14), to = addDays(key.last_week_start, -1)
  const sheets = (await db.rows('pos_timesheets', '&approved=eq.true')).filter(s => { const d = venueYmd(s.clock_in, key.timezone); return d >= from && d <= to })
  const hours = +sheets.reduce((n, s) => n + Number(s.hours_worked), 0).toFixed(2)
  t.stored('the two weeks hold approved hours to pay, and no pay run exists yet', sheets.length > 200 && (await db.rows('payroll_runs')).length === 0, `${sheets.length} approved timesheets, ${hours} hours, ${(await db.rows('payroll_runs')).length} pay runs`, 'over 200 timesheets, 0 runs')
  const w = await t.open('laptop'), p = w.p
  await w.go('/dashboard/staff/payroll'); await p.waitForTimeout(4000)
  const post = (url, body) => p.evaluate(async ([u, b]) => { const r = await fetch(u, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }); return { status: r.status, body: await r.json().catch(() => ({})) } }, [url, body])
  const one = await post('/api/staff/payroll', { period_start: from, period_end: to }), two = await post('/api/staff/payroll', { period_start: from, period_end: to })
  const ok1 = one.body.run_id ? await post('/api/staff/payroll/approve', { run_id: one.body.run_id }) : null, ok2 = two.body.run_id ? await post('/api/staff/payroll/approve', { run_id: two.body.run_id }) : null
  t.stored('the first pay run was made and approved', !!one.body.run_id && ok1?.status === 200, `made: ${one.status}, approved: ${ok1?.status ?? 'not tried'}`, '201 and 200')
  await t.sabotage('the first run\'s pay lines are copied into another approved run in the stored data', async () => {
    const run = (await db.rows('payroll_runs', `&id=eq.${one.body.run_id}`))[0], lines = await db.rows('payroll_line_items', `&payroll_run_id=eq.${one.body.run_id}`); if (!run) return
    const { id: _i, ...r } = run, made = (await db.put('payroll_runs', { ...r, status: 'approved' }))[0]
    for (const { id: _l, ...l } of lines) await db.put('payroll_line_items', { ...l, payroll_run_id: made.id })
  })
  // ── stored: who was paid for what ──
  const runs = (await db.rows('payroll_runs')).filter(r => r.status !== 'cancelled' && r.period_start <= to && r.period_end >= from), live = new Set(runs.map(r => r.id))
  const lines = (await db.rows('payroll_line_items')).filter(l => live.has(l.payroll_run_id)), times = new Map()
  for (const l of lines) for (const id of l.timesheet_ids ?? []) times.set(id, (times.get(id) ?? 0) + 1)
  const twice = [...times.values()].filter(n => n > 1).length, paid = +lines.reduce((n, l) => n + Number(l.hours_worked), 0).toFixed(2)
  t.stored('no timesheet is in the pay lines of more than one run', twice === 0, `${twice} timesheets are in two runs (${runs.length} runs over these dates, second run: ${two.status}${two.body.error ? ' "' + String(two.body.error).slice(0, 70) + '"' : ''})`, '0')
  t.stored('the hours in all runs over these dates are no more than the approved hours', paid <= hours + 0.01, `${paid} hours in pay lines, ${hours} approved`, `${hours} or fewer`)
  t.stored('every approved timesheet of the two weeks was paid, once', sheets.every(s => times.get(s.id) === 1), `${sheets.filter(s => times.get(s.id) === 1).length} of ${sheets.length} paid exactly once`, `${sheets.length} of ${sheets.length}`)
  // ── on the pay page after a reload: the money shown for these dates is one lot of pay, not two ──
  await t.reload(w, async () => { await p.waitForTimeout(5000) }); await t.shot(w, 'pay-runs')
  const text = (await p.evaluate(() => document.body.innerText)).replace(/\s+/g, ' '), money = c => (c / 100).toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  const gross = runs.reduce((n, r) => n + Number(r.total_gross_cents), 0), first = runs.find(r => r.id === one.body.run_id)
  const shownRuns = runs.filter(r => text.includes(money(r.total_gross_cents)) || text.includes((r.total_gross_cents / 100).toFixed(2)))
  t.shown('the pay page lists the run with its stored gross pay', !!first && shownRuns.some(r => r.id === first.id), first ? `$${money(first.total_gross_cents)} ${shownRuns.some(r => r.id === first.id) ? 'is on the page' : 'is not on the page'}` : 'no first run stored', 'on the page')
  t.shown('the gross pay shown for these dates adds up to one lot of pay', !!first && gross === Number(first.total_gross_cents) + runs.filter(r => r.id !== first.id).reduce((n, r) => n + Number(r.total_gross_cents), 0) && twice === 0 && shownRuns.length === runs.length, `${shownRuns.length} of ${runs.length} runs on the page, $${money(gross)} in all${twice ? ', with hours paid twice' : ''}`, 'every run shown, nothing paid twice')
  t.measured(`${twice} timesheets paid twice; ${paid} of ${hours} approved hours in pay lines; second run answered ${two.status}`)
}
