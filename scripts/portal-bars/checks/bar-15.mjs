// Bar 15 — my timecard: each day rostered, in, out, break, paid hours and pay type; weekly totals the same as the manager's timecard on 5 of 5 weeks.
import { addDays, allShifts, attrs, go, must, near, PAGES, phone, reload, saysMoney, sel, timeWords, venueHm } from '../lib.mjs'

export default async function (t) {
  const { db, key, me, boss } = t, weeks = [1, 2, 3, 4, 5].map(k => addDays(key.week_start, -7 * k)), cards = {}
  for (const w of weeks) cards[w] = await boss('GET', `/api/staff/timesheets/timecard?staff=${me.id}&week_start=${w}`)
  t.stored('before: five finished weeks on the manager\'s timecard, with hours and pay', weeks.every(w => cards[w].total_hours > 0 && cards[w].pay_cents > 0), weeks.map(w => cards[w].total_hours).join(', ') + ' hours', 'five')
  await t.sabotage('one stored finish is moved an hour after the manager\'s figures were read', async () => { const s = cards[weeks[2]].days.flatMap(d => d.sheets)[0], r = (await db.rows('pos_timesheets', `&id=eq.${s.id}`))[0]; await db.patch('pos_timesheets', `id=eq.${s.id}`, { clock_out: new Date(Date.parse(r.clock_out) + 3600000).toISOString(), hours_worked: Number(r.hours_worked) + 1 }) })
  const w = await phone(t), p = w.p; await go(w, PAGES.hours); await reload(t, w); await must(p, 'hours-week')
  for (let i = 0; i < 6 && !(await p.locator(sel('hours-week', { week: weeks[4] })).count()); i++) { const b = await must(p, 'hours-earlier'); await b.first().click(); await p.waitForTimeout(1200) }
  // A week that is folded up is opened.
  for (const x of weeks) { const l = p.locator(sel('hours-week', { week: x })).first(); if ((await l.count()) && !(await l.locator(sel('hours-day')).count())) { const b = l.getByRole('button').first(); if (await b.count()) await b.click(); await p.waitForTimeout(400) } }
  const got = await attrs(p, 'hours-week'), days = await attrs(p, 'hours-day'), lines = await p.locator(sel('hours-pay-line')).evaluateAll(l => l.map(e => ({ ...e.dataset, sheet: e.closest('[data-testid="hours-day"]')?.dataset.sheetId, words: e.innerText.replace(/\s+/g, ' ') })))
  const right = weeks.filter(x => { const g = got.find(y => y.week === x), c = cards[x]; return g && near(g.hours, c.total_hours) && near(g.payCents, c.pay_cents, 1) && saysMoney(g.words, c.pay_cents) && g.words.includes(String(+c.total_hours.toFixed(2))) })
  t.shown('weekly hours and pay equal the manager\'s, in words too', right.length === 5, `${right.length} of 5${right.length < 5 ? `; ${weeks.filter(x => !right.includes(x)).map(x => `${x}: ${got.find(y => y.week === x)?.hours ?? 'not shown'} h, ${got.find(y => y.week === x)?.payCents ?? 'no'} cents against ${cards[x].total_hours} and ${cards[x].pay_cents}`)[0]}` : ''}`, '5 of 5')
  const mine = (await allShifts(db)).filter(s => s.staff_member_id === me.id), bad = []; let n = 0
  for (const x of weeks) for (const d of cards[x].days) for (const s of d.sheets) {
    n++; const c = days.find(y => y.sheetId === s.id), r = mine.find(y => y.start_time.slice(0, 10) === d.day), hm = v => venueHm(v, key.timezone), miss = []; if (!c) { bad.push(`${d.day}: not shown`); continue }
    if (r && (c.rostered !== `${r.start_time.slice(11, 16)}-${r.end_time.slice(11, 16)}` || !timeWords(r.start_time.slice(11, 16)).test(c.words))) miss.push(`rostered "${c.rostered}"`); const i = /T.*Z|[+]/.test(s.in) ? hm(s.in) : s.in.slice(-5), o = /T.*Z|[+]/.test(s.out) ? hm(s.out) : s.out.slice(-5)
    if (c.in !== i || !timeWords(i).test(c.words)) miss.push(`in ${c.in}`); if (c.out !== o || !timeWords(o).test(c.words)) miss.push(`out ${c.out}`); if (!near(c.break, s.break_min) || (s.break_min > 0 && !new RegExp(`${s.break_min} ?min`).test(c.words))) miss.push(`break ${c.break}`); if (!near(c.hours, s.hours)) miss.push(`hours ${c.hours}`)
    const L = lines.filter(l => l.sheet === s.id); if (!L.length || !near(L.reduce((q, l) => q + Number(l.payCents), 0), s.pay_cents, 1) || !L.every(l => /[a-z]{4}/i.test(l.words))) miss.push('pay type'); if (miss.length) bad.push(`${d.day}: ${miss.join(', ')}`)
  }
  t.shown('each day shows rostered, in, out, break, paid hours and pay type', !bad.length && n > 0, bad.length ? `${n - bad.length} of ${n} days; ${bad.slice(0, 2).join('; ')}` : `${n} days`, 'all')
  t.measured(`${right.length} of 5 weeks equal the manager's; ${n - bad.length} of ${n} days complete`)
}
