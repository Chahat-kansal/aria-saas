// MS-GUARD — who is doing what, stop everything, two answers to one question, where a rule came from, the record checks, the interruption number
// and casual weeks, in the real app on the pretend shop.   bash scripts/phone-pass/start.sh &   then   node scripts/phone-pass/guard-flow.mjs --out <dir>
import { mkdirSync } from 'node:fs'
import { browser, database } from '../team-bars/lib.mjs'
const opt = (k, d) => { const i = process.argv.indexOf('--' + k); return i < 0 ? d : process.argv[i + 1] }
const out = opt('out', '/tmp/guard-flow'), BASE = opt('base', 'http://127.0.0.1:3199'), FAKE = opt('fake', 'http://127.0.0.1:54399')
mkdirSync(out, { recursive: true }); const db = database(FAKE); await db.reset()
const biz = (await db.rows('businesses'))[0], owner = biz.user_id, people = (await db.rows('staff_members')).filter(s => s.status === 'active')
const u = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`, iso = m => new Date(Date.now() - m * 60000).toISOString(), ymd = (n = 0) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Melbourne' }).format(new Date(Date.now() - n * 864e5))
const B = { business_id: biz.id }, steps = [{ label: 'Reading your sales', state: 'done' }, { label: 'Comparing the three suppliers', state: 'active' }, { label: 'Writing it up', state: 'pending' }]
for (const t of ['agent_decisions', 'aria_autopilot_actions', 'aria_user_tasks', 'purchase_order_drafts', 'aria_business_memory', 'aria_standing_rules', 'aria_conversations']) await db.del(t, 'id=not.is.null').catch(() => {})
await db.del('agent_settings', 'business_id=not.is.null')
const act = (n, title, x = {}) => db.put('aria_autopilot_actions', { id: u(n), ...B, title, status: 'pending', kind: 'idea', domain: 'growth', priority: 'routine', created_at: iso(n), action_data: {}, ...x })
await db.put('aria_user_tasks', { id: u(1), ...B, title: 'Compare what our three milk suppliers charge', task_prompt: 'x', status: 'running', steps, created_at: iso(4), started_at: iso(3), enabled: true, created_by: 'owner' })
await db.put('aria_user_tasks', { id: u(2), ...B, title: 'The Closer', task_prompt: 'x', status: 'done', schedule: 'daily_21:00', steps: [], created_at: iso(90000), last_run_at: iso(1440), completed_at: iso(1440), enabled: true, created_by: 'owner' })
await act(3, 'Drop the price of the latte', { agent_type: 'menu_engineering', reasoning: 'It is the slowest coffee this month.', action_data: { product_id: u(50), product_name: 'Latte', suggested_price: 4.5 } })
await act(4, 'Reorder oat milk from Milk Co', { agent_type: 'reorder', kind: 'purchase_order', domain: 'supply', description: 'They take orders tomorrow. This card closes at the end of that day.', expires_at: new Date(Date.now() + 864e5).toISOString() })
await act(5, 'Replied to a review', { agent_type: 'reputation_defence', status: 'executed', executed_at: iso(30) })
await db.put('agent_decisions', { id: u(6), ...B, agent_type: 'pricing', status: 'pending', reasoning: 'Milk and beans went up 9% since you last changed it.', created_at: iso(60), decision_data: { product_id: u(50), product_name: 'Latte', suggested_price: 5.5 } })
await db.put('aria_conversations', { id: u(7), ...B, user_id: owner, title: 'Coffee prices in winter', messages: [], created_at: iso(5000) })
await db.put('aria_business_memory', { id: u(8), ...B, kind: 'house_rule', content: 'Never discount coffee on Saturdays', source_type: 'owner_stated', source_conversation_id: u(7), importance: 9, confidence: 1, is_active: true, created_at: iso(5000) })
await db.put('aria_standing_rules', { id: u(9), ...B, memory_id: u(8), effect: 'deny', domains: ['growth'], action_kinds: [], scope: {}, status: 'active', proposed_by: 'owner', confirmed_by: owner, valid_from: iso(5000), fire_count: 2, created_at: iso(5000) })
const kept = (key, state, x = {}) => ({ key, state, rows: 240, broken: 0, examples: [], at: iso(600), ...x })
await db.put('agent_settings', { ...B, agent_type: 'data_checks', enabled: false, updated_at: iso(600), config: { at: iso(600), cursors: {}, results: [kept('payments_add_up', 'holds'), kept('refund_within_sale', 'broken', { broken: 1, examples: [{ ref: 'x', says: 'Sale S-1042: sold for $18.00, refunded $21.00' }] }), kept('one_open_register', 'holds'), kept('points_add_up', 'unknown')] } })
// Half a year of the same Mondays and Thursdays for one casual.
const cas = people[1]; await db.patch('staff_members', `id=eq.${cas.id}`, { employment_type: 'casual', start_date: '2025-02-01' }); await db.del('pos_rosters', 'id=not.is.null')
const site = (await db.rows('pos_outlets'))[0], today = ymd(), monday = (() => { const d = new Date(today + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return d })()
for (let w = 1; w <= 26; w++) { const day = k => { const d = new Date(monday); d.setUTCDate(d.getUTCDate() - 7 * w + k); return d.toISOString().slice(0, 10) }
  await db.put('pos_rosters', { id: u(1000 + w), ...B, outlet_id: site.id, week_start: day(0), published: true, status: 'published', shifts: [0, 3].map(k => ({ id: `w${w}-${k}`, staff_member_id: cas.id, staff_name: cas.first_name, start_time: `${day(k)}T08:00:00`, end_time: `${day(k)}T14:00:00`, break_minutes: 30, role: 'Barista', hours: 5.5 })) }) }

let bad = 0, n = 0
const look = async (p, name) => { await p.waitForTimeout(600); await p.screenshot({ path: `${out}/${String(++n).padStart(2, '0')}-${name}.png`, fullPage: true })
  const wrong = await p.evaluate(() => { const main = document.querySelector('main') ?? document.body, t = main.innerText, w = document.documentElement.scrollWidth - innerWidth, r = []
    if (w > 1) r.push(w + 'px too wide'); const odd = t.match(/\bundefined\b|\bNaN\b|\[object Object\]|Invalid Date/g); if (odd) r.push('raw words ' + odd)
    const slides = e => { for (let x = e; x && x !== main; x = x.parentElement) if (/auto|scroll/.test(getComputedStyle(x).overflowX)) return true; return false } // a row that is meant to be swiped
    for (const e of main.querySelectorAll('section button, section a, section p, section li')) { if (slides(e)) continue; const b = e.getBoundingClientRect(); if (b.width && (b.right > innerWidth + 1 || b.left < -1)) r.push('cut off: ' + (e.textContent || '').slice(0, 40)); if (e.tagName === 'BUTTON' && b.height && b.height < 43) r.push('small button: ' + e.textContent.slice(0, 30)) }
    return r })
  if (wrong.length) { bad++; console.log('LOOK', name, wrong.slice(0, 5).join(' | ')) } }
const step = async (p, name, f) => { try { await f(); console.log('ok  ', name) } catch (e) { bad++; console.log('FAIL', name, '::', String(e.message).split('\n').slice(0, 5).join(' ')) } await look(p, name.replace(/\W+/g, '-').slice(0, 44)).catch(e => console.log('no picture', String(e.message).slice(0, 80))) }
const arrive = async (w, path, words) => { for (let i = 0; ; i++) { await w.go(path); try { await w.p.getByText(words).first().waitFor({ timeout: 90000 }); return } catch (e) { if (i === 2) throw e } } }
const open = async size => { const s = await (await fetch(FAKE + '/__session')).json(), w = await browser(BASE, FAKE, size, s); w.p.on('pageerror', x => console.log('     page error:', x.message.slice(0, 200))); w.p.setDefaultTimeout(30000); await w.p.addInitScript(l => { try { localStorage.setItem('aria-theme', l) } catch {} }, opt('look', 'dark')); await w.p.addInitScript(() => addEventListener('DOMContentLoaded', () => { const x = document.createElement('style'); x.textContent = 'nextjs-portal{display:none}'; document.head.append(x) })); return w }
const slug = biz.slug
for (const size of (opt('size', 'phone,desk')).split(',')) {
  const w = await open(size), p = w.p, t = async x => { const e = p.getByText(x).first(); await e.waitFor(); await e.evaluate(n => n.scrollIntoView({ block: 'center' })) } // the page scrolls inside itself, so a full-page picture shows the top only
  await step(p, size + ' who is doing what', async () => { await arrive(w, '/dashboard/agents/now', 'Waiting for you'); await t(/Reorder agent → You/); await t('Comparing the three suppliers'); await t('The Closer') })
  await step(p, size + ' two answers', async () => { await arrive(w, '/dashboard/approvals', 'The price of Latte'); await t('Charge $4.50'); await t('Charge $5.50') })
  await step(p, size + ' your records', async () => { await arrive(w, '/dashboard/system-health', 'Your records'); await t('No, 1'); await t('Not read'); await t(/refunded \$21.00/); await t('Not yet') })
  await step(p, size + ' casual weeks', async () => { await arrive(w, '/dashboard/staff', 'Casual staff with regular weeks'); await t(/26 of the last 26 weeks/); await t(/Check with Fair Work or your adviser/); await p.locator('section[aria-label="Casual staff with regular weeks"]').screenshot({ path: `${out}/casual-card-${size}.png` }) })
  await step(p, size + ' rules and the number', async () => { await arrive(w, `/owner/${slug}/autopilot`, 'Never discount coffee on Saturdays'); await t('Coffee prices in winter'); await t('At most this many a day') })
  await w.close()
}
if (opt('look', 'dark') === 'light') { console.log(bad ? `${bad} to look at` : 'all good'); process.exit(bad ? 1 : 0) } // pictures only
const w = await open('phone'), p = w.p
await step(p, 'stop: asks first', async () => { await arrive(w, '/dashboard/agents/now', 'Stop everything'); await p.getByRole('button', { name: 'Stop everything' }).click(); await p.getByText('What has already gone out cannot be taken back.').waitFor() })
await step(p, 'stop: stopped, and what had happened', async () => { await p.getByRole('button', { name: 'Yes, stop everything' }).click(); await p.getByText(/You stopped everything at/).waitFor(); await p.getByText(/Stopped “Compare what our three milk suppliers charge”/).waitFor(); await p.getByText(/Replied to a review/).first().waitFor(); const s = (await db.rows('aria_user_tasks')).find(x => x.id === u(1)).status; if (s !== 'cancelled') throw new Error('the job is ' + s) })
await step(p, 'stop: start again', async () => { await p.getByRole('button', { name: 'Start again' }).click(); await p.getByRole('button', { name: 'Stop everything' }).waitFor() })
await step(p, 'two answers: settled', async () => { await arrive(w, '/dashboard/approvals', 'The price of Latte'); await p.locator('div').filter({ hasText: /^Charge \$5.50/ }).getByRole('button', { name: 'Go with this' }).click(); await p.getByText('The other one is put away').waitFor(); await p.getByText('Drop the price of the latte').waitFor({ state: 'detached' }); const a = (await db.rows('aria_autopilot_actions')).find(x => x.id === u(3)).status; if (a !== 'dismissed') throw new Error('the other is ' + a) })
await step(p, 'casual: looked at', async () => { await arrive(w, '/dashboard/staff', 'Casual staff with regular weeks'); await p.getByRole('button', { name: 'I have looked at this' }).click(); await p.getByText('Casual staff with regular weeks').waitFor({ state: 'detached' }) })
await step(p, 'phone: an answer with no signal is kept', async () => { await arrive(w, `/owner/${slug}/decisions`, 'Reorder oat milk from Milk Co'); await w.c.setOffline(true); await p.getByText('Reorder oat milk from Milk Co').first().click(); await p.getByRole('button', { name: 'Decline' }).click(); await p.getByText('Your no is kept on this phone').waitFor() })
await step(p, 'phone: the signal is back and it goes', async () => { await w.c.setOffline(false); await p.getByText('1 answer sent.').waitFor(); await p.getByText('Your no is kept on this phone').waitFor({ state: 'detached' }); const a = (await db.rows('aria_autopilot_actions')).find(x => x.id === u(4)).status; if (a !== 'rejected') throw new Error('it is ' + a) })
await w.close()
console.log(bad ? `${bad} to look at` : 'all good'); process.exit(bad ? 1 : 0)
