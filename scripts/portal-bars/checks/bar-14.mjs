// Bar 14 — follow and cancel leave: waiting, approved, declined with the reason; a waiting one cancelled in 2 taps; an approved one goes to the manager.
import { addDays, attrs, go, must, PAGES, phone, reload, sel, taps } from '../lib.mjs'

export default async function (t) {
  const { db, key, me, others, asOwner, call } = t, now = new Date().toISOString(), id = n => `bbbbbbbb-0000-4000-8000-00000000000${n}`, day = n => addDays(key.today, 30 + n * 7)
  const put = (n, status, notes = null, who = me) => db.put('staff_leave', { id: id(n), business_id: me.business_id, staff_id: who.id, staff_name: who.first_name, leave_type: 'annual', start_date: day(n), end_date: day(n), days_taken: 1, status, notes, created_at: now })
  await put(1, 'pending'); await put(2, 'approved'); await put(4, 'pending', null, others[0]); await put(3, 'pending')
  // Declined through the manager's own route, with a reason, however that route keeps it.
  const no = await asOwner(() => call('PATCH', `/api/staff/leave/${id(3)}`, { status: 'rejected', reason: 'Two others are already away', notes: 'Two others are already away' })); if (no.status >= 300) throw new Error('the manager could not decline: ' + no.text.slice(0, 120))
  const st = async n => (await db.rows('staff_leave', `&id=eq.${id(n)}`))[0]?.status, w = await phone(t), p = w.p; await go(w, PAGES.leave); await reload(t, w); await must(p, 'leave-request')
  const list = await attrs(p, 'leave-request'), of = n => list.find(x => x.id === id(n))
  t.shown('waiting, approved and declined are told apart in words', of(1)?.status === 'pending' && /wait|pending/i.test(of(1).words) && of(2)?.status === 'approved' && /approved/i.test(of(2).words) && of(3)?.status === 'declined' && /declined|not approved/i.test(of(3).words), [1, 2, 3].map(n => of(n)?.status ?? 'missing').join(', '), 'pending, approved, declined')
  t.shown('the declined one shows the manager\'s reason', /Two others are already away/.test(of(3)?.words ?? ''), (of(3)?.words ?? 'missing').slice(0, 110), 'the reason')
  const tap = taps(), row = n => p.locator(sel('leave-request', { id: id(n) })).first(); await tap.press((await must(row(1), 'leave-cancel')).first()); await tap.press((await must(p, 'leave-cancel-yes')).first()); await p.waitForTimeout(1800)
  await t.sabotage('the cancelled request is put back to waiting', () => db.patch('staff_leave', `id=eq.${id(1)}`, { status: 'pending' }))
  t.stored('a waiting request is cancelled in 2 taps', [undefined, 'cancelled'].includes(await st(1)) && tap.n === 2, `${(await st(1)) ?? 'gone'}, ${tap.n} taps`, 'cancelled, 2 taps')
  await (await must(row(2), 'leave-cancel')).first().click(); await (await must(p, 'leave-cancel-yes')).first().click(); await p.waitForTimeout(1800); await reload(t, w)
  const box = (await asOwner(() => call('GET', '/api/staff/requests'))).text
  t.stored('an approved one stays approved, and the manager is asked', (await st(2)) === 'approved' && box.includes(id(2)) && /leave-cancel/.test(box), `${await st(2)}; ${box.includes(id(2)) ? 'with the manager' : 'the manager was not asked'}`, 'approved, with the manager')
  t.shown('and my page says it is waiting for the manager', (await row(2).getAttribute('data-status')) === 'approved' && /asked your manager to cancel/i.test(await row(2).innerText()), (await row(2).innerText()).replace(/\s+/g, ' ').slice(0, 100), 'asked to cancel, waiting for your manager')
  const other = await call('PATCH', '/api/staff/portal/leave', { id: id(4), why: 'x' }); t.stored('nobody can cancel someone else\'s', other.status >= 400 && other.status < 500 && !other.text.includes(others[0].first_name) && (await st(4)) === 'pending', `answered ${other.status}, still ${await st(4)}`, 'refused')
  t.measured(`cancelled in ${tap.n} taps; approved leave: ${await st(2)}, manager asked ${box.includes(id(2)) ? 'yes' : 'no'}`)
}
