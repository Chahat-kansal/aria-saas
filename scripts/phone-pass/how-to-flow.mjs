// MS-STOCK — staff ask how things are done; the owner sees what nobody has written down; a saved roster draft taken back.
import { mkdirSync } from 'node:fs'
import { database } from '../team-bars/lib.mjs'
import { before, dress, go, page, phone } from '../portal-bars/lib.mjs'
const opt = (k, d) => { const i = process.argv.indexOf('--' + k); return i < 0 ? d : process.argv[i + 1] }
const out = opt('out', '/tmp/how-to'), BASE = opt('base', 'http://127.0.0.1:3199'), FAKE = opt('fake', 'http://127.0.0.1:54399'); mkdirSync(out, { recursive: true })
const db = database(FAKE); await db.reset()
const key = await db.shop(), staff = await db.rows('staff_members', '&status=eq.active'), session = await db.session(), t = { db, key, staff, BASE, FAKE, session, opened: [], reload: (w, f) => w.p.reload().then(f), ...(await before({ db, key, staff, BASE, FAKE, session })) }
await dress(t)
let bad = 0; const step = async (n, f) => { try { await f(); console.log('ok  ', n) } catch (e) { bad++; for (const x of t.opened) await x.p.screenshot({ path: `${out}/FAILED-${bad}-${t.opened.indexOf(x)}.png` }).catch(() => {}); console.log('FAIL', n, '::', String(e.message).split('\n').slice(0, 6).join(' ')) } }
const B = t.me.business_id, put = (agent_type, config) => fetch(`${FAKE}/rest/v1/agent_settings`, { method: 'POST', headers: { apikey: 'stub', 'content-type': 'application/json' }, body: JSON.stringify({ business_id: B, agent_type, enabled: false, config, updated_at: '2026-12-01T00:00:00Z' }) })
for (const k of ['team_papers', 'team_handbook', 'staff_questions']) await fetch(`${FAKE}/rest/v1/agent_settings?business_id=eq.${B}&agent_type=eq.${k}`, { method: 'DELETE', headers: { apikey: 'stub' } })
await put('team_papers', { recipes_on: true }); await put('team_handbook', { pages: [{ id: 'p1', title: 'Closing the shop', body: 'Mop the floor behind the counter.\nEmpty the till and lock the safe.\nTurn off the oven at the wall.\nLock the back door.', v: 1, on: true, must_read: false, updated_at: '2026-12-01T00:00:00Z' }] })
const w = await phone(t), p = w.p, ask = async q => { await p.getByLabel('Your question').fill(q); await p.getByRole('button', { name: 'Ask', exact: true }).click(); await p.getByText('Looking…').waitFor({ state: 'detached', timeout: 90000 }).catch(() => {}); await p.waitForTimeout(600) }
const has = async (re, no) => { const x = await page(p); if (!re.test(x)) throw new Error(`no ${re} in: ${x.slice(0, 600)}`); if (no?.test(x)) throw new Error(`${no} is there`) }
await step('closing, from the shop’s own page', async () => { await go(w, '/staff/portal/ask', 2000); await ask('How do we close the shop?'); await has(/Mop the floor behind the counter/); await has(/Handbook: Closing the shop/); await p.screenshot({ path: out + '/ask-close.png' }) })
await step('the page opens', async () => { await p.getByRole('link', { name: /Open the page/ }).first().click(); await p.getByText('Empty the till and lock the safe.').waitFor({ timeout: 60000 }); await p.screenshot({ path: out + '/ask-page.png' }) })
await step('not written down, and sent to a manager', async () => { await go(w, '/staff/portal/ask', 1500); await ask('How do I fix the dishwasher?'); await has(/Nobody has written that down yet/); await p.screenshot({ path: out + '/ask-none.png' }); await p.getByRole('button', { name: 'Ask a manager' }).click(); await p.getByText(/^Sent, with your name/).waitFor(); await p.screenshot({ path: out + '/ask-sent.png' }) })
await step('allergens are never answered', async () => { await ask('Is the brownie nut free?'); await has(/never answer questions about allergens/) })
await t.asOwner(async () => {
  const L = await phone(t, { session: t.bossSession }), q = L.p
  await step('the owner sees the question', async () => { await go(L, '/dashboard/staff/handbook', 4000); await q.getByText('How do I fix the dishwasher?', { exact: false }).waitFor({ timeout: 60000 }); await q.screenshot({ path: out + '/owner-question.png' }); await q.getByRole('button', { name: 'Write the page' }).click(); await q.waitForTimeout(500); await q.screenshot({ path: out + '/owner-write.png' }) })
  for (const [what, ahead] of [['a draft nobody has seen', 70], ['changes waiting beside a published week', 21]]) await step('roster undo: ' + what, async () => {
    const week = new Date(Date.parse(key.week_start) + ahead * 864e5).toISOString().slice(0, 10), shift = id => ({ id, staff_member_id: t.others[0].id, staff_name: t.others[0].first_name, staff_color: '#456', outlet_id: null, area_id: null, area_name: null, role: 'Barista', start_time: `${week}T03:00:00`, end_time: `${week}T05:00:00`, break_minutes: 0, notes: null, hours: 2, cost_cents: 0, status: 'scheduled' })
    const now = async () => (await t.call('GET', '/api/staff/roster?week_start=' + week)).body, mine = x => (x.shifts ?? []).filter(s => /^x\d$/.test(s.id)).length, undo = id => t.call('POST', '/api/staff/roster/undo', { log_id: id })
    const save = async id => { const was = (await now()).shifts ?? []; const r = await t.call('POST', '/api/staff/roster', { week_start: week, shifts: [...was, shift(id)], base: was, status: 'draft' }); if (!r.body?.undo_id) throw new Error('no undo: ' + r.text.slice(0, 300)); return r.body }
    const all = (await now()).shifts?.length ?? 0, a = await save('x1'), b = await save('x2'); if (mine(await now()) !== 2) throw new Error('not two')
    const no = await undo(b.undo_id); if (no.status !== 200 || mine(await now()) !== 1) throw new Error('not taken back: ' + no.text.slice(0, 300))
    if ((await undo(b.undo_id)).status !== 409) throw new Error('undone twice'); const c = await undo(a.undo_id); if (c.status !== 200) throw new Error(c.text); const end = await now(); if ((end.shifts?.length ?? 0) !== all || end.waiting) throw new Error(`not as it began: ${end.shifts?.length} of ${all}, waiting ${JSON.stringify(end.waiting)}`); console.log('     ', b.undo_what)
  })
})
console.log(bad ? bad + ' failed' : 'all steps passed'); process.exit(bad ? 1 : 0)
