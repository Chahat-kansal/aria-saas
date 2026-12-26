// Bar 12 — availability: the usual week and one-off dates in 4 taps or fewer, shown exactly as stored, and painted the same on the manager's roster.
import { addDays, attrs, go, must, PAGES, phone, publishAhead, reload, sel, taps, timeWords } from '../lib.mjs'

export default async function (t) {
  const { db, key, me, asOwner } = t, N = addDays(key.week_start, 7), one = addDays(N, 5), row = async () => (await db.rows('staff_availability', `&staff_member_id=eq.${me.id}`)); await publishAhead(t, 1); await db.del('staff_availability', `staff_member_id=eq.${me.id}`)
  const w = await phone(t), p = w.p, a = taps(), b = taps(); await go(w, PAGES.availability)
  // The usual week: Sundays, from 5 pm with no finish.
  await a.press((await must(p, 'avail-day', { dow: 0 })).first()); await (await must(p, 'avail-from')).first().fill('17:00'); await a.press((await must(p, 'avail-save')).first()); await p.waitForTimeout(2000)
  await b.press((await must(p, 'avail-add-date')).first()); await (await must(p, 'avail-date')).first().fill(one); await p.locator(sel('avail-from')).last().fill('17:00'); await b.press((await must(p, 'avail-date-save')).first()); await p.waitForTimeout(2000)
  const rows = await row(), wk = rows.filter(r => r.is_recurring), off = rows.filter(r => !r.is_recurring), five = r => r?.unavailable_from?.slice(0, 5) === '17:00' && !r.unavailable_until
  t.stored('the usual week is stored in 4 taps or fewer', wk.length === 1 && wk[0].day_of_week === 0 && five(wk[0]) && a.n <= 4, `${wk.length} rows, day ${wk[0]?.day_of_week}, from ${wk[0]?.unavailable_from ?? 'none'} until ${wk[0]?.unavailable_until ?? 'none'}, ${a.n} taps`, 'Sunday from 17:00, 4 taps')
  t.stored('a one-off date is stored in 4 taps or fewer', off.length === 1 && off[0].specific_date === one && five(off[0]) && b.n <= 4, `${off.length} rows, ${off[0]?.specific_date ?? 'no date'}, from ${off[0]?.unavailable_from ?? 'none'}, ${b.n} taps`, `${one} from 17:00, 4 taps`)
  await t.sabotage('the stored times are changed to the whole day', () => db.patch('staff_availability', `staff_member_id=eq.${me.id}`, { unavailable_from: null, unavailable_until: null }))
  await reload(t, w, 900); const days = await attrs(p, 'avail-day'), sun = days.find(d => d.dow === '0'), o = (await attrs(p, 'avail-one-off')).find(x => x.day === one), five2 = x => !!x && timeWords('17:00').test(x) && !/all day|midnight|11:59|23:59/i.test(x)
  t.shown('the week starts on Monday, and Sunday reads "from 5 pm"', days.length === 7 && days[0].dow === '1' && sun?.from === '17:00' && !sun.until && five2(sun.words), `${days.length} days, first ${days[0]?.dow}; Sunday says "${sun?.words.slice(0, 60)}"`, '7 days, Monday first, from 5 pm')
  t.shown('the one-off reads "from 5 pm", not "all day"', five2(o?.words), o ? `"${o.words.slice(0, 70)}"` : 'not listed', 'from 5 pm')
  // "Until 5p" on the manager's roster is the time they can work until: the same hour, said from the manager's side.
  // ── the manager's roster, once they have said yes ──
  if ('status' in (rows[0] ?? {})) await db.patch('staff_availability', `staff_member_id=eq.${me.id}`, { status: 'approved' })
  await asOwner(async () => { const L = await phone(t, { session: t.bossSession, size: 'laptop' }), q = L.p; await go(L, `/dashboard/staff/roster?week=${N}`); await must(q, 'roster-grid', {}, 60000); await q.waitForTimeout(2500)
    const cell = async d => q.locator(sel('roster-cell', { 'staff-id': me.id, day: d })).first().evaluate(c => ({ a: c.getAttribute('data-availability'), words: [c.innerText, c.title, ...[...c.querySelectorAll('[aria-label],[title]')].map(x => (x.getAttribute('aria-label') ?? '') + ' ' + (x.getAttribute('title') ?? ''))].join(' ').replace(/\s+/g, ' ') })).catch(() => null)
    const s = await cell(addDays(N, 6)), d = await cell(one); t.shown('the manager\'s roster paints both as part of the day, with the time', [s, d].every(c => c?.a === 'part' && (timeWords('17:00').test(c.words) || /until 5 ?p/i.test(c.words))), `Sunday: ${s?.a} "${s?.words.slice(0, 50)}"; the date: ${d?.a} "${d?.words.slice(0, 50)}"`, 'part, 5 pm') })
  t.measured(`usual week ${a.n} taps, one-off ${b.n} taps; shown ${five2(sun?.words) && five2(o?.words) ? 'as stored' : 'wrongly'}`)
}
