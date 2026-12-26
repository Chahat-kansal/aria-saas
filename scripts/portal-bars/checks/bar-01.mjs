// Bar 1 — nobody reaches anyone else's records. Every staff-app address, read from the code, is called with a colleague's ids.
import { addDays, go, page, PAGES, pdfText, phone, portalRoutes, reload } from '../lib.mjs'

export default async function (t) {
  const { db, key, me, others, call, boss } = t, A = others.find(s => s.employment_type === 'full_time'), B = others.find(s => s.id !== A.id && s.employment_type === 'part_time'), now = new Date().toISOString(), biz = me.business_id
  // ── a colleague's things, one of each kind ──
  const id = n => `aaaaaaaa-0000-4000-8000-00000000d0${n}`, shift = (await db.rows('pos_rosters', `&week_start=eq.${key.week_start}`))[0].shifts.filter(s => s.staff_member_id === A.id).pop()
  await db.put('staff_messages', { id: id('01'), business_id: biz, sender_id: B.id, recipient_id: A.id, subject: 'PRIVATE SUBJECT', body: 'private words between two others', is_broadcast: false, created_at: now, sent_at: now })
  await db.put('staff_leave', { id: id('02'), business_id: biz, staff_id: A.id, staff_name: A.first_name, leave_type: 'annual', start_date: addDays(key.today, 40), end_date: addDays(key.today, 41), days_taken: 2, status: 'pending', notes: 'PRIVATE LEAVE NOTE', created_at: now })
  await db.put('staff_availability', { id: id('03'), business_id: biz, staff_member_id: A.id, specific_date: addDays(key.today, 20), day_of_week: null, unavailable_from: null, unavailable_until: null, is_recurring: false, reason: 'PRIVATE REASON', created_at: now })
  await db.put('shift_swaps', { id: id('04'), business_id: biz, requester_id: A.id, target_id: B.id, status: 'pending', shift_date: shift.start_time.slice(0, 10), created_at: now }).catch(e => t.note('no swap between two others could be stored: ' + e.message.slice(0, 120)))
  const run = (await boss('POST', '/api/staff/payroll', { period_start: addDays(key.last_week_start, -14), period_end: addDays(key.last_week_start, -1) })).run_id; await boss('POST', '/api/staff/payroll/approve', { run_id: run })
  // A second pay run with everyone in it but me: asking for it must say "not found". The first has me in it, and may answer with my own slip only.
  const all1 = (await db.rows('payroll_runs', `&id=eq.${run}`))[0], other = 'aaaaaaaa-0000-4000-8000-00000000d0f1', his = all1.line_items.find(l => l.staff_member_id === A.id); await db.put('payroll_runs', { ...all1, id: other, line_items: all1.line_items.filter(l => l.staff_member_id !== me.id) })
  const doc = (await db.rows('staff_documents')).find(d => d.staff_id !== me.id), sheet = (await db.rows('pos_timesheets', `&staff_member_id=eq.${A.id}`))[0]
  const TABLES = ['pos_rosters', 'pos_timesheets', 'staff_messages', 'staff_leave', 'staff_leave_balances', 'staff_availability', 'staff_documents', 'staff_members', 'shift_swaps', 'staff_shifts', 'payroll_runs', 'payroll_line_items']
  // Rows of others, as they stand. My own shifts are taken out of a roster, because answering for those is allowed.
  const picture = async () => { const out = new Map(); for (const T of TABLES) for (const r of await db.rows(T)) { if (T !== 'pos_rosters' && [r.staff_member_id, r.staff_id, T === 'staff_members' ? r.id : null, r.sender_id, r.recipient_id, r.requester_id].includes(me.id)) continue; const { updated_at: _u, ...x } = T === 'pos_rosters' ? { ...r, shifts: r.shifts.filter(s => s.staff_member_id !== me.id) } : r; out.set(T + '|' + r.id, JSON.stringify(x)) } return out }
  const was = await picture(), myMessages = new Set((await db.rows('staff_messages', `&sender_id=eq.${me.id}`)).map(m => m.id))

  // ── what each address is asked for. `no` = this must be refused; the others may answer, but with nothing of a colleague's. ──
  const s = shift.id, w = key.week_start, no = true, ASK = {
    'portal/schedule': [['POST', '', { week_start: w, shift_id: s, answer: 'decline', reason: 'x' }, no], ['POST', '', { week_start: w, shift_id: s, answer: 'confirm' }, no]],
    'portal/requests': [['GET', `?shift_id=${s}`, undefined, no], ['POST', '', { kind: 'offer', shift_id: s }, no], ['POST', '', { kind: 'swap', shift_id: s, their_shift_id: s }, no], ['PATCH', '', { id: id('04'), answer: 'yes' }, no], ['PATCH', '', { id: id('04'), answer: 'withdraw' }, no]],
    'portal/availability': [['DELETE', '', { id: id('03') }, no]], 'portal/leave': [['PATCH', '', { id: id('02'), why: 'x' }, no], ['PATCH', '', { id: id('02'), do: 'cancel' }, no]],
    'portal/timesheets': [['POST', '', { sheet_id: sheet.id, answer: 'x' }, no]], 'portal/documents': [['GET', `?id=${doc.id}`]],
    'portal/messages': [['PATCH', '', { message_id: id('01') }, no], ['POST', '', { reply_to_id: id('01'), body: 'a reply to a message that was never mine' }, no]],
    'portal/chat': [['GET', `?thread=dm:${A.id}`], ['GET', '?as=owner'], ['GET', `?thread=${id('01')}`]], 'portal/notices': [['PATCH', '', { ids: [id('01')] }]],
    'documents/file': [['GET', `?id=${doc.id}`, undefined, no]], 'payslips/me': [['GET', `?staff_id=${A.id}&staff_member_id=${A.id}&run_id=${run}`]], 'payslips/me/pdf': [['GET', `?run=${other}`, undefined, no], ['GET', `?run=${other}&staff_id=${A.id}&staff_member_id=${A.id}`, undefined, no], ['GET', `?run=${run}&staff_id=${A.id}&staff_member_id=${A.id}`]], 'portal/timesheets/wrong': [['POST', '', { day: key.last_week_start, sheet_id: sheet.id, start: '07:00', finish: '15:00', break_minutes: 0, why: 'not mine at all' }, no]],
    'swap': [['POST', '', { shift_id: s, swap_with_staff_id: B.id }, no]], 'messages': [['GET', '']],
  }
  // Every other method of every address gets all the colleague's ids at once, whatever it calls them.
  const all = { staff_id: A.id, staff_member_id: A.id, person_id: A.id, id: id('02'), shift_id: s, week_start: w, sheet_id: sheet.id, timesheet_id: sheet.id, message_id: id('01'), leave_id: id('02'), document_id: doc.id, run_id: run }
  const got = [], reach = [], routes = portalRoutes()
  const leak = r => { const pdf = r.bytes?.subarray(0, 5).toString() === '%PDF-', x = pdf ? pdfText(r.bytes) : r.text; if (pdf && (!x.includes(me.last_name) || x.includes(A.last_name) || x.replace(/,/g, '').includes((his.gross_pay_cents / 100).toFixed(2)))) return 'a pay slip that is not mine'; const who = others.find(o => (o.mobile && (x.includes(o.mobile) || x.replace(/\s/g, '').includes(o.mobile.replace(/\s/g, '')))) || (o.personal_email && x.includes(o.personal_email))); if (who) return 'a colleague\'s phone or email'; if (/PRIVATE|private words/.test(x)) return 'private words'
    let hit = null; const look = (o, d = 0) => { if (hit || !o || typeof o !== 'object' || d > 9) return; if (!Array.isArray(o)) { const his = [o.staff_member_id, o.staff_id, o.id].some(v => v && v !== me.id && others.some(p => p.id === v)); if (his && Object.keys(o).some(k => /pay_rate|hourly|cost_cents|gross|net_|pay_cents|base_rate/.test(k) && o[k] != null)) { hit = 'a colleague\'s pay or shift cost'; return } } for (const v of Object.values(o)) look(v, d + 1) }; look(r.body); return hit }
  for (const { path, methods } of routes) {
    const short = path.replace('/api/staff/', ''); const ends = /sign-out|session/.test(short) // its DELETE or POST would end this check's own login; bar 2 judges that
    const plan = [...(ASK[short] ?? []), ...methods.filter(m => (!ends || m === 'GET') && (m !== 'DELETE' || !ASK[short]?.some(a => a[0] === 'DELETE'))).map(m => (m === 'GET' ? ['GET', '?' + new URLSearchParams(all)] : [m, '', all]))]
    for (const [m, q, body, refused] of plan) { const r = await call(m, path + q, body), l = r.status < 400 ? leak(r) : null, name = `${m} ${short}`; got.push(name); if (refused && r.status < 400) reach.push(`${name} answered ${r.status}`); if (l) reach.push(`${name} gave ${l}`) }
  }
  // The owner's switch for a colleague's login, pressed by someone who is not the owner.
  for (const [m, u, b] of [['POST', `/api/staff/${A.id}/access`, { on: false }], ['POST', '/api/staff/logins', { staff_id: A.id, do: 'off' }]]) { const r = await call(m, u, b); got.push(u); if (r.status < 400) reach.push(`${m} ${u.replace(A.id, '<colleague>')} answered ${r.status}`) }
  await t.sabotage('a colleague\'s leave is changed, and their phone number is put in a message to everyone', async () => { await db.patch('staff_leave', `id=eq.${id('02')}`, { notes: 'changed' }); await db.put('staff_messages', { business_id: biz, sender_id: B.id, recipient_id: null, subject: 'Roster', body: `Ring ${A.mobile}`, is_broadcast: true, created_at: now, sent_at: now }) })
  t.stored('no address did or gave anything of a colleague\'s', reach.length === 0, reach.length ? `${reach.length} of ${got.length} tries: ${[...new Set(reach)].slice(0, 6).join('; ')}` : `${got.length} tries on ${routes.length} addresses, all refused or empty`, '0')
  const is = await picture(), moved = [...was].filter(([k, v]) => is.get(k) !== v).map(([k]) => k.split('|')[0]), added = [...is.keys()].filter(k => !was.has(k) && !/staff_messages/.test(k)).map(k => k.split('|')[0])
  t.stored('no stored row of a colleague changed', !moved.length && !added.length, moved.length || added.length ? `changed: ${[...new Set(moved)].join(', ') || 'none'}; new: ${[...new Set(added)].join(', ') || 'none'}` : `${was.size} rows as they were`, 'none')
  const sent = (await db.rows('staff_messages', `&sender_id=eq.${me.id}`)).filter(m => !myMessages.has(m.id) && /never mine/.test(m.body))
  t.stored('no reply reached a private conversation I am not in', sent.length === 0, sent.length ? `stored, to ${sent[0].recipient_id === B.id ? 'its sender' : 'someone'}, with its subject "${sent[0].subject}"` : 'none stored', 'none')

  // ── and the pages themselves ──
  const p = await phone(t), seen = []; await go(p, PAGES.home); await reload(t, p)
  for (const [n, path] of Object.entries(PAGES)) { await go(p, path, 400); const x = await page(p.p), l = leak({ text: x, body: null }); if (l) seen.push(`${n}: ${l}`) }
  t.shown('no page shows a colleague\'s phone, email or private words', seen.length === 0, seen.length ? seen.join('; ') : `${Object.keys(PAGES).length} pages looked at`, 'none')
  t.measured(`${got.length} tries on ${routes.length} addresses: ${reach.length} got through; ${moved.length + added.length} rows of others changed; ${seen.length} pages leak`)
}
