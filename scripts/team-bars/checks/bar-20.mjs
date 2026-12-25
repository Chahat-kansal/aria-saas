// Bar 20 — who is in now: all 35 on one screen, minutes late shown, updating by itself.
// Uses the shifts rostered for right now. One person is clocked in on time, one 12 minutes late, the rest of those rostered are not in.
// Then one more is clocked in behind the screen's back, and the screen has 90 seconds to notice without a reload.
import { must, sel, weekShifts, venueYmd, venueHm, instantOf } from '../lib.mjs'

export default async function (t) {
  const { db, key } = t, now = Date.now(), today = key.today, BIZ = t.staff[0].business_id
  const dueNow = async () => (await weekShifts(db, key.week_start)).filter(s => s.start_time.slice(0, 10) === today).map(s => ({ ...s, at: instantOf(s.start_time, key.timezone), until: instantOf(s.end_time, key.timezone) })).filter(s => s.at < now - 20 * 60000 && s.until > now + 10 * 60000)
  let due = await dueNow()
  if (due.length < 4) {
    // Few are on at this hour, so four people not on today's roster are put on it from an hour ago (from midnight in the first hour of the day),
    // for five hours. Set-up only: the bar can then be judged at any hour. (It used to give up in the small hours: the check's own fault.)
    const row = (await db.rows('pos_rosters', `&week_start=eq.${key.week_start}`))[0], wall = ms => `${venueYmd(new Date(ms).toISOString(), key.timezone)}T${venueHm(new Date(ms).toISOString(), key.timezone)}:00`, five = Math.floor((now - 3600000) / 300000) * 300000, from = wall(five) < `${today}T00:00:00` ? `${today}T00:00:00` : wall(five)
    const to = wall(instantOf(from, key.timezone) + 5 * 3600000), busy = new Set(row.shifts.filter(s => s.start_time?.slice(0, 10) === today).map(s => s.staff_member_id)), four = t.staff.filter(s => !busy.has(s.id)).slice(-4)
    await db.patch('pos_rosters', `id=eq.${row.id}`, { shifts: [...row.shifts, ...four.map((s, i) => ({ id: 'now-' + i, staff_member_id: s.id, staff_name: `${s.first_name} ${s.last_name}`, staff_color: s.color, outlet_id: row.outlet_id, area_id: null, area_name: null, role: s.position, start_time: from, end_time: to, break_minutes: 0, hours: 5, cost_cents: 0, notes: null, ai_generated: false, confirmed_by_staff: true, status: 'published', told: `${from}|${to}` }))] })
    due = await dueNow()
  }
  if (due.length < 4) throw new Error(`only ${due.length} people are rostered at this moment (${venueHm(new Date(now).toISOString(), key.timezone)}); this bar cannot be judged in the first 20 minutes of the day`)
  const [onTime, late, absent, later] = due, clock = (s, plusMin) => db.put('pos_timesheets', { business_id: BIZ, staff_member_id: s.staff_member_id, staff_name: s.staff_name, clock_in: new Date(s.at + plusMin * 60000).toISOString(), clock_out: null, break_minutes: 0, status: 'active', approved: false, pay_rate_cents: 3000, updated_at: new Date().toISOString() })
  await clock(onTime, -2); await clock(late, 12)
  t.stored(`${due.length} people are rostered right now; one is clocked in on time and one 12 minutes late`, (await db.rows('pos_timesheets', '&status=eq.active')).filter(s => !s.clock_out && venueYmd(s.clock_in, key.timezone) === today).length === 2, '2 on the clock', '2')
  const w = await t.open(), p = w.p
  await w.go('/dashboard/staff'); await p.locator(`${sel('whos-in')}, main`).first().waitFor({ state: 'attached', timeout: 240000 }).catch(() => {})
  await must(p, 'whos-in', {}, 20000)
  await t.reload(w, async () => { await must(p, 'whos-in', {}, 240000); await p.waitForTimeout(2500) }); await t.shot(w, 'who-is-in')
  const rows = async () => p.locator(sel('whos-in-row')).evaluateAll(r => r.map(x => { const q = x.getBoundingClientRect(); return { id: x.getAttribute('data-staff-id'), state: x.getAttribute('data-state'), late: x.getAttribute('data-late-minutes'), seen: q.height > 0 && q.top >= 0 && q.bottom <= innerHeight && q.left >= 0 && q.right <= innerWidth, words: x.innerText.replace(/\s+/g, ' ') } }))
  const first = await rows(), of = (list, s) => list.find(r => r.id === s.staff_member_id)
  t.shown('all 35 people have a row', first.length === 35 && t.staff.every(s => first.some(r => r.id === s.id)), `${first.length} rows`, '35')
  t.shown(t.size === 'laptop' ? 'all 35 are in sight at once, with no scrolling' : 'all 35 are in one list on the phone (the page may scroll, nothing is on a second page)', t.size === 'laptop' ? first.filter(r => r.seen).length === 35 : first.length === 35, `${first.filter(r => r.seen).length} of ${first.length} in sight`, t.size === 'laptop' ? '35 in sight' : '35 in one list')
  const waited = Math.round((Date.now() - absent.at) / 60000)
  t.shown('the person who clocked in on time is in, with no minutes late', of(first, onTime)?.state === 'in' && !Number(of(first, onTime)?.late), `${of(first, onTime)?.state ?? 'no row'}`, 'in')
  t.shown('the person who clocked in 12 minutes late shows 12 minutes, in words', Number(of(first, late)?.late) === 12 && /12/.test(of(first, late)?.words ?? ''), `${of(first, late)?.state ?? 'no row'}, ${of(first, late)?.late ?? 'no'} minutes`, '12 minutes late')
  t.shown('a person rostered and not in shows how many minutes late they are so far', of(first, absent)?.state === 'not-in' && Math.abs(Number(of(first, absent)?.late) - waited) <= 2, `${of(first, absent)?.state ?? 'no row'}, ${of(first, absent)?.late ?? 'no'} minutes (really ${waited})`, `not in, about ${waited} minutes`)
  // ── by itself ──
  await clock(later, Math.round((Date.now() - later.at) / 60000)); const from = Date.now()
  const noticed = await p.waitForFunction(s => document.querySelector(s)?.getAttribute('data-state') === 'in' || document.querySelector(s)?.getAttribute('data-state') === 'late', sel('whos-in-row', { 'staff-id': later.staff_member_id }), { timeout: 90000, polling: 1000 }).then(() => Date.now() - from, () => null)
  await t.sabotage('the late person\'s stored clock record is deleted', async () => { for (const s of await db.rows('pos_timesheets', `&staff_member_id=eq.${late.staff_member_id}&status=eq.active`)) await db.del('pos_timesheets', `id=eq.${s.id}`) })
  t.stored('three people are on the clock in stored data at the end', (await db.rows('pos_timesheets', '&status=eq.active')).filter(s => !s.clock_out && venueYmd(s.clock_in, key.timezone) === today).length === 3, `${(await db.rows('pos_timesheets', '&status=eq.active')).filter(s => !s.clock_out && venueYmd(s.clock_in, key.timezone) === today).length}`, '3')
  t.shown('a clock-in made elsewhere shows up by itself within 90 seconds, with no reload', noticed !== null, noticed === null ? 'not within 90 seconds' : `after ${Math.round(noticed / 1000)} s`, '90 s or less')
  t.measured(`${first.length} rows, ${first.filter(r => r.seen).length} in sight; late minutes right: ${Number(of(first, late)?.late) === 12 ? 'yes' : 'no'}; updated by itself: ${noticed === null ? 'no' : 'in ' + Math.round(noticed / 1000) + ' s'}`)
}
