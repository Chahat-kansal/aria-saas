// Bar 19 — one requests inbox: leave, availability, swaps, open shifts, each with the balance and who else is off. One tap to answer.
// The seed has 2 leave requests waiting. This check stores one request to take an open shift and one swap, in the shape the app already uses.
// There is no stored form of an availability request today, so that kind has no line here yet and stays red.
import { must, sel, openRoster, weekShifts, openShifts, addDays, person, venueYmd } from '../lib.mjs'

export default async function (t) {
  const { db, key } = t, W = key.week_start, next = addDays(W, 7), BIZ = t.staff[0].business_id, ines = person(t.staff, 'Ines'), pita = person(t.staff, 'Pita'), greta = person(t.staff, 'Greta')
  const open = (await openShifts(db)).sort((a, b) => b.start_time.localeCompare(a.start_time))[0], shifts = await weekShifts(db, W), ref = s => ({ shift_id: s.id, week_start: W, start: s.start_time, end: s.end_time, role: s.role ?? null, break_minutes: s.break_minutes })
  const mine = shifts.find(s => s.staff_member_id === pita.id && s.start_time.slice(0, 10) >= addDays(W, 5)), theirs = shifts.find(s => s.staff_member_id === greta.id && s.start_time.slice(0, 10) >= addDays(W, 5))
  const od = venueYmd(open.start_time, key.timezone), claim = { v: 1, kind: 'claim', shift: { shift_id: open.id, week_start: W, start: `${od}T10:00:00`, end: `${od}T16:00:00`, role: open.role ?? null }, peer: 'none', message: null }
  await db.put('shift_swaps', { business_id: BIZ, requester_id: ines.id, target_id: null, shift_date: od, status: 'pending', notes: JSON.stringify(claim), created_at: new Date().toISOString() })
  await db.put('shift_swaps', { business_id: BIZ, requester_id: pita.id, target_id: greta.id, shift_date: mine.start_time.slice(0, 10), status: 'pending', notes: JSON.stringify({ v: 1, kind: 'swap', shift: ref(mine), theirs: ref(theirs), peer: 'yes', message: null }), created_at: new Date().toISOString() })
  const waiting = (await db.rows('staff_leave', '&status=eq.pending')), swaps = await db.rows('shift_swaps', '&status=eq.pending')
  t.stored('waiting in stored data: 2 leave requests, 1 request for an open shift, 1 swap', waiting.length === 2 && swaps.length === 2, `${waiting.length} leave, ${swaps.length} shift requests`, '2 and 2')
  const w = await t.open(), p = w.p
  await openRoster(w, W)
  const bell = (await must(p, 'requests-open')).first(), said = Number(await bell.getAttribute('data-count'))
  await bell.click(); const box = (await must(p, 'requests-inbox')).first(); await p.waitForTimeout(800)
  const rows = async () => box.locator(sel('request-row')).evaluateAll(r => r.map(x => ({ kind: x.getAttribute('data-kind'), id: x.getAttribute('data-id'), staff: x.getAttribute('data-staff-id'), balance: x.querySelector('[data-testid="request-balance"]')?.getAttribute('data-days') ?? null, others: x.querySelector('[data-testid="request-others-off"]')?.getAttribute('data-count') ?? null, words: x.innerText.replace(/\s+/g, ' ') })))
  // ── one tap: approve the first leave request ──
  const leaveReq = waiting.find(l => l.leave_type === 'annual') ?? waiting[0], row = (await must(box, 'request-row', { id: leaveReq.id })).first()
  await (await must(row, 'request-approve')).first().click(); await p.waitForTimeout(2000) // the one tap
  await t.sabotage('the stored leave request is put back to waiting after it was answered', () => db.patch('staff_leave', `id=eq.${leaveReq.id}`, { status: 'pending', approved_at: null }))
  const now = (await db.rows('staff_leave', `&id=eq.${leaveReq.id}`))[0]
  t.stored('one tap approved the leave request in stored data', now.status === 'approved', `status: ${now.status}`, 'approved')
  await t.reload(w, async () => { await must(p, 'roster-grid', {}, 240000); await p.waitForTimeout(1500) })
  await (await must(p, 'requests-open')).first().click(); await must(p, 'requests-inbox'); await p.waitForTimeout(800); await t.shot(w, 'inbox')
  const left = await rows(), kinds = k => left.filter(r => r.kind === k).length
  t.shown('after a reload the answered request is gone and the other three are there, one inbox for all kinds', !left.some(r => r.id === leaveReq.id) && kinds('leave') === 1 && kinds('open-shift') === 1 && kinds('swap') === 1, `leave ${kinds('leave')}, open shift ${kinds('open-shift')}, swap ${kinds('swap')}, availability ${kinds('availability')}`, 'leave 1, open shift 1, swap 1')
  const lv = left.find(r => r.kind === 'leave'), off = lv ? (await db.rows('staff_leave', '&status=eq.approved')).filter(l => { const mineL = waiting.find(x => x.id === lv.id); return mineL && l.staff_id !== mineL.staff_id && l.start_date <= mineL.end_date && l.end_date >= mineL.start_date }).length : null
  t.shown('the leave request shows the person\'s balance and how many others are off on those days', !!lv && lv.balance !== null && !isNaN(Number(lv.balance)) && Number(lv.others) === off, lv ? `balance ${lv.balance ?? 'missing'}, others off ${lv.others ?? 'missing'} (stored: ${off})` : 'no leave request shown', `a balance, and ${off} others`)
  t.shown('the count on the button was the number waiting', said === 4, `${said}`, '4')
  t.todo('availability requests in the same inbox (nothing stores an availability request today, so there is nothing to show or judge)')
  t.measured(`inbox held ${left.length + 1} of 4 stored requests; one tap approved: ${now.status === 'approved' ? 'yes' : 'no'}; balance and others off shown: ${lv?.balance != null && lv?.others != null ? 'yes' : 'no'}`)
}
