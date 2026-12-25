// Bar 6 — shifts in my phone's calendar: on in 2 taps, each shift once, no pay or names, a moved shift moves and a removed one goes.
import { addDays, allShifts, editWeek, go, instantOf, must, page, PAGES, phone, publishAhead, reload, sel, taps } from '../lib.mjs'

export default async function (t) {
  const { db, key, me, others } = t; await publishAhead(t, 3)
  const w = await phone(t), p = w.p, tap = taps(); await go(w, PAGES.more); await tap.press((await must(p, 'calendar-on')).first())
  const link = (await must(p, 'calendar-add', {}, 8000)).first(), href = await link.getAttribute('href'); tap.n++ // the second tap opens the phone's own calendar
  const path = new URL(String(href).replace(/^webcal/, 'http')).pathname
  const read = async () => { const r = await fetch(t.BASE + path), x = (await r.text()).replace(/\r?\n[ \t]/g, ''); return { status: r.status, x, ev: [...x.matchAll(/BEGIN:VEVENT[\s\S]*?END:VEVENT/g)].map(m => ({ uid: /UID:(.+)/.exec(m[0])?.[1].trim(), start: /DTSTART[^:]*:(\S+)/.exec(m[0])?.[1], raw: m[0] })) } }
  const stampOf = s => { const d = instantOf(s.start_time); return [new Date(d).toISOString().replace(/[-:]|\.\d+/g, ''), s.start_time.replace(/[-:]/g, '')] }
  const mine = (await allShifts(db)).filter(s => s.staff_member_id === me.id && s.start_time.slice(0, 10) >= key.today), one = await read()
  t.stored('on in 2 taps', tap.n <= 2 && one.status === 200, `${tap.n} taps, the address answers ${one.status}`, '2 taps')
  const each = mine.filter(s => one.ev.filter(e => stampOf(s).includes(e.start)).length === 1).length
  t.stored('every published shift is there once', each === mine.length && new Set(one.ev.map(e => e.uid)).size === one.ev.length, `${each} of ${mine.length}, ${one.ev.length} events, ${new Set(one.ev.map(e => e.uid)).size} different ids`, 'all, once')
  const name = others.find(o => one.x.includes(o.last_name)), pay = /\$|cents|per hour|rate/i.test(one.x)
  t.stored('no pay and no other names', !name && !pay, name ? 'a colleague\'s name' : pay ? 'pay words' : 'none', 'none')
  const [a, b] = mine.filter(s => s.week > key.week_start), was = one.ev.find(e => stampOf(a).includes(e.start)), moved = { ...a, start_time: a.start_time.slice(0, 11) + '11:15:00' }, gone = one.ev.find(e => stampOf(b).includes(e.start))
  await editWeek(db, a.week, x => x.map(s => (s.id === a.id ? { ...s, start_time: moved.start_time } : s))); await editWeek(db, b.week, x => x.filter(s => s.id !== b.id))
  await t.sabotage('the moved shift is put back and the removed one with it', async () => { await editWeek(db, a.week, x => x.map(s => (s.id === a.id ? { ...s, start_time: a.start_time } : s))); await editWeek(db, b.week, x => [...x, b]) })
  const two = await read(), now = two.ev.find(e => e.uid === was?.uid)
  t.stored('a moved shift moves, under the same id', !!now && stampOf(moved).includes(now.start), now ? `now ${now.start}` : 'its id is gone', stampOf(moved)[0])
  t.stored('a removed shift goes', !!gone && !two.ev.some(e => e.uid === gone.uid), two.ev.some(e => e.uid === gone?.uid) ? 'still there' : 'gone', 'gone')
  await reload(t, w); t.shown('the page still says it is on', /shared with your calendar|calendar is on|in your calendar/i.test(await page(p)) && (await p.locator(sel('calendar-off')).count()) > 0, (await p.locator(sel('calendar-off')).count()) ? 'on, with a way to stop' : 'no way to stop it', 'on')
  t.measured(`${tap.n} taps; ${each} of ${mine.length} shifts; moved ${now && stampOf(moved).includes(now.start) ? 'yes' : 'no'}; removed ${two.ev.some(e => e.uid === gone?.uid) ? 'no' : 'yes'}`)
}
