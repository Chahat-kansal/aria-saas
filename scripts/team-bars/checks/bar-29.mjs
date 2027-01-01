// Bar 29 — a full pay run: pay slips with every line the law lists, bank file, and the tax office file ready.
// (Sending to the tax office and paying super need an outside provider's account; that is not judged.)
// Two approved weeks are paid through the app's own routes. What a pay slip must hold is taken from the Fair Work Regulations list the app
// already carries: employer name and ABN, employee, period, date paid, gross, net, the ordinary rate and hours, tax, and super with the fund.
// The pretend shop has no bank details or super funds, so made-up ones are stored first (never real ones).
// The business's own bank account can only be kept once 25_business_bank.sql is applied. Where the table is there, a made-up account is stored and
// the file is judged; where it is not, the bank file is red and says so. (The form on the Pay page is not exercised: the row is set-up.)
import { must, sel, addDays, appFetch, venueYmd } from '../lib.mjs'

export default async function (t) {
  const { db, key } = t, from = addDays(key.last_week_start, -14), to = addDays(key.last_week_start, -1)
  const paidPeople = new Set((await db.rows('pos_timesheets', '&approved=eq.true')).filter(s => { const d = venueYmd(s.clock_in, key.timezone); return d >= from && d <= to }).map(s => s.staff_member_id))
  // Made-up pay details for everyone, stored straight into the pretend database.
  for (const [i, s] of t.staff.entries()) await db.patch('staff_members', `id=eq.${s.id}`, { bank_account_name: `${s.first_name} ${s.last_name}`.slice(0, 32), bank_bsb: '999-' + String(100 + i), bank_account_number: String(10000000 + i * 7919), custom_fields: { ...(s.custom_fields ?? {}), hr: { ...(s.custom_fields?.hr ?? {}), super_fund: { name: 'Made-up Super Fund', usi: 'MADEUP0001AU', member_number: 'M' + (5000 + i) } } } })
  { const b = (await db.rows('businesses'))[0]; await db.patch('businesses', `id=eq.${b.id}`, { abn: '00 000 000 000', legal_name: 'Harbour Lane Fresh Market Pty Ltd (made up)' }) }
  const bank = (await db.columns('business_bank_details')).length > 0
  if (bank) await db.put('business_bank_details', { business_id: t.staff[0].business_id, bsb: '999999', account_number: '100200300', account_name: 'HARBOUR LANE FRESH MADE UP', bank_code: 'NAB', apca_user_id: '000000' })
  t.stored(`${paidPeople.size} people have approved hours in the two weeks, and made-up bank and super details are stored`, paidPeople.size >= 30, `${paidPeople.size} people`, '30 or more')
  const w = await t.open(), p = w.p
  await w.go('/dashboard/staff/payroll'); await p.waitForTimeout(4000)
  const run = await appFetch(p, 'POST', '/api/staff/payroll', { period_start: from, period_end: to }), id = run.body.run_id, ok = id ? await appFetch(p, 'POST', '/api/staff/payroll/approve', { run_id: id }) : null
  await t.sabotage('the stored pay lines of 5 people are deleted after the run was approved', async () => { for (const l of (await db.rows('payroll_line_items', `&payroll_run_id=eq.${id}`)).slice(0, 5)) await db.del('payroll_line_items', `id=eq.${l.id}`) })
  const lines = id ? await db.rows('payroll_line_items', `&payroll_run_id=eq.${id}`) : []
  t.stored('one approved pay run with a pay line for every person who worked', ok?.status === 200 && lines.length === paidPeople.size && lines.every(l => paidPeople.has(l.staff_member_id) && l.gross_pay_cents > 0), `run ${run.status}, approve ${ok?.status ?? 'not tried'}, ${lines.length} pay lines for ${paidPeople.size} people`, `${paidPeople.size} lines`)
  // ── pay slips ──
  // A slip has no payment date until the run is marked as paid, and says so. So it is marked, as the owner does.
  if (id) { const pd = await appFetch(p, 'POST', `/api/staff/payroll/${id}/paid`, { on: venueYmd(new Date().toISOString(), key.timezone) }); if (pd.status !== 200) console.log('    mark as paid:', pd.status, JSON.stringify(pd.body).slice(0, 200)) }
  const got = id ? await appFetch(p, 'GET', `/api/staff/payroll/${id}/payslips`) : { body: {} }, slips = got.body.payslips ?? []
  const whole = s => !!s.employer?.name && !!s.employer?.abn && !!s.employee && !!s.period?.from && !!s.period?.to && !!s.paid_on && s.gross_cents > 0 && s.net_cents > 0 && s.net_cents <= s.gross_cents && s.ordinary?.rate_cents > 0 && s.ordinary?.hours > 0 && typeof s.tax_cents === 'number' && !(s.missing ?? []).length
  const superOk = slips.filter(s => JSON.stringify(s).includes('Made-up Super Fund') && /super/i.test(JSON.stringify(Object.keys(s)))).length, sums = slips.filter(s => { const l = lines.find(x => x.staff_member_id === s.staff_member_id); return l && l.gross_pay_cents === s.gross_cents }).length
  t.stored('a pay slip for every person, each with every line the law lists and nothing marked missing', slips.length === paidPeople.size && slips.every(whole), `${slips.filter(whole).length} of ${slips.length} complete${got.body.missing?.length ? '; missing: ' + got.body.missing.slice(0, 4).join(', ') : ''}`, `${paidPeople.size} of ${paidPeople.size}`)
  t.stored('each pay slip names the super fund and the super paid, and its gross is the stored pay line', slips.length > 0 && superOk === slips.length && sums === slips.length, `super on ${superOk} of ${slips.length}; gross matches on ${sums} of ${slips.length}`, 'all')
  // ── the bank file and the tax office file, as the files themselves ──
  const file = async url => p.evaluate(async u => { const r = await fetch(u); return { status: r.status, text: (await r.text()).slice(0, 200000) } }, url)
  const aba = id ? await file(`/api/staff/payroll/aba?run_id=${id}`) : { status: 0, text: '' }, rec = aba.text.split(/\r?\n/).filter(Boolean)
  const detail = rec.filter(l => l[0] === '1'), total = rec.find(l => l[0] === '7'), net = slips.reduce((n, s) => n + s.net_cents, 0)
  t.stored('the bank file is a bank file: 120-character records, one payment per person, and a total equal to the net pay', aba.status === 200 && rec.length > 2 && rec.every(l => l.length === 120) && rec[0][0] === '0' && detail.length === paidPeople.size && !!total && Number(total.slice(30, 40)) === net, aba.status === 200 ? `${rec.length} records, ${detail.length} payments, total ${total ? Number(total.slice(30, 40)) : 'none'} cents (net pay ${net})` : `${bank ? '' : 'as production is today there is nowhere to keep the business\'s own account (25_business_bank.sql is not applied): '}answered ${aba.status}: ${aba.text.slice(0, 100)}`, `${paidPeople.size} payments, ${net} cents`)
  const stp = id ? await file(`/api/staff/payroll/${id}/files?kind=stp`) : { status: 0, text: '' }; let j = null; try { j = JSON.parse(stp.text) } catch { /* not JSON */ }
  const flat = JSON.stringify(j ?? ''), gross = lines.reduce((n, l) => n + l.gross_pay_cents, 0)
  t.stored('the tax office file is ready: it holds every paid person and the run\'s gross pay', stp.status === 200 && !!j && lines.every(l => flat.includes(l.staff_name)) && (flat.includes(String(gross)) || flat.includes((gross / 100).toFixed(2))), stp.status === 200 ? `${lines.filter(l => flat.includes(l.staff_name)).length} of ${lines.length} people in it; gross ${(gross / 100).toFixed(2)} ${flat.includes(String(gross)) || flat.includes((gross / 100).toFixed(2)) ? 'found' : 'not found'}` : `answered ${stp.status}: ${stp.text.slice(0, 100)}`, 'everyone, and the gross')
  // ── on screen after a reload: the run's own page ──
  await w.go(`/dashboard/staff/payroll/${id ?? 'none'}`); await p.waitForTimeout(3000)
  await t.reload(w, async () => { await p.waitForTimeout(5000) }); await t.shot(w, 'pay-run')
  const text = (await p.evaluate(() => document.body.innerText)).replace(/\s+/g, ' '), named = lines.filter(l => text.includes(l.staff_name)).length, money = (gross / 100).toLocaleString('en-AU', { minimumFractionDigits: 2 })
  t.shown('the pay run page lists every paid person and the gross pay', lines.length > 0 && named === lines.length && (text.includes(money) || text.includes((gross / 100).toFixed(2))), `${named} of ${lines.length} people on the page; gross $${money} ${text.includes(money) || text.includes((gross / 100).toFixed(2)) ? 'shown' : 'not shown'}`, 'everyone, and the gross')
  t.measured(`${lines.length} pay lines for ${paidPeople.size} people; ${slips.filter(whole).length} complete pay slips; bank file ${aba.status === 200 ? detail.length + ' payments' : 'refused (' + aba.status + ')'}; tax office file ${stp.status === 200 ? 'made' : 'refused (' + stp.status + ')'}`)
}
