// Bar 4 — Home answers "when do I work next?" without scrolling, right in five cases. The last two must use different words.
import { addDays, editWeek, go, must, PAGES, phone, publishAhead, reload, saysSpan, sel, told, venueHm } from '../lib.mjs'

export default async function (t) {
  const { db, key, me } = t, today = key.today, sunday = addDays(key.week_start, 6), w = await phone(t), p = w.p, seen = {}, wrong = []
  const base = (await db.rows('pos_rosters', `&week_start=eq.${key.week_start}`))[0], tmpl = base.shifts.find(s => s.staff_member_id === me.id)
  const rosters = async f => { for (const r of await db.rows('pos_rosters')) await db.patch('pos_rosters', `id=eq.${r.id}`, f(r)) }
  // One shift of mine, with a break, an area, and two others on at the same time.
  const at = (day, from, to, id) => { const end = to <= from ? addDays(day, 1) : day; return { ...tmpl, id, start_time: `${day}T${from}:00`, end_time: `${end}T${to}:00`, break_minutes: 30, break_at: null, parts: undefined, moved_from: null, declined_at: null, told: `${day}T${from}|${end}T${to}` } }
  const with2 = s => t.others.slice(1, 3).map((o, i) => ({ ...s, id: `${s.id}-m${i}`, staff_member_id: o.id, staff_name: `${o.first_name} ${o.last_name}`, role: o.position }))
  const together = async s => (await db.rows('pos_rosters')).filter(r => r.published).flatMap(r => r.shifts).filter(o => o?.start_time && o.staff_member_id !== me.id && !o.absent && !o.declined_at && o.start_time < s.end_time && o.end_time > s.start_time).map(o => t.others.find(x => x.id === o.staff_member_id)?.first_name)
  const clear = () => rosters(r => ({ shifts: r.shifts.filter(s => !(s.start_time?.slice(0, 10) >= today && (s.staff_member_id === me.id || t.others.slice(1, 3).some(o => o.id === s.staff_member_id)))) }))
  const add = async (week, s) => { const { id: _i, ...rest } = base, there = (await db.rows('pos_rosters', `&week_start=eq.${week}`))[0]; if (there) await editWeek(db, week, x => [...x, s, ...with2(s)]); else await db.put('pos_rosters', { ...rest, week_start: week, published: true, status: 'published', shifts: [s, ...with2(s)] }) }
  // Starts in 2 hours from now (or the last start that still falls today).
  const h = +venueHm(new Date().toISOString(), key.timezone).slice(0, 2), start = `${String(Math.min(23, h + 2)).padStart(2, '0')}:30`, stop = `${String((Math.min(23, h + 2) + 6) % 24).padStart(2, '0')}:30`
  const CASES = [
    ['today', async () => { await clear(); const s = at(today, start, stop, 'c-today'); await add(key.week_start, s); return s }],
    ['this-week', async () => { if (today === sunday) return null; await clear(); const s = at(sunday, '09:00', '15:00', 'c-week'); await add(key.week_start, s); return s }],
    ['later', async () => { await clear(); const d = addDays(key.week_start, 9), s = at(d, '07:00', '13:00', 'c-later'); await add(addDays(key.week_start, 7), s); return s }],
    ['week-done', async () => { await clear(); await rosters(r => (r.week_start > key.week_start ? { published: false } : {})); return 'none' }],
    ['never', async () => { await rosters(r => ({ shifts: r.shifts.filter(s => s.staff_member_id !== me.id) })); return 'none' }],
  ]
  for (const [name, set] of CASES) {
    const s = await set(); if (!s) { t.note(`"${name}" cannot be judged today: it is Sunday, the last day of the week`); continue }
    if (name === 'later') await t.sabotage('the stored shift is moved to another time after the right answer was noted', () => editWeek(db, addDays(key.week_start, 7), x => x.map(q => (q.staff_member_id === me.id ? { ...q, start_time: q.start_time.replace('T07', 'T10') } : q))))
    await p.evaluate(() => { try { sessionStorage.clear() } catch { /* */ } }).catch(() => {}); await go(w, PAGES.home); await reload(t, w, 900)
    const c = (await must(p, 'next-shift')).first(), d = await c.evaluate(e => ({ ...e.dataset })), words = await told(c), q = await c.boundingBox(), nav = await p.locator('nav.staff-tabs').boundingBox().catch(() => null), miss = []
    seen[name] = words
    if (d.case !== name) miss.push(`says it is "${d.case}"`)
    if (!q || q.y < 0 || q.y + q.height > (nav?.y ?? 832)) miss.push(`not wholly in sight (${q ? Math.round(q.y) + ' to ' + Math.round(q.y + q.height) : 'not drawn'})`)
    if (s !== 'none') {
      const day = s.start_time.slice(0, 10), dow = new Date(day + 'T12:00:00Z').toLocaleDateString('en-AU', { weekday: 'short', timeZone: 'UTC' })
      if (d.day !== day || d.start !== s.start_time.slice(11, 16) || d.end !== s.end_time.slice(11, 16)) miss.push(`shows ${d.day} ${d.start} to ${d.end}`)
      if (!(name === 'today' ? /today/i : new RegExp(`${dow}|tomorrow`, 'i')).test(words)) miss.push('no day'); if (!saysSpan(words, s.start_time.slice(11, 16), s.end_time.slice(11, 16))) miss.push(`no ${s.start_time.slice(11, 16)} to ${s.end_time.slice(11, 16)}`)
      if (!words.includes(s.area_name)) miss.push('no area'); if (!/30 ?min/i.test(words)) miss.push('no break'); const on = await together(s), more = Number(/and (\d+) more/.exec(words)?.[1] ?? 0), named = [...new Set(on)].filter(n => new RegExp(`\\b${n}\\b`).test(words)).length
      // All by name, or the first few and how many more: together they have to be everyone who is on with me.
      if (!(named + more === new Set(on).size && named >= Math.min(5, new Set(on).size))) miss.push(`not who is on (${named} named and ${more} more, of ${new Set(on).size})`)
    }
    if (miss.length) wrong.push(`${name}: ${miss.join(', ')}`)
  }
  t.stored('before: five cases were stored one after the other', Object.keys(seen).length >= 4, Object.keys(seen).join(', '), 'five (four on a Sunday)')
  t.shown('Home answers each case rightly without scrolling', wrong.length === 0, wrong.length ? wrong.join('; ') : `${Object.keys(seen).length} cases`, 'day, start, finish, area, break and who is on')
  t.shown('"week finished" and "never rostered" use different words', !!seen['week-done'] && !!seen.never && seen['week-done'] !== seen.never, `"${(seen['week-done'] ?? '').slice(0, 90)}" and "${(seen.never ?? '').slice(0, 90)}"`, 'different')
  t.measured(`${Object.keys(seen).length - wrong.length} of ${Object.keys(seen).length} cases right`)
}
