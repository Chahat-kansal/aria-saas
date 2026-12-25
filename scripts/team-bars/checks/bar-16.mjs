// Bar 16 — staff see their shifts and hours on their phone, in words.
// The person with a staff login, this week (published in the seed). Read from their own pages; no new names are needed for this bar.
import { weekShifts, bodyText, timeWords } from '../lib.mjs'

export default async function (t) {
  const { db, key } = t, W = key.week_start, me = (await db.rows('staff_members', '&portal_enabled=eq.true'))[0]
  const mine = (await weekShifts(db, W)).filter(s => s.staff_member_id === me.id), hours = +mine.reduce((n, s) => n + Number(s.hours), 0).toFixed(1)
  t.stored('the person has 5 published shifts this week, 38 hours', mine.length === 5 && hours === 38, `${mine.length} shifts, ${hours} h`, '5 shifts, 38 h')
  await t.sabotage("the person's stored shifts from today on are taken away after the expected list was read", async () => { const r = (await db.rows('pos_rosters', `&week_start=eq.${W}`))[0]; await db.patch('pos_rosters', `id=eq.${r.id}`, { shifts: r.shifts.filter(s => !(s.staff_member_id === me.id && s.start_time.slice(0, 10) >= key.today)) }) })
  const w = await t.open(), p = w.p
  await w.go('/staff/portal/schedule'); await p.getByText(/shift|roster/i).first().waitFor({ timeout: 240000 }).catch(() => {}); await p.waitForTimeout(3000)
  await t.reload(w, async () => { await p.waitForTimeout(6000) }); await t.shot(w, 'my-shifts')
  const text = await bodyText(p)
  // The page lists what is still to come. Each of this week's shifts from today on must be there with its day and both times in words;
  // "Today" and "Tomorrow" count as the day. Shifts already worked are not asked for here.
  const coming = mine.filter(s => s.start_time.slice(0, 10) >= key.today), add = (d, n) => new Date(Date.parse(d + 'T12:00:00Z') + n * 86400000).toISOString().slice(0, 10)
  const seen = coming.filter(s => { const day = s.start_time.slice(0, 10), d = new Date(day + 'T12:00:00Z'), wd = d.toLocaleDateString('en-AU', { weekday: 'short', timeZone: 'UTC' }), names = [`${wd}[a-z]*,? ${d.getUTCDate()}\\b`, ...(day === key.today ? ['Today'] : []), ...(day === add(key.today, 1) ? ['Tomorrow'] : [])]
    return names.some(n => { const near = new RegExp(`${n}[^]{0,160}`, 'i').exec(text)?.[0] ?? ''; return timeWords(s.start_time.slice(11, 16)).test(near) && timeWords(s.end_time.slice(11, 16)).test(near) }) })
  t.shown(`each of this week's shifts still to come (${coming.length}) is listed with its day, start and finish in words`, coming.length > 0 && seen.length === coming.length, coming.length ? `${seen.length} of ${coming.length}${seen.length < coming.length ? `; the page starts "${text.slice(0, 140)}"` : ''}` : 'no shift of theirs is still to come this week, so this could not be judged', 'all of them')
  const said = (text.match(/Week of[^]{0,40}?(\d+h(?: \d+m)?|[\d.]+ ?(?:h\b|hours|hrs))/i) ?? [])[1] ?? null, weekSaid = new RegExp(`\\b${hours}(\\.0)?\\s?(h\\b|hours|hrs)`, 'i').test(text)
  t.shown("the week's rostered hours are said in words", weekSaid, weekSaid ? `${hours} hours is on the page` : `${hours} hours is not on the page${said ? `; the week heading says ${said}` : ''}`, `${hours} hours`)
  const wide = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth)
  t.shown('the page fits the screen sideways', wide <= 1, `${wide}px wider than the screen`, '0')
  t.measured(`${seen.length} of ${coming.length} coming shifts in words; the week's ${hours} hours shown: ${weekSaid ? 'yes' : 'no'}${said && !weekSaid ? ` (it says ${said})` : ''}`)
}
