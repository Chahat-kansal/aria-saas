// Bar 11 — one button builds the week: no rule broken, everyone within 2 hours of agreed hours, nobody on leave rostered, every needed
// hour covered or shown as an open shift. Locked shifts untouched. One undo.
// Next week is empty in the seed apart from one locked shift this check stores first. Two people have approved leave in it.
import { must, sel, openRoster, saveDraft, seedDraft, weekShifts, openShifts, addDays, person, maybe, appFetch, venueYmd, venueHm, ms, drawnShifts } from '../lib.mjs'

export default async function (t) {
  // An ordinary week: the first of the two ahead with no public holiday in it, because on one the shop's opening is not known and nobody is put on.
  // (Next week alone was used, and it had two: agreed hours could not be met in it. The check's own fault.) Two people are given leave in it.
  const { db, key } = t, hols = (key.public_holidays_ahead ?? []).map(h => h.date), W = [7, 14].map(n => addDays(key.week_start, n)).find(w => !hols.some(d => d >= w && d <= addDays(w, 6))) ?? addDays(key.week_start, 14), zara = person(t.staff, 'Zara'), days = Array.from({ length: 7 }, (_, i) => addDays(W, i))
  for (const [who, a, b] of [['Nadia', 0, 2], ['Pita', 3, 3]]) { const x = person(t.staff, who); await db.put('staff_leave', { business_id: x.business_id, staff_id: x.id, staff_name: `${x.first_name} ${x.last_name}`, leave_type: 'annual', status: 'approved', start_date: addDays(W, a), end_date: addDays(W, b), days_taken: b - a + 1, created_at: new Date().toISOString() }) }
  const made = await seedDraft(db, key, W, [{ who: zara, day: W, start: '06:00', end: '12:00', brk: 30 }])
  { const r = (await db.rows('pos_rosters', `&week_start=eq.${W}`))[0]; await db.patch('pos_rosters', `id=eq.${r.id}`, { shifts: r.shifts.map(s => ({ ...s, locked: true })) }) }
  const lockedBefore = JSON.stringify((await weekShifts(db, W))[0]), leave = (await db.rows('staff_leave', '&status=eq.approved')).filter(l => l.start_date <= days[6] && l.end_date >= W)
  t.stored('before: one locked shift and nothing else in the week; approved leave is stored for it', (await weekShifts(db, W)).length === 1 && leave.length >= 2, `1 shift, ${leave.length} leave rows`, '1 shift, 2 or more leave rows')
  const w = await t.open(), p = w.p
  await openRoster(w, W, 'person')
  const at = Date.now(); await (await must(p, 'roster-auto-build')).first().click(); await maybe(p, 'roster-auto-confirm')
  await p.waitForFunction(s => document.querySelectorAll(s).length > 40, sel('shift-chip'), { timeout: 180000, polling: 500 }).catch(() => {})
  const took = Date.now() - at; await p.waitForTimeout(1000); const drawn = await drawnShifts(p)
  // One undo takes the whole build back; redo brings it again, and that is what is saved. If there is nothing to undo, that is a red line of its
  // own and the rest of the bar is still judged. (It used to wait a minute for a button that was off and then stop: the check's own fault.)
  await p.locator(sel('roster-save-state')).first().waitFor({ state: 'attached' }); await p.waitForTimeout(1500)
  const undo = (await must(p, 'roster-undo')).first(), canUndo = await undo.isEnabled(); let back = null
  // The build's open shifts are kept on the server, so they go and come back a moment after the shifts do: 20 seconds for each. (They were counted
  // after 1.5 seconds, while the last of 66 were still going: the check's own fault.)
  const chips = () => drawnShifts(p), settles = async want => { const end = Date.now() + 20000; let n = await chips(); while (!want(n) && Date.now() < end) { await p.waitForTimeout(400); n = await chips() } return n }
  await p.waitForTimeout(4000); const chipsBuilt = await chips()
  if (canUndo) { await undo.click(); back = await settles(n => n === 1); await (await must(p, 'roster-redo')).first().click(); await settles(n => n >= chipsBuilt) }
  await saveDraft(p)
  await t.sabotage('a shift on a day of approved leave is added to the stored week after it was built', async () => { const r = (await db.rows('pos_rosters', `&week_start=eq.${W}`))[0], who = t.staff.find(s => s.id === leave[0].staff_id), d = [leave[0].start_date, W].sort().pop(); await db.patch('pos_rosters', `id=eq.${r.id}`, { shifts: [...r.shifts, { ...r.shifts[0], id: 'broken-1', locked: false, staff_member_id: who.id, staff_name: who.first_name, start_time: `${d}T09:00:00`, end_time: `${d}T13:00:00` }] }) })
  const built = await weekShifts(db, W), open = (await openShifts(db)).filter(o => days.includes(venueYmd(o.start_time, key.timezone)))
  t.stored('one press built a week', built.length > 40, `${built.length} shifts stored, ${open.length} open shifts, in ${ms(took)}`, 'more than 40 shifts')
  // no rule broken: the app's own roster check, asked about the stored week
  const check = await appFetch(p, 'POST', '/api/staff/roster/check', { week_start: W, shifts: built }), broken = (check.body.breaches ?? []).filter(b => b.level === 'breach')
  t.stored('the roster check finds no rule broken in it', check.status === 200 && broken.length === 0, check.status === 200 ? `${broken.length} broken${broken[0] ? ': ' + String(broken[0].text).slice(0, 90) : ''}` : `the check answered ${check.status}`, '0')
  const hours = id => +built.filter(s => s.staff_member_id === id).reduce((n, s) => n + Number(s.hours), 0).toFixed(2)
  const onLeave = built.filter(s => leave.some(l => l.staff_id === s.staff_member_id && s.start_time.slice(0, 10) >= l.start_date && s.start_time.slice(0, 10) <= l.end_date))
  t.stored('nobody is rostered on a day of approved leave', onLeave.length === 0, `${onLeave.length} shifts on leave days`, '0')
  const was = JSON.parse(lockedBefore), now = built.find(s => s.id === made[0].id), moved = now ? ['staff_member_id', 'start_time', 'end_time', 'break_minutes', 'area_id', 'role', 'locked'].filter(k => JSON.stringify(now[k] ?? null) !== JSON.stringify(was[k] ?? null)) : ['the shift is gone']
  t.stored('the locked shift is untouched: same person, day, times, break, area and job, still locked', !moved.length, moved.length ? 'changed: ' + moved.map(k => `${k} ${JSON.stringify(was[k])} to ${JSON.stringify(now?.[k])}`).join('; ') : 'untouched', 'untouched')
  await t.reload(w, async () => { await must(p, 'roster-grid', {}, 240000); await p.waitForTimeout(2500) })
  await t.shot(w, 'built-week')
  t.shown('after a reload the built week is on the screen', (await drawnShifts(p)) === built.length + open.length, `${await drawnShifts(p)} shifts, counting the numbers on the "+N" buttons`, `${built.length + open.length}`)
  // Open shifts that do not fit a day are behind a "+N" button. One is opened: every open shift stored for that day has to be in its list, with its times.
  const plus = p.locator(sel('roster-open-more')), inRow = open.length > 0 && (await plus.count()) > 0
  if (inRow) {
    const day = await plus.first().getAttribute('data-day'), hidden = Number(await plus.first().getAttribute('data-count')), due = open.filter(o => venueYmd(o.start_time, key.timezone) === day).map(o => o.id).sort()
    await plus.first().click(); const box = (await must(p, 'roster-open-list', { day })).first(), rows = await box.locator('[data-shift-id]').evaluateAll(r => r.map(x => [x.getAttribute('data-shift-id'), x.innerText]))
    await t.shot(w, 'open-list'); const chipsOfDay = await p.locator(sel('roster-open-row')).first().locator(sel('shift-chip', { day })).count()
    t.shown('one "+N" opened: its list holds every open shift stored for that day, with times', JSON.stringify(rows.map(r => r[0]).sort()) === JSON.stringify(due) && rows.every(r => /\d/.test(r[1])) && hidden + chipsOfDay === due.length, `${day}: ${rows.length} in the list, ${due.length} stored; the row says ${chipsOfDay} and +${hidden}`, 'the same shifts')
    await p.keyboard.press('Escape'); await p.waitForTimeout(400); if (await p.locator(sel('roster-open-list')).count()) await t.reload(w, async () => { await must(p, 'roster-grid', {}, 240000); await p.waitForTimeout(2500) })
  }
  // The founder's rule: someone whose certificate has run out is left off, and named. So a person is excused from the agreed hours only when both are
  // true: the stored certificate has run out, and the screen names them as left off with that reason. Left off in silence is red on both lines.
  const out = (await db.rows('staff_documents')).filter(d => d.expiry_date && d.expiry_date < W).map(d => d.staff_id), kept = t.staff.filter(s => out.includes(s.id)); let told = []
  if (kept.length) {
    await p.locator(sel('roster-drawer')).getByRole('button', { name: 'Aria', exact: true }).first().click({ timeout: 3000 }).catch(async () => { await (await must(p, 'roster-drawer-tab', { tab: 'shape' })).first().click(); await p.locator(sel('roster-drawer')).getByRole('button', { name: 'Aria', exact: true }).first().click() })
    await p.getByRole('button', { name: 'See why' }).first().click({ timeout: 8000 }).catch(() => {}); await p.waitForTimeout(500)
    const said = (await p.locator(sel('roster-drawer')).first().innerText()).replace(/\s+/g, ' ')
    told = kept.filter(s => new RegExp(`${s.first_name} ${s.last_name}[^.]*left off[^.]*:[^.]*(ran|runs) out`, 'i').test(said))
    await t.shot(w, 'left-off')
    t.shown('anyone whose certificate has run out is left off, and named on the screen with that reason', kept.every(s => hours(s.id) === 0) && told.length === kept.length, `${kept.map(s => `${s.first_name}: ${hours(s.id)} h, ${told.includes(s) ? 'named, with the reason' : 'not named'}`).join('; ')}`, '0 hours, and named with the reason')
  }
  const agreed = t.staff.filter(s => s.custom_fields?.hr?.week_hours && !told.includes(s) && !leave.some(l => l.staff_id === s.id)), far = agreed.filter(s => Math.abs(hours(s.id) - s.custom_fields.hr.week_hours) > 2)
  t.stored('everyone with agreed hours (no leave that week, not named as left off for a certificate) is within 2 hours of them', far.length === 0, far.length ? `${far.length} of ${agreed.length} are not: ${far.slice(0, 3).map(s => `${s.first_name} ${hours(s.id)} of ${s.custom_fields.hr.week_hours}`).join(', ')}` : `all ${agreed.length}`, 'all of them')
  // every needed hour covered, or shown as an open shift
  await (await must(p, 'roster-drawer-tab', { tab: 'shape' })).first().click(); await p.waitForTimeout(800)
  const shape = await (await must(p, 'roster-shape-hour', { area: 'all' })).evaluateAll(c => c.map(x => ({ day: x.getAttribute('data-day'), hour: +x.getAttribute('data-hour'), needed: x.getAttribute('data-needed'), rostered: Number(x.getAttribute('data-rostered')) })))
  const openAt = (d, h) => open.filter(o => venueYmd(o.start_time, key.timezone) === d && +venueHm(o.start_time, key.timezone).slice(0, 2) <= h && +venueHm(o.end_time, key.timezone).slice(0, 2) > h).length
  const known = shape.filter(c => c.needed !== null && c.needed !== 'unknown' && !isNaN(Number(c.needed))), short = known.filter(c => c.rostered + openAt(c.day, c.hour) < Number(c.needed))
  t.shown('every needed hour is covered or has an open shift', known.length >= 7 * 10 && short.length === 0, `${known.length} hours with a known need, ${short.length} short${short[0] ? ` (first: ${short[0].day} ${short[0].hour}:00 needs ${short[0].needed}, has ${short[0].rostered})` : ''}`, 'needs known for the week, 0 short')
  t.stored('one undo took the whole build back, leaving only the locked shift', back === 1, canUndo ? `${back} shifts on screen after one undo (${drawn} were drawn)` : 'Undo is switched off straight after the build: the build is saved as it lands and nothing can be taken back', '1')
  t.measured(`${built.length} shifts built in ${ms(took)}; rules broken ${broken.length}; outside 2 h of agreed ${far.length}; on leave ${onLeave.length}; hours short ${short.length}`)
}
