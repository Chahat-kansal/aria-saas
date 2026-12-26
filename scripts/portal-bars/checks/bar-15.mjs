// Bar 15 — my timecard: each day rostered, in, out, break, paid hours and pay type; weekly totals the same as the manager's timecard on 5 of 5 weeks:
// this one and the four before it, the newest five with hours in them.
import { addDays, attrs, go, must, near, PAGES, phone, reload, saysMoney, sel, text, timeWords } from '../lib.mjs'

export default async function (t) {
  const { db, key, me, boss } = t, weeks = [0, 1, 2, 3, 4].map(k => addDays(key.week_start, -7 * k)), cards = {}
  for (const w of weeks) cards[w] = await boss('GET', `/api/staff/timesheets/timecard?staff=${me.id}&week_start=${w}`)
  const judged = weeks.filter(w => cards[w].total_hours > 0) // on a Monday this week has no hours yet
  t.stored('before: the weeks are on the manager\'s timecard, with hours and pay', judged.length >= 4 && judged.every(w => cards[w].pay_cents > 0), weeks.map(w => cards[w].total_hours).join(', ') + ' hours', 'five (four on a Monday)')
  await t.sabotage('one stored finish is moved an hour after the manager\'s figures were read', async () => { const s = cards[weeks[1]].days.flatMap(d => d.sheets)[0], r = (await db.rows('pos_timesheets', `&id=eq.${s.id}`))[0]; await db.patch('pos_timesheets', `id=eq.${s.id}`, { clock_out: new Date(Date.parse(r.clock_out) + 3600000).toISOString(), hours_worked: Number(r.hours_worked) + 1 }) })
  const w = await phone(t), p = w.p; await go(w, PAGES.hours); await reload(t, w); await must(p, 'hours-week'); const right = [], off = [], bad = []; let n = 0
  for (const x of judged) {
    const c = cards[x], s = p.locator(sel('hours-week', { week: x })).first(), b = p.locator(sel('hours-earlier')).first()
    for (let i = 0; i < 4 && !(await s.count()) && (await b.count()); i++) { await b.click(); await p.waitForTimeout(1200) }
    if (!(await s.count())) { off.push(`${x}: this week cannot be reached`); n += c.days.flatMap(d => d.sheets).length; bad.push(`${x}: not reachable`); continue }
    const g = await s.evaluate(e => ({ ...e.dataset })), said = await text(s)
    if (near(g.hours, c.total_hours) && near(g.cents, c.pay_cents, 1) && saysMoney(said, c.pay_cents) && new RegExp(`(^|[^\\d.])${c.total_hours.toFixed(2).replace('.', '\\.')}|(^|[^\\d.])${String(+c.total_hours.toFixed(2)).replace('.', '\\.')}(?!\\d)`).test(said)) right.push(x); else off.push(`${x}: ${g.hours} h and ${g.cents} cents against ${c.total_hours} and ${c.pay_cents}`)
    if (!(await s.locator(sel('hours-day')).count())) { await s.getByRole('button', { name: /each day/i }).first().click(); await p.waitForTimeout(500) }
    for (const d of c.days) for (const h of d.sheets) {
      n++; const day = s.locator(sel('hours-day', { day: d.day })).first(), miss = []; if (!(await day.count())) { bad.push(`${d.day}: not shown`); continue }
      const words = await text(day), one = (await attrs(day, 'hours-sheet')).find(q => q.in === h.in), lines = await attrs(day, 'hours-line'), num = v => new RegExp(`(^|[^\\d.])${v.toFixed(2).replace('.', '\\.')}`)
      for (const r of d.rostered) if (!timeWords(r.start).test(words) || !timeWords(r.end).test(words) || !/roster/i.test(words)) miss.push('rostered times')
      if (!one || !timeWords(h.in).test(words)) miss.push('in'); if (one?.out !== h.out || !timeWords(h.out).test(words)) miss.push(`out ${one?.out}`)
      if (!near(one?.break, h.break_min) || !(h.break_min ? new RegExp(`${h.break_min} ?min`) : /none|no break/i).test(words)) miss.push(`break ${one?.break}`)
      if (!near(await day.getAttribute('data-hours'), d.total_hours) || !num(d.total_hours).test(words)) miss.push('paid hours')
      if (!lines.length || !near(lines.reduce((q, l) => q + Number(l.cents), 0), d.lines.reduce((q, l) => q + (l.pay_cents ?? 0), 0), 1) || !lines.every(l => /[a-z]{4}/i.test(l.words) && saysMoney(l.words, Number(l.cents)))) miss.push('pay type')
      if (miss.length) bad.push(`${d.day}: ${miss.join(', ')}`)
    }
  }
  t.shown('weekly hours and pay equal the manager\'s, in words too', !off.length, `${right.length} of ${judged.length}${off.length ? `; ${off.slice(0, 2).join('; ')}` : ''}`, `${judged.length} of ${judged.length}`)
  t.shown('each day shows rostered, in, out, break, paid hours and pay type', !bad.length && n > 0, bad.length ? `${bad.slice(0, 3).join('; ')}` : `${n} days`, 'all')
  t.measured(`${right.length} of ${judged.length} weeks equal the manager's; ${n} timesheets, ${bad.length} not complete or not reachable`)
}
