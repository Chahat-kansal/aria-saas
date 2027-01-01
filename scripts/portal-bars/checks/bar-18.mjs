// Bar 18 — messages and tasks: one list with nothing twice; a must-read needs a tap and the manager sees who has not; shift jobs tick off with the time.
import { addDays, attrs, editWeek, go, must, page, PAGES, phone, publishAhead, reload, sel, text } from '../lib.mjs'

export default async function (t) {
  const { db, key, me, others, boss, asOwner, call } = t, now = new Date().toISOString(), N = addDays(key.week_start, 7); await publishAhead(t, 1)
  const say = (o) => db.put('staff_messages', { business_id: me.business_id, is_broadcast: false, thread_id: null, created_at: now, sent_at: now, ...o })
  await say({ sender_id: others[0].id, recipient_id: null, subject: '', body: 'Zebra seven: the big fridge is fixed', is_broadcast: true }); await say({ sender_id: others[1].id, recipient_id: me.id, subject: '', body: 'Quokka nine: can you bring the keys' })
  await boss('POST', '/api/staff/handbook', { action: 'page', id: null, title: 'Knife safety', body: 'Always cut away from yourself. Wear the glove.', must_read: true, on: true, again: false })
  const handbook = () => asOwner(async () => (await call('GET', '/api/staff/handbook')).body.pages?.find(x => x.title === 'Knife safety')), before = await handbook()
  t.stored('before: the manager sees that I have not read the must-read', !!before && JSON.stringify(before.waiting).includes(me.first_name), `waiting: ${before?.waiting?.join(', ') ?? 'page not stored'}`.slice(0, 100), me.first_name)
  const w = await phone(t), p = w.p; await go(w, PAGES.inbox, 1500); await reload(t, w, 1500); await must(p, 'inbox-item'); const items = await attrs(p, 'inbox-item'), whole = await page(p), times = x => whole.split(x).length - 1
  t.shown('one list holds chat, notices and must-reads', ['chat', 'must_read'].every(k => items.some(i => i.kind === k)) && items.length >= 3, [...new Set(items.map(i => i.kind))].join(', '), 'chat, notice, must_read')
  t.shown('nothing is shown twice', new Set(items.map(i => i.id)).size === items.length && times('Zebra seven') <= 1 && times('Quokka nine') <= 1 && times('Knife safety') <= 1, `${items.length} lines, ${new Set(items.map(i => i.id)).size} different; each message once: ${[times('Zebra seven'), times('Quokka nine'), times('Knife safety')].join(', ')}`, 'each once')
  // Opening it is not enough; the tap is.
  const m = p.locator(sel('inbox-item', { kind: 'must_read' })).filter({ hasText: 'Knife safety' }).first(); await m.getByText('Knife safety').first().click().catch(() => {}); await p.waitForTimeout(1200); const still = JSON.stringify((await handbook()).waiting).includes(me.first_name); await (await must(p, 'must-read-done')).first().click(); await p.waitForTimeout(1500)
  await t.sabotage('the stored record that I read it is wiped', async () => { for (const r of await db.rows('agent_settings')) if (JSON.stringify(r).includes('team_handbook')) await db.del('agent_settings', `id=eq.${r.id}`) })
  const after = await handbook(); t.stored('a must-read needs the tap, and then the manager sees I have read it', still && !!after && JSON.stringify(after.read).includes(me.first_name) && !JSON.stringify(after.waiting).includes(me.first_name), after ? `after opening: ${still ? 'still waiting' : 'already counted'}; after the tap: ${JSON.stringify(after.read).includes(me.first_name) ? 'read' : 'not read'}` : 'the page is gone', 'waiting, then read')
  // ── a job on my next shift ──
  // Home shows the NEXT shift, which may still be in this week (on a Friday it is), so this week's are taken out of the way first.
  await editWeek(db, key.week_start, x => x.filter(s => s.staff_member_id !== me.id))
  const mine = (await db.rows('pos_rosters', `&week_start=eq.${N}`))[0].shifts.find(s => s.staff_member_id === me.id); await editWeek(db, N, x => x.map(s => (s.id === mine.id ? { ...s, tasks: [{ id: 'job-1', title: 'Check the milk dates' }] } : s)))
  await go(w, PAGES.home, 1200); await (await must(p, 'shift-job', { 'task-id': 'job-1' })).first().click(); await p.waitForTimeout(1500); const job = (await db.rows('pos_rosters', `&week_start=eq.${N}`))[0].shifts.find(s => s.id === mine.id)?.tasks?.[0]
  t.stored('a shift job ticks off and is stored with the time', !!job?.done_at && Math.abs(Date.parse(job.done_at) - Date.now()) < 60000, job?.done_at ?? 'not stored', 'the time'); await reload(t, w, 1000); t.shown('and stays ticked', await p.locator(sel('shift-job', { 'task-id': 'job-1' })).first().evaluate(e => (e.matches('input') ? e : e.querySelector('input'))?.checked === true), await text(p.locator(sel('shift-job')).first()) || 'ticked', 'ticked')
  t.measured(`${items.length} lines, ${items.length - new Set(items.map(i => i.id)).size} twice; must-read ${after && !JSON.stringify(after.waiting).includes(me.first_name) ? 'recorded' : 'not recorded'}; job ${job?.done_at ? 'stored' : 'not stored'}`)
}
