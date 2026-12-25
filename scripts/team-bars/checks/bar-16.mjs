// Bar 16 — staff see their shifts and hours on their phone, in words.
// The person with a staff login. Next week is published first (this week's shifts, seven days on), so there is always a whole week still to come
// whatever day the check runs. (It judged this week only, and on a Saturday nothing of theirs was left to look at: the check's own fault.)
// This week's own hours are judged too, on their own line. Read from the person's own pages; no new names are needed for this bar.
import { weekShifts, bodyText, timeWords, addDays } from '../lib.mjs'

export default async function (t) {
  const { db, key } = t, W = key.week_start, N = addDays(W, 7), me = (await db.rows('staff_members', '&portal_enabled=eq.true'))[0], sum = l => +l.reduce((n, s) => n + Number(s.hours), 0).toFixed(1)
  const row = (await db.rows('pos_rosters', `&week_start=eq.${W}`))[0], on = x => addDays(x.slice(0, 10), 7) + x.slice(10), { id: _i, ...rest } = row
  await db.put('pos_rosters', { ...rest, week_start: N, shifts: row.shifts.filter(s => s.start_time).map(s => ({ ...s, id: s.id + '-next', start_time: on(s.start_time), end_time: on(s.end_time), told: `${on(s.start_time)}|${on(s.end_time)}` })) })
  const now = (await weekShifts(db, W)).filter(s => s.staff_member_id === me.id), mine = (await weekShifts(db, N)).filter(s => s.staff_member_id === me.id)
  t.stored('the person has 5 published shifts, 38 hours, this week and next', mine.length === 5 && sum(mine) === 38 && now.length === 5 && sum(now) === 38, `this week ${now.length} shifts, ${sum(now)} h; next week ${mine.length} shifts, ${sum(mine)} h`, '5 shifts, 38 h each')
  await t.sabotage("two of the person's stored shifts next week are taken away after the expected list was read", async () => { const r = (await db.rows('pos_rosters', `&week_start=eq.${N}`))[0], gone = mine.slice(3).map(s => s.id); await db.patch('pos_rosters', `id=eq.${r.id}`, { shifts: r.shifts.filter(s => !gone.includes(s.id)) }) })
  const w = await t.open(), p = w.p
  await w.go('/staff/portal/schedule'); await p.getByText(/Week of/).first().waitFor({ timeout: 60000 }).catch(() => {})
  await t.reload(w, async () => { await p.getByText(/Week of/).first().waitFor({ timeout: 60000 }).catch(() => {}); await p.waitForTimeout(2000) }); await t.shot(w, 'my-shifts')
  const text = await bodyText(p), today = key.today, tomorrow = addDays(today, 1)
  // Each shift: its day, by name and date (or Today, Tomorrow), and both times in words, close together.
  const seen = mine.filter(s => { const day = s.start_time.slice(0, 10), d = new Date(day + 'T12:00:00Z'), wd = d.toLocaleDateString('en-AU', { weekday: 'short', timeZone: 'UTC' }), names = [`${wd}[a-z]*,? ${d.getUTCDate()}\\b`, ...(day === tomorrow ? ['Tomorrow'] : [])]
    return names.some(n => { const near = new RegExp(`${n}[^]{0,160}`, 'i').exec(text)?.[0] ?? ''; return timeWords(s.start_time.slice(11, 16)).test(near) && timeWords(s.end_time.slice(11, 16)).test(near) }) })
  t.shown("each of next week's 5 shifts is listed with its day, start and finish in words", seen.length === 5, `${seen.length} of 5${seen.length < 5 ? `; the page starts "${text.slice(0, 200)}"` : ''}`, '5 of 5')
  /** The hours said beside "Week of …": "38h", "7h 36m", "38 hours". null = that week or its hours are not on the page. */
  const heading = week => { const m = new RegExp(`Week of ${+week.slice(8)} [A-Za-z]+[^]{0,20}?(\\d+(?:\\.\\d+)?) ?h(?:ours?|rs?)?\\b(?: ?(\\d+) ?m)?`, 'i').exec(text); return m ? +(Number(m[1]) + Number(m[2] ?? 0) / 60).toFixed(2) : null }
  const h1 = heading(N), h0 = heading(W)
  t.shown("next week's rostered hours are said in words", h1 === 38, h1 === null ? 'no hours beside that week' : `${h1} hours`, '38 hours')
  t.shown("this week's rostered hours are said in words, once part of the week is over", h0 === 38, h0 === null ? 'this week and its hours are not on the page once its last shift has started' : `it says ${h0} hours: only the shifts still to come are counted`, '38 hours')
  const wide = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth)
  t.shown('the page fits the screen sideways', wide <= 1, `${wide}px wider than the screen`, '0')
  t.measured(`${seen.length} of 5 coming shifts in words; next week says ${h1 ?? 'no'} hours, this week ${h0 ?? 'no'} hours (each is 38)`)
}
