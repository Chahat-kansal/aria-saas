// Bar 16 — staff see their shifts and hours on their phone, in words.
// The person with a staff login, this week (published in the seed). Read from their own pages; no new names are needed for this bar.
import { weekShifts, bodyText, timeWords } from '../lib.mjs'

export default async function (t) {
  const { db, key } = t, W = key.week_start, me = (await db.rows('staff_members', '&portal_enabled=eq.true'))[0]
  const mine = (await weekShifts(db, W)).filter(s => s.staff_member_id === me.id), hours = +mine.reduce((n, s) => n + Number(s.hours), 0).toFixed(1)
  t.stored('the person has 5 published shifts this week, 38 hours', mine.length === 5 && hours === 38, `${mine.length} shifts, ${hours} h`, '5 shifts, 38 h')
  await t.sabotage("the person's stored Thursday and Friday shifts are taken away after the expected list was read", async () => { const r = (await db.rows('pos_rosters', `&week_start=eq.${W}`))[0]; await db.patch('pos_rosters', `id=eq.${r.id}`, { shifts: r.shifts.filter(s => !(s.staff_member_id === me.id && s.start_time.slice(0, 10) >= mine[3].start_time.slice(0, 10))) }) })
  const w = await t.open(), p = w.p
  await w.go('/staff/portal/schedule'); await p.getByText(/shift|roster/i).first().waitFor({ timeout: 240000 }).catch(() => {}); await p.waitForTimeout(3000)
  await t.reload(w, async () => { await p.waitForTimeout(6000) }); await t.shot(w, 'my-shifts')
  const text = await bodyText(p)
  // Each shift: the day, by name and date, and both times in words. The weekday name and the day of the month must be close together.
  const seen = mine.filter(s => { const d = new Date(s.start_time.slice(0, 10) + 'T12:00:00Z'), wd = d.toLocaleDateString('en-AU', { weekday: 'short', timeZone: 'UTC' }), near = new RegExp(`${wd}[a-z]*,? ${d.getUTCDate()}\\b[^]{0,160}`, 'i').exec(text)?.[0] ?? ''; return timeWords(s.start_time.slice(11, 16)).test(near) && timeWords(s.end_time.slice(11, 16)).test(near) })
  t.shown('each of the 5 shifts is listed with its day, start and finish in words', seen.length === 5, `${seen.length} of 5${seen.length < 5 ? `; the page starts "${text.slice(0, 140)}"` : ''}`, '5 of 5')
  t.shown('the hours for the week are said in words', new RegExp(`\\b${hours}(\\.0)?\\s?(h\\b|hours|hrs)`, 'i').test(text), new RegExp(`\\b${hours}(\\.0)?\\s?(h\\b|hours|hrs)`, 'i').test(text) ? `${hours} hours is on the page` : `${hours} hours is not on the page`, `${hours} hours`)
  const wide = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth)
  t.shown('the page fits the screen sideways', wide <= 1, `${wide}px wider than the screen`, '0')
  t.measured(`${seen.length} of 5 shifts in words; week's hours shown: ${new RegExp(`\\b${hours}(\\.0)?\\s?(h\\b|hours|hrs)`, 'i').test(text) ? 'yes' : 'no'}`)
}
