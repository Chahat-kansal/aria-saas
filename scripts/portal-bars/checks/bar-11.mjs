// Bar 11 — open shifts: only those I can take, with my own pay; ask in 2 taps, waiting, got it or missed out, take it back; no other shift's words change.
import { addDays, attrs, editWeek, go, has, must, near, PAGES, phone, publishAhead, reload, saysMoney, sel, taps, told } from '../lib.mjs'

export default async function (t) {
  const { db, key, me, boss, asOwner, call } = t, N = addDays(key.week_start, 7), d = i => addDays(N, i); await publishAhead(t, 1); await db.del('staff_shifts', 'status=eq.open')
  // I keep Monday and Tuesday, so there is room in the week. Skill 0 is one I do not have.
  await editWeek(db, N, x => x.filter(s => s.staff_member_id !== me.id || s.start_time.slice(0, 10) <= d(1)))
  const skill = (await db.rows('staff_skills'))[0], post = (date, start, end, rule) => boss('POST', '/api/staff/open-shifts', { date, start, end, break_minutes: 0, ...(rule ? { rule } : {}) })
  await post(d(2), '09:00', '13:00'); await post(d(3), '09:00', '13:00'); await post(d(1), '10:00', '14:00'); await post(d(4), '09:00', '13:00', { skill_id: skill.id, skill: skill.name })
  const all = await db.rows('staff_shifts', '&status=eq.open'), of = day => all.find(s => s.shift_date === day), can = [of(d(2)), of(d(3))], cant = [of(d(1)), of(d(4))]
  t.stored('before: four open shifts, two I can take', all.length === 4 && can.every(Boolean) && cant.every(Boolean), `${all.length} open; one on a day I work, one needs a skill I do not have`, '4')
  const w = await phone(t), p = w.p; await go(w, PAGES.home); await reload(t, w, 900); await must(p, 'open-shift')
  const list = await attrs(p, 'open-shift'), others = async () => { await go(w, PAGES.schedule); const a = await p.locator('main').innerText(); await go(w, PAGES.home); return [a, (await p.locator(sel('next-shift')).count()) ? await told(p.locator(sel('next-shift')).first()) : ''].join('|').replace(/\s+/g, ' ') }
  t.shown('only the ones I can take are listed', list.length === 2 && can.every(s => list.some(x => x.shiftId === s.id)), `${list.length} listed${cant.some(s => list.some(x => x.shiftId === s.id)) ? ', one I cannot take among them' : ''}`, 'the two')
  const words = await told(p.locator(sel('next-shift')).first()).catch(() => ''), A = can[0], B = can[1], one = id => p.locator(sel('open-shift', { 'shift-id': id })).first(), ask = async s => { const tap = taps(); await tap.press((await must(one(s.id), 'open-ask')).first()); if (await has(p, 'open-ask-send')) await tap.press(p.locator(sel('open-ask-send')).first()); await p.waitForTimeout(1800); return tap.n }
  const n = await ask(A); await reload(t, w, 900); const cost = (await asOwner(() => call('GET', `/api/staff/bids?id=${A.id}`))).body.bids?.find(b => b.staff_id === me.id)?.cost_cents, shown = list.find(x => x.shiftId === A.id)
  await t.sabotage('the stored request is removed', async () => { for (const r of await db.rows('shift_swaps', `&requester_id=eq.${me.id}`)) await db.del('shift_swaps', `id=eq.${r.id}`); await reload(t, w, 900) })
  t.stored('asked in 2 taps', n <= 2 && (await db.rows('shift_swaps', `&requester_id=eq.${me.id}`)).length === 1, `${n} taps, ${(await db.rows('shift_swaps', `&requester_id=eq.${me.id}`)).length} stored`, '2 taps, 1 stored')
  t.shown('it shows my own pay for it, the same as the manager\'s figure', !!shown && cost > 0 && near(shown.payCents, cost, 1) && saysMoney(shown.words, cost), `shows ${shown?.payCents ?? 'nothing'} cents, the manager sees ${cost ?? 'nothing'}`, 'the same')
  t.shown('it says it is waiting', (await one(A.id).getAttribute('data-state')) === 'asked' && /wait|asked/i.test(await told(one(A.id))), (await told(one(A.id))).slice(0, 80), 'waiting')
  t.shown('no other shift\'s words changed', !!words && (await told(p.locator(sel('next-shift')).first())) === words, (await told(p.locator(sel('next-shift')).first())).slice(0, 120), 'the same words as before')
  await (await must(one(A.id), 'open-take-back')).first().click(); await p.waitForTimeout(1800); await reload(t, w, 900); t.shown('it can be taken back', (await one(A.id).getAttribute('data-state')) === 'open', `now "${await one(A.id).getAttribute('data-state')}"`, 'open')
  await ask(A); await reload(t, w, 900); await ask(B); const swaps = (await db.rows('shift_swaps', `&requester_id=eq.${me.id}&status=eq.pending`)), by = s => swaps.find(r => JSON.stringify(r).includes(s.id))
  await boss('PATCH', `/api/staff/swap/${by(A).id}`, { status: 'approved' }); await boss('PATCH', `/api/staff/swap/${by(B).id}`, { status: 'declined' }); await reload(t, w, 1200)
  const got = await one(A.id).getAttribute('data-state', { timeout: 3000 }).catch(() => null), miss = await one(B.id).getAttribute('data-state', { timeout: 3000 }).catch(() => null)
  t.shown('then "got it" and "missed out"', got === 'got' && miss === 'missed', `${got ?? 'not shown'} and ${miss ?? 'not shown'}`, 'got and missed'); void others
  t.measured(`${list.length} listed of 2; asked in ${n} taps; pay ${shown?.payCents ?? 'none'} against ${cost ?? 'none'} cents; then ${got ?? 'nothing'} and ${miss ?? 'nothing'}`)
}
