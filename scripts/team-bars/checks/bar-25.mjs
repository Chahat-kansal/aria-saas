// Bar 25 — staff confirm, the manager approves, the period is closed and locked. A closed timecard refuses changes.
// Last week, for the one person with a staff login. Everyone else's records of that week are finished and approved in the stored data first,
// so the only work left is this person's: they confirm, the manager approves, the manager closes. Then a change is tried two ways.
import { must, sel, openTimecard, sheetsOf, approveOthers, closeWeek, appFetch, venueYmd } from '../lib.mjs'

export default async function (t) {
  const { db, key } = t, W = key.last_week_start, me = (await db.rows('staff_members', '&portal_enabled=eq.true'))[0]
  const others = await approveOthers(db, key, W, me.id), before = await sheetsOf(db, key, me.id, W)
  t.stored('before: the person has 5 records in the week, none approved, none confirmed', before.length === 5 && before.every(s => !s.approved && !/confirm/i.test(JSON.stringify(s.allowances ?? ''))), `${before.length} records, ${before.filter(s => s.approved).length} approved (${others} records of other people set approved for the set-up)`, '5, 0 approved')
  const w = await t.open(), p = w.p
  await closeWeek(t, w, me, W)
  await t.sabotage("the person's stored records are un-approved again after the week was closed", async () => { for (const s of before) await db.patch('pos_timesheets', `id=eq.${s.id}`, { approved: false, status: 'completed' }) })
  const after = await sheetsOf(db, key, me.id, W)
  const confirmed = after.filter(s => Object.entries(s).some(([k, v]) => /confirm/i.test(k) && v) || (Array.isArray(s.allowances) && s.allowances.some(e => e?.type === 'confirmed'))).length
  t.stored('the person\'s confirmation is stored on all 5 records', confirmed === 5, `${confirmed} of 5`, '5 of 5')
  t.stored('the manager\'s approval is stored on all 5 records', after.every(s => s.approved === true), `${after.filter(s => s.approved).length} of 5`, '5 of 5')
  // ── a closed timecard refuses changes: through the app's own route, then on the screen ──
  const s0 = after[0], tried = await appFetch(p, 'PATCH', `/api/staff/timesheets/${s0.id}`, { break_minutes: Number(s0.break_minutes) + 15 })
  const same = (await db.rows('pos_timesheets', `&id=eq.${s0.id}`))[0]
  t.stored('a change sent to a closed record is refused and nothing is changed', tried.status >= 400 && tried.status < 500 && Number(same.break_minutes) === Number(s0.break_minutes), `answered ${tried.status}${tried.body?.error ? ` "${String(tried.body.error).slice(0, 80)}"` : ''}; break stored ${same.break_minutes} min (was ${s0.break_minutes})`, 'a refusal, break unchanged')
  let card = await openTimecard(w, me.id, W)
  await t.reload(w, async () => { await must(p, 'timecard', { 'staff-id': me.id }, 240000); await p.waitForTimeout(1500) })
  await t.shot(w, 'closed-timecard'); card = p.locator(sel('timecard', { 'staff-id': me.id })).first()
  const locked = (await card.getAttribute('data-locked')) === 'true', conf = (await card.getAttribute('data-confirmed')) === 'true', appr = await card.locator(sel('timecard-approve')).first().getAttribute('data-state').catch(() => null), words = (await card.innerText()).replace(/\s+/g, ' ')
  t.shown('after a reload the timecard says confirmed, approved and closed', locked && conf && appr === 'approved' && /closed|locked/i.test(words) && /confirmed/i.test(words) && /approved/i.test(words), `locked: ${locked}, confirmed: ${conf}, approve button: ${appr ?? 'missing'}`, 'all three, in words too')
  // On the screen: the edit is either not offered, or it is offered and refused in words. Either way nothing is stored.
  const edit = card.locator(sel('timecard-edit', { day: venueYmd(s0.clock_in, key.timezone) })).first()
  let said = 'the edit button is not offered on a closed timecard'
  if ((await edit.count()) && (await edit.isEnabled())) { await edit.click(); await (await must(p, 'timecard-edit-in')).first().fill('07:00'); await p.locator(sel('timecard-edit-reason')).first().fill('Trying a closed week').catch(() => {}); await (await must(p, 'timecard-edit-save')).first().click(); await p.waitForTimeout(1000); said = (await p.locator(sel('timecard-refused')).first().innerText().catch(() => '')).replace(/\s+/g, ' ') }
  const still = (await db.rows('pos_timesheets', `&id=eq.${s0.id}`))[0]
  t.shown('trying to change a day on the closed timecard is refused in words, and the stored start is untouched', !!said && still.clock_in === s0.clock_in, said ? `"${said.slice(0, 90)}"` : 'no refusal shown', 'a refusal, start unchanged')
  const state = await (async () => { await w.go('/dashboard/staff/timesheets?week=' + W); return (await must(p, 'period-close', {}, 60000)).first().getAttribute('data-state') })()
  t.shown('the week\'s page shows the period as closed', state === 'closed', `period: ${state}`, 'closed')
  t.measured(`confirmed ${confirmed} of 5, approved ${after.filter(s => s.approved).length} of 5, period ${state}; change to a closed record answered ${tried.status}`)
}
