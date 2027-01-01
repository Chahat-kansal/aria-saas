// Bar 24 — any day's hours are split into ordinary, evening, Saturday, Sunday, public holiday and overtime, each with rate and reason,
// and match Fair Work's own pay calculator.
// Judged on stored clock records: a late-shift week (evenings, a Saturday, a Sunday), a public holiday inside the clock weeks, and one day made
// long on purpose so there is overtime. What is NOT judged here: the dollar rates against Fair Work's calculator. No figures from the calculator
// are stored yet (the plan holds that until the shop's award is confirmed), so that condition stays red.
import { must, sel, openTimecard, sheetsOf, venueYmd, addDays, person } from '../lib.mjs'

const mondayOf = d => addDays(d, -((new Date(d + 'T12:00:00Z').getUTCDay() + 6) % 7))
export default async function (t) {
  const { db, key } = t, kit = person(t.staff, 'Kit'), mei = person(t.staff, 'Mei'), W = key.last_week_start
  const hol = (key.public_holidays_in_clock_weeks ?? []).find(h => ![0, 6].includes(new Date(h.date + 'T12:00:00Z').getUTCDay())), HW = hol ? mondayOf(hol.date) : null
  const kitWeek = await sheetsOf(db, key, kit.id, W), paid = s => +(((Date.parse(s.clock_out) - Date.parse(s.clock_in)) / 60000 - s.break_minutes) / 60).toFixed(2), dayOf = s => venueYmd(s.clock_in, key.timezone)
  t.stored("Kit's last week is stored: three weekday late shifts, a Saturday and a Sunday", kitWeek.length === 5 && kitWeek.every(s => s.clock_out), `${kitWeek.length} records`, '5')
  // One long day for overtime: Mei's Monday in the holiday week runs three hours over (stored before the screen opens).
  let long = null
  if (HW) { const m = (await sheetsOf(db, key, mei.id, HW))[0]; if (m) { await db.patch('pos_timesheets', `id=eq.${m.id}`, { clock_out: new Date(Date.parse(m.clock_out) + 3 * 3600000).toISOString(), hours_worked: +(Number(m.hours_worked) + 3).toFixed(2) }); long = m } }
  const meiWeek = HW ? await sheetsOf(db, key, mei.id, HW) : [], holSheet = meiWeek.find(s => dayOf(s) === hol?.date)
  t.stored('a public holiday with a clock record, and a day of over 10 hours, are stored', !!holSheet && !!long && paid(meiWeek[0]) > 10, hol ? `${hol.name} ${hol.date}: ${holSheet ? 'worked' : 'no record'}; long day: ${meiWeek[0] ? paid(meiWeek[0]) + ' h' : 'none'}` : 'no weekday public holiday inside the clock weeks', 'both')
  await t.sabotage("Kit's stored Saturday record is deleted after the expected hours were read", async () => { const sat = kitWeek.find(s => new Date(dayOf(s) + 'T12:00:00Z').getUTCDay() === 6); if (sat) await db.del('pos_timesheets', `id=eq.${sat.id}`) })

  const w = await t.open(), p = w.p
  /** Every pay line of one day on the open timecard. */
  const linesOf = async (card, day) => card.locator(sel('pay-line', { day })).evaluateAll(l => l.map(x => ({ type: x.getAttribute('data-type'), hours: Number(x.getAttribute('data-hours')), rate: x.getAttribute('data-rate-cents'), cents: x.getAttribute('data-cents'), words: x.innerText.replace(/\s+/g, ' ').trim() })))
  const sound = l => l.hours > 0 && Number(l.rate) > 0 && Number(l.cents) > 0 && Math.abs(Number(l.cents) - l.hours * Number(l.rate)) <= 2 && l.words.replace(/[\d$.,:\s]/g, '').length >= 15
  let card = await openTimecard(w, kit.id, W)
  await t.reload(w, async () => { await must(p, 'timecard', { 'staff-id': kit.id }, 240000); await p.waitForTimeout(1500) })
  await t.shot(w, 'late-shift-week'); card = p.locator(sel('timecard', { 'staff-id': kit.id })).first()
  await must(card, 'pay-line')
  const need = { 3: 'evening', 4: 'evening', 5: 'evening', 6: 'saturday', 0: 'sunday' }; let typed = 0, summed = 0, good = 0, total = 0; const wrong = []
  // A public holiday in that week is paid as one, whatever day it is (Christmas 2026 turned this red on right pay).
  const isHol = d => (key.public_holidays_in_clock_weeks ?? []).some(h => h.date === d)
  for (const s of kitWeek) {
    const d = dayOf(s), dow = new Date(d + 'T12:00:00Z').getUTCDay(), lines = await linesOf(card, d), hours = +lines.filter(l => !['missed_meal', 'minimum_shift', 'leave'].includes(l.type)).reduce((n, l) => n + l.hours, 0).toFixed(2)
    const want = isHol(d) ? 'public_holiday' : need[dow]
    if (lines.some(l => l.type === want)) typed++; else if (wrong.length < 3) wrong.push(`${d}: no ${want} line (has ${lines.map(l => l.type).join(', ') || 'none'})`)
    if (Math.abs(hours - paid(s)) <= 0.03) summed++; else if (wrong.length < 3) wrong.push(`${d}: lines add to ${hours} h, worked ${paid(s)} h`)
    total += lines.length; good += lines.filter(sound).length
  }
  t.shown('Kit: each weekday late shift has an evening line, Saturday a Saturday line, Sunday a Sunday line', typed === kitWeek.length, `${typed} of ${kitWeek.length} days${wrong.length ? '; ' + wrong.join('; ') : ''}`, `${kitWeek.length} of ${kitWeek.length}`)
  t.shown("each day's lines add up to the hours worked that day", summed === kitWeek.length, `${summed} of ${kitWeek.length} days`, `${kitWeek.length} of ${kitWeek.length}`)
  t.shown('every line has hours, a known rate, an amount that is hours times rate, and a reason in words', total > 0 && good === total, `${good} of ${total} lines`, 'all of them')
  // ── the public holiday and the overtime ──
  let ph = [], ot = []
  if (HW) { const c = await openTimecard(w, mei.id, HW); await t.shot(w, 'holiday-week'); ph = await linesOf(c, hol.date); ot = await linesOf(c, dayOf(meiWeek[0])) }
  const phLine = ph.find(l => l.type === 'public_holiday'), otLine = ot.find(l => l.type === 'overtime')
  t.shown('the public holiday worked is paid on a public holiday line, with rate and reason', !!phLine && sound(phLine) && Math.abs(phLine.hours - (holSheet ? paid(holSheet) : -1)) <= 0.03, phLine ? `${phLine.hours} h at ${phLine.rate} cents: "${phLine.words.slice(0, 70)}"` : `no public holiday line on ${hol?.date ?? 'any day'}`, holSheet ? `${paid(holSheet)} h` : 'a line')
  t.shown('the hours past the ordinary day are on an overtime line, with rate and reason', !!otLine && sound(otLine) && otLine.hours > 0 && otLine.hours <= paid(meiWeek[0] ?? { clock_out: 0, clock_in: 0, break_minutes: 0 }) - 7.5, otLine ? `${otLine.hours} h of ${meiWeek[0] ? paid(meiWeek[0]) : '?'} h at ${otLine.rate} cents` : 'no overtime line', 'some overtime hours, the rest ordinary')
  // ── weekly overtime: a full-timer with a sixth 7.6-hour shift in one week (45.6 hours, no day over 9) ──
  // What the award text in the app supports and is asserted: ordinary hours for a full-timer are 38 a week, so the 7.6 hours past 38 are
  // overtime, and Monday to Saturday overtime is paid at 150% for the first 3 hours and 200% after. Dollar amounts are not asserted.
  const OW = addDays(W, -14), base = await sheetsOf(db, key, mei.id, OW)
  if (base.length === 5) { const { id: _i, ...c } = base[4], shift = 86400000; await db.put('pos_timesheets', { ...c, clock_in: new Date(Date.parse(c.clock_in) + shift).toISOString(), clock_out: new Date(Date.parse(c.clock_out) + shift).toISOString(), created_at: c.clock_in, updated_at: c.clock_out }) }
  const six = await sheetsOf(db, key, mei.id, OW), week = +six.reduce((n, x) => n + paid(x), 0).toFixed(2)
  t.stored('a full-time week of six shifts, over 38 hours with no day over 9, is stored', six.length === 6 && week > 38 && six.every(x => paid(x) <= 9), `${six.length} records, ${week} h`, '6 records, over 38 h')
  const oc = await openTimecard(w, mei.id, OW); await t.shot(w, 'six-shift-week')
  const totals = await oc.locator(`${sel('pay-line')}:not([data-day])`).evaluateAll(l => l.map(x => ({ type: x.getAttribute('data-type'), hours: Number(x.getAttribute('data-hours')), rate: Number(x.getAttribute('data-rate-cents')) })))
  const otHours = +totals.filter(l => l.type === 'overtime').reduce((n, l) => n + l.hours, 0).toFixed(2), ordRate = totals.find(l => l.type === 'ordinary')?.rate ?? null, ratios = totals.filter(l => l.type === 'overtime').map(l => +(l.rate / ordRate).toFixed(2))
  t.shown('the hours past 38 in the week are on overtime lines', Math.abs(otHours - (week - 38)) <= 0.1, `${otHours} h of overtime in a ${week} h week`, `${(week - 38).toFixed(2)} h`)
  t.shown('that overtime is paid at 150% for the first 3 hours and 200% after, of the ordinary rate', ratios.length > 0 && ratios.every(r => r === 1.5 || r === 2) && ratios.includes(1.5), ratios.length ? `rates are ${ratios.join(' and ')} times the ordinary rate` : 'no overtime lines', '1.5, then 2')
  t.todo("they match Fair Work's own pay calculator (no figures from the calculator are stored to compare with yet)")
  t.measured(`right pay type on ${typed} of ${kitWeek.length} days; lines add up on ${summed} of ${kitWeek.length}; ${good} of ${total} lines complete; public holiday line: ${phLine ? 'yes' : 'no'}; overtime line: ${otLine ? 'yes' : 'no'}; weekly overtime: ${otHours} of ${(week - 38).toFixed(2)} h; Fair Work comparison: not possible yet`)
}
