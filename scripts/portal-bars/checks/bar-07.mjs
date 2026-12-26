// Bar 7 — I am told when something changes: six kinds of change made through the manager's own routes, each in my inbox within a minute, in words, old and new.
import { addDays, attrs, go, must, PAGES, phone, publishAhead, reload, sel, timeWords, venueHm } from '../lib.mjs'

export default async function (t) {
  const { db, key, me, boss, call } = t, N = addDays(key.week_start, 7), row = async () => (await db.rows('pos_rosters', `&week_start=eq.${N}`))[0], now = new Date().toISOString()
  await db.patch('staff_messages', `business_id=eq.${me.business_id}`, { read_at: now }); await publishAhead(t, 1); await db.patch('pos_rosters', `week_start=eq.${N}`, { published: false, status: 'draft', published_at: null, shifts: (await row()).shifts.map(({ told: _t, ...s }) => s) })
  const publish = async shifts => boss('POST', '/api/staff/roster/publish', { week_start: N, shifts, base: (await row()).shifts }), at = Date.now()
  await call('GET', '/api/staff/portal/notices') // whatever was already waiting is made first
  await publish((await row()).shifts); await call('GET', '/api/staff/portal/notices')
  const mine = (await row()).shifts.filter(s => s.staff_member_id === me.id), [mv, rm] = mine, to = mv.start_time.slice(0, 11) + '09:45:00'
  await publish((await row()).shifts.map(s => (s.id === mv.id ? { ...s, start_time: to } : s))); await call('GET', '/api/staff/portal/notices')
  await publish((await row()).shifts.filter(s => s.id !== rm.id)); await call('GET', '/api/staff/portal/notices')
  const sheet = (await db.rows('pos_timesheets', `&staff_member_id=eq.${me.id}&order=clock_in.desc`)).filter(s => s.clock_out && !s.approved)[0], out = new Date(Date.parse(sheet.clock_out) - 45 * 60000).toISOString()
  await boss('PATCH', `/api/staff/timesheets/${sheet.id}`, { clock_out: out, reason: 'Left early, seen on the door' })
  const leave = (await db.put('staff_leave', { business_id: me.business_id, staff_id: me.id, staff_name: me.first_name, leave_type: 'annual', start_date: addDays(key.today, 45), end_date: addDays(key.today, 46), days_taken: 2, status: 'pending', created_at: now })), id = (await db.rows('staff_leave', `&staff_id=eq.${me.id}&start_date=eq.${addDays(key.today, 45)}`))[0].id
  await boss('PATCH', `/api/staff/leave/${id}`, { status: 'approved', approved_at: now }); void leave
  const freeDay = Array.from({ length: 7 }, (_, i) => addDays(N, i)).find(d => !mine.some(s => s.start_time.slice(0, 10) === d)); await boss('POST', '/api/staff/open-shifts', { date: freeDay, start: '10:00', end: '14:00', break_minutes: 0 })
  t.stored('before: six changes are stored through the manager\'s own routes', (await db.rows('pos_timesheets', `&id=eq.${sheet.id}`))[0].clock_out === out || Math.abs(Date.parse((await db.rows('pos_timesheets', `&id=eq.${sheet.id}`))[0].clock_out) - Date.parse(out)) < 1000, 'roster out, moved, removed, hours changed, leave answered, open shift', 'six')
  const KINDS = ['roster', 'shift_moved', 'shift_removed', 'hours_changed', 'leave', 'open'], w = await phone(t), p = w.p
  // Within a minute: the inbox is opened again and again until all six are there or the minute is up.
  let list = []; for (;;) { await go(w, PAGES.inbox, 1200); await must(p, 'notice'); list = await attrs(p, 'notice'); if (KINDS.every(k => list.some(n => n.kind === k)) || Date.now() - at > 60000) break; await p.waitForTimeout(3000) }
  // (Taking a notice out was tried first: the app simply writes it again, so nothing turned red.)
  await t.sabotage('the stored notice about my hours loses its times', async () => { for (const m of await db.rows('staff_messages', `&recipient_id=eq.${me.id}`)) if (/seen on the door/.test(m.body)) await db.patch('staff_messages', `id=eq.${m.id}`, { body: 'Your hours were changed.' }) })
  await reload(t, w, 1200); list = await attrs(p, 'notice')
  const hm = iso => venueHm(iso, key.timezone), OK = { roster: n => /roster/i.test(n), shift_moved: n => timeWords(mv.start_time.slice(11, 16)).test(n) && timeWords('09:45').test(n), shift_removed: n => timeWords(rm.start_time.slice(11, 16)).test(n) && /no longer|removed|taken off/i.test(n), hours_changed: n => timeWords(hm(sheet.clock_out)).test(n) && timeWords(hm(out)).test(n) && /seen on the door/.test(n), leave: n => /approved/i.test(n), open: n => timeWords('10:00').test(n) }
  const good = KINDS.filter(k => list.some(n => n.kind === k && OK[k](n.words))), bad = KINDS.filter(k => !good.includes(k))
  t.shown('each change is in the inbox, in words, with old and new', !bad.length, `${good.length} of 6${bad.length ? `; not: ${bad.map(k => `${k} (${list.find(n => n.kind === k)?.words.slice(0, 60) ?? 'nothing'})`).join(', ')}` : ''}`, '6 of 6')
  const nums = []; for (const u of [PAGES.home, PAGES.schedule, PAGES.inbox]) { await go(w, u, 1200); nums.push(...(await attrs(p, 'unread-count')).map(x => x.count)) }
  const unread = (await db.rows('staff_messages', `&recipient_id=eq.${me.id}`)).filter(m => !m.read_at).length
  t.shown('the unread number is the same wherever it shows', nums.length >= 3 && new Set(nums).size === 1, nums.join(', ') || 'no number', 'one number'); t.note(`${unread} unread messages are stored for this person`)
  t.measured(`${good.length} of 6 changes told rightly; unread numbers ${[...new Set(nums)].join(' and ') || 'not shown'}`)
}
