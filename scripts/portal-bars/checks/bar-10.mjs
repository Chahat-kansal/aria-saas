// Bar 10 — I can't work it: 2 taps to say why, or offer or swap. Five colleagues are given a reason not to be listed; one is free and right for it.
import { addDays, attrs, editWeek, go, has, must, PAGES, phone, publishAhead, reload, sel, taps, told } from '../lib.mjs'

export default async function (t) {
  const { db, key, me, as, boss } = t, N = addDays(key.week_start, 7), tue = addDays(N, 1), at = (d, a, b) => ({ start_time: `${d}T${a}:00`, end_time: `${d}T${b}:00` }); await publishAhead(t, 1)
  const area = (await db.rows('staff_areas')).find(a => a.name.startsWith('Checkouts')), skill = (await db.rows('staff_skills'))[0], who = n => t.others.find(o => o.first_name === n), P = { shift: who('Fenella'), leave: who('Zara'), cant: who('Bo'), skill: who('Nadia'), lapsed: who('Al'), free: who('Ravi') }, ids = new Set(Object.values(P).map(x => x.id))
  // My Tuesday needs the skill; everyone else's week is empty, so only the six decide what is listed. The rest are away all week.
  const base = { outlet_id: null, area_id: area.id, area_name: area.name, break_minutes: 0, hours: 5, cost_cents: 0, notes: null, ai_generated: false, confirmed_by_staff: true, status: 'published' }
  const S = (o, id, d, a, b, role) => ({ ...base, id, staff_member_id: o.id, staff_name: o.first_name, role: role ?? o.position, ...at(d, a, b), told: `${d}T${a}|${d}T${b}` })
  await editWeek(db, N, x => [S(me, 'mine-1', tue, '09:00', '14:00', skill.name), S(me, 'mine-2', addDays(N, 2), '09:00', '14:00'), S(me, 'mine-3', addDays(N, 3), '09:00', '14:00'), S(P.shift, 'theirs-busy', tue, '10:00', '15:00'), S(P.free, 'theirs-free', addDays(N, 4), '09:00', '14:00')].map(s => ({ ...s, outlet_id: x[0]?.outlet_id ?? null })))
  await db.del('staff_member_skills', `skill_id=eq.${skill.id}`); for (const k of ['shift', 'leave', 'cant', 'lapsed', 'free']) await db.put('staff_member_skills', { staff_member_id: P[k].id, skill_id: skill.id, certified_at: new Date().toISOString() })
  const now = new Date().toISOString(), away = o => db.put('staff_leave', { business_id: me.business_id, staff_id: o.id, staff_name: o.first_name, leave_type: 'annual', start_date: N, end_date: addDays(N, 6), days_taken: 5, status: 'approved', created_at: now })
  await away(P.leave); for (const o of t.others.filter(x => !ids.has(x.id))) await away(o); await db.del('staff_availability', `staff_member_id=eq.${P.free.id}`); await db.del('staff_availability', `staff_member_id=eq.${P.cant.id}`)
  await db.put('staff_availability', { business_id: me.business_id, staff_member_id: P.cant.id, day_of_week: null, specific_date: tue, unavailable_from: null, unavailable_until: null, is_recurring: false, created_at: now })
  const w = await phone(t), p = w.p, tap = taps(), open = async id => { await go(w, PAGES.home); if ((await p.locator(sel('next-shift')).first().getAttribute('data-shift-id').catch(() => null)) === id) return p.locator(sel('next-shift')).first(); await go(w, PAGES.schedule); const d = id === 'mine-1' ? tue : id === 'mine-2' ? addDays(N, 2) : addDays(N, 3); if (!(await has(p, 'day-cell', { day: d }))) await (await must(p, 'roster-later')).first().click(); await (await must(p, 'day-cell', { day: d })).first().click(); return (await must(p, 'day-details', { day: d })).first() }
  // ── offer: who is listed ──
  let card = await open('mine-1'); await (await must(card, 'shift-offer')).first().click(); await must(p, 'cover-person', {}, 10000); await p.waitForTimeout(800); const list = (await attrs(p, 'cover-person')).map(x => x.staffId), names = list.map(i => t.staff.find(s => s.id === i)?.first_name)
  const WHY = { shift: 'already on', leave: 'on leave', cant: "can't work then", skill: 'lacks the skill', lapsed: 'certificate run out' }, bad = Object.keys(WHY).filter(k => list.includes(P[k].id)).map(k => `${P[k].first_name} (${WHY[k]})`)
  await p.locator(sel('cover-person', { 'staff-id': P.free.id })).first().click().catch(() => {}); await p.waitForTimeout(1500)
  const ask = async () => (await db.rows('shift_swaps', `&requester_id=eq.${me.id}`))[0]
  t.stored('the offer is stored, to the one person who can take it', (await ask())?.target_id === P.free.id, (await ask()) ? 'stored' : 'nothing stored', 'stored')
  const waiting = async on => { await go(w, PAGES.home); await reload(t, w, 900); const l = p.locator(sel('request-waiting', { on })).first(); return (await l.count()) ? told(l) : '' }
  const one = await waiting('colleague')
  t.shown('only people who are free, have the skill and stay inside the rules are listed', !bad.length && list.includes(P.free.id), bad.length ? `also listed: ${bad.join(', ')}` : `listed: ${names.join(', ') || 'nobody'}`, `${P.free.first_name} only`)
  t.shown('who is being waited on shows', one.includes(P.free.first_name), one.slice(0, 100) || 'nothing', `waiting for ${P.free.first_name}`)
  const id = (await ask())?.id; await as(P.free, async () => { const r = await t.call('PATCH', '/api/staff/portal/requests', { id, answer: 'yes' }); if (r.status >= 300) throw new Error('the colleague could not say yes: ' + r.text.slice(0, 120)) })
  const two = await waiting('manager'); t.shown('then the manager is', /manager/i.test(two), two.slice(0, 100) || 'nothing', 'waiting for your manager')
  await boss('PATCH', `/api/staff/swap/${id}`, { status: 'approved' }); await go(w, PAGES.home); t.shown('and it goes once settled', !(await has(p, 'request-waiting')), `${await has(p, 'request-waiting')} still waiting`, '0')
  t.stored('the shift is theirs now', (await db.rows('pos_rosters', `&week_start=eq.${N}`))[0].shifts.some(s => s.start_time === `${tue}T09:00:00` && s.staff_member_id === P.free.id), 'moved on the roster', 'moved')
  // ── a swap list keeps to the same rule ──
  card = await open('mine-2'); await (await must(card, 'shift-swap')).first().click(); await p.waitForTimeout(2500); const sw = (await attrs(p, 'cover-person')).filter(x => [P.leave.id].includes(x.staffId) || !x.shiftId)
  t.shown('the swap list names a shift for each person and nobody who is away', sw.length === 0, `${sw.length} wrong`, '0')
  // ── I can't: two taps ──
  card = await open('mine-3'); await tap.press((await must(card, 'shift-cant')).first()); await tap.press((await must(p, 'cant-reason')).first()); await p.waitForTimeout(2000)
  await t.sabotage('the stored answer is wiped', () => editWeek(db, N, x => x.map(s => (s.id === 'mine-3' ? { ...s, declined_at: null, decline_reason: null } : s))))
  const s = (await db.rows('pos_rosters', `&week_start=eq.${N}`))[0].shifts.find(x => x.id === 'mine-3')
  t.stored('2 taps tell the manager why', !!s?.declined_at && !!s.decline_reason && tap.n === 2, s?.declined_at ? `"${s.decline_reason}", ${tap.n} taps` : 'nothing stored', 'a reason, 2 taps')
  t.measured(`${names.length} listed${bad.length ? `, ${bad.length} who should not be` : ''}; waiting shown ${one ? 'yes' : 'no'}; "I can't" in ${tap.n} taps`)
}
