// MS-GOALS — a yes that is asked again, what came of it, goals checked weekly, a standing check offered once, one report of several jobs, a checklist, rules
// drafted from the till and a correction that becomes a rule, in the real app on the pretend shop.
// bash scripts/phone-pass/start.sh &   then   node scripts/phone-pass/goals-flow.mjs --out <dir>
import { mkdirSync } from 'node:fs'
import { browser, database } from '../team-bars/lib.mjs'
const opt = (k, d) => { const i = process.argv.indexOf('--' + k); return i < 0 ? d : process.argv[i + 1] }
const out = opt('out', '/tmp/goals-flow'), BASE = opt('base', 'http://127.0.0.1:3199'), FAKE = opt('fake', 'http://127.0.0.1:54399')
mkdirSync(out, { recursive: true }); const db = database(FAKE); await db.reset()
const biz = (await db.rows('businesses'))[0], owner = biz.user_id, B = { business_id: biz.id }
const u = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`, iso = m => new Date(Date.now() - m * 60000).toISOString(), DAY = 1440
const ymd = (n = 0) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Melbourne' }).format(new Date(Date.now() + n * 864e5))
const monday = (() => { const d = new Date(ymd() + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return d.toISOString().slice(0, 10) })()
for (const t of ['agent_decisions', 'aria_autopilot_actions', 'aria_user_tasks', 'aria_task_outputs', 'purchase_order_drafts', 'aria_business_memory', 'aria_conversations', 'aria_goals', 'pos_purchase_orders', 'aria_action_log', 'aria_actions']) await db.del(t, 'id=not.is.null')
await db.del('agent_settings', 'business_id=not.is.null')
const product = (await db.rows('pos_products'))[0]
const act = (n, title, x = {}) => db.put('aria_autopilot_actions', { id: u(n), ...B, title, status: 'pending', kind: 'idea', domain: 'growth', priority: 'routine', created_at: iso(n), action_data: {}, ...x })
await act(3, 'Order oat milk from Milk Co', { kind: 'purchase_order', domain: 'supply', description: 'Selling 3 a day and 8 left.', action_data: { lines: [{ product_id: product.id, product_name: 'Oat milk', qty: 24 }] } })
await act(4, 'Post the new winter menu', { kind: 'reel_schedule', category: 'marketing', status: 'approved', approved_at: iso(30 * DAY), resolved_at: iso(30 * DAY), created_at: iso(31 * DAY) })
await act(5, 'Give Sam Friday off', { kind: 'leave_request', domain: 'people', status: 'approved', approved_at: iso(20 * DAY), created_at: iso(21 * DAY) })
await act(6, 'Win back 12 regulars', { kind: 'winback_campaign', category: 'marketing', status: 'executed', executed_at: iso(3 * DAY), approved_at: iso(3 * DAY), created_at: iso(4 * DAY) })
await act(7, 'Roster changed after the cost card', { kind: 'roster_edit_after_price', domain: 'people', status: 'executed', executed_at: iso(10 * DAY), created_at: iso(10 * DAY), action_data: { week_start: ymd(-7), v20: { before: { cost_cents: 412050 }, after: { cost_cents: 388000 } } } })
const goal = (n, title, x) => db.put('aria_goals', { id: u(n), ...B, title, instructions: null, baseline_value: null, period_start: ymd(-21), period_end: null, status: 'active', created_by: owner, created_at: iso(21 * DAY), updated_at: iso(DAY), ...x })
await goal(20, 'Keep food cost under 30%', { target_metric: 'custom', target_value: 30, target_unit: 'pct' }); await goal(21, 'Lift takings', { target_metric: 'revenue', target_value: 40000, target_unit: 'aud' })
const check = (value, usual, x = {}) => ({ on: monday, from: ymd(-7), to: ymd(-1), value, usual, usual_is: 'the four weeks before you set this goal', better: false, behind: true, why: null, ...x })
await db.put('agent_settings', { ...B, agent_type: 'goal_checks', enabled: false, updated_at: iso(600), config: { goals: { [u(20)]: { measure: 'food_cost_pct', checks: [check(null, null, { why: 'only 62% of what was sold has a real cost on file, and it needs 80%. Add what you pay for the rest on their product pages' })] }, [u(21)]: { checks: [check(8120.5, 9340.25)] } } } })
const job = (n, title, x = {}) => db.put('aria_user_tasks', { id: u(n), ...B, title, task_prompt: title, status: 'done', steps: [], created_at: iso(50 - n + 30), enabled: true, notify_email: false, created_by: 'owner', spec: { goal_id: u(21), batch: 'b1', asked: ['Compare our milk suppliers', 'Find our quietest hours', 'Write a winter offer'] }, ...x })
const made = (n, text) => db.put('aria_task_outputs', { id: u(n), ...B, title: 'x', task_prompt: 'x', output_kind: 'document', status: 'ready', data_snapshot: { text }, created_at: iso(20) })
await made(40, '| Milk a week | $310.00 |\n\nMilk Co is the dearest of the three.'); await made(41, 'Tuesday 2 pm to 4 pm is the quietest.\n\n- **Milk a week:** $295.00')
await job(30, 'Compare our milk suppliers', { output_id: u(40) }); await job(31, 'Find our quietest hours', { output_id: u(41) }); await job(32, 'Write a winter offer', { status: 'failed', error_message: 'Aria’s AI service was too busy. Try again in a few minutes.' })
for (let w = 1; w <= 4; w++) await db.put('pos_purchase_orders', { id: u(60 + w), ...B, status: 'received', source: null, total: 100, created_at: new Date(Date.parse(ymd(-7 * w) + 'T02:00:00Z')).toISOString() })
await db.put('aria_conversations', { id: u(70), ...B, user_id: owner, title: 'When the milk comes', messages: [], created_at: iso(5000), is_incognito: false })
const mem = (n, kind, content, x = {}) => db.put('aria_business_memory', { id: u(n), ...B, kind, content, topic: 'suppliers', importance: 7, confidence: .9, is_active: true, reference_count: 2, sensitivity: 'normal', created_at: iso(9 * DAY), ...x })
await mem(80, 'fact', 'Milk comes on Monday', { source_type: 'conversation', source_conversation_id: u(70) }); await mem(81, 'pattern', 'Saturday is the busiest day', { source_type: 'signal' })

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
  const w = await open(size), p = w.p, t = async x => { const e = p.getByText(x).first(); await e.waitFor(); await e.evaluate(n => n.scrollIntoView({ block: 'center' })) }
  await step(p, size + ' waiting on you, and an offer', async () => { await arrive(w, '/dashboard/approvals', 'Order oat milk from Milk Co'); await t('Want this done for you?'); await t(/You have counted and closed the till on/) })
  await step(p, size + ' after you said yes', async () => { await arrive(w, '/dashboard/approvals/after', 'Post the new winter menu'); await t('Nothing the till records would show this one.'); await t('$4,120.50'); await t(/Counted on/) })
  await step(p, size + ' goals', async () => { await arrive(w, '/dashboard/aria/goals', 'Keep food cost under 30%'); await t(/cannot be measured, because only 62%/); await t(/Usual is \$9,340.25/); await p.getByText('Lift takings').first().click(); await p.getByRole('button', { name: 'Read these 3 as one report' }).click(); await t('2 of 3 jobs are in it.'); await t(/Two answers for “milk a week”/) })
  await step(p, size + ' checklist', async () => { await arrive(w, '/dashboard/aria/checklist', 'Use a checklist you already have'); await p.getByLabel('The list').fill('Closing list\n- Count the till\n- Wipe the machine\n- Lock the back door'); await p.getByRole('button', { name: 'Turn it into steps' }).click(); await t('3 steps, one on each line') })
  await step(p, size + ' memory', async () => { await arrive(w, '/dashboard/aria/memory', 'Milk comes on Monday'); await t('When the milk comes'); await t(/Aria saw it in your records/) })
  await w.close()
}
const w = await open('phone'), p = w.p
await step(p, 'asked again: it changed while the page was open', async () => { await arrive(w, '/dashboard/approvals', 'Order oat milk from Milk Co'); await db.patch('aria_autopilot_actions', `id=eq.${u(3)}`, { description: 'Selling 5 a day and 2 left.' })
  await p.locator('li').filter({ hasText: 'Order oat milk' }).getByRole('button', { name: 'Approve' }).click(); await p.getByText(/This changed after you opened it/).first().waitFor(); await p.getByText(/You saw: Selling 3 a day/).first().waitFor(); const r = (await db.rows('aria_autopilot_actions')).find(x => x.id === u(3)); if (r.status !== 'pending') throw new Error('it was ' + r.status) })
await step(p, 'a second order for the same item: told, then done', async () => { await db.put('agent_settings', { ...B, agent_type: 'write_claims', enabled: false, updated_at: iso(1), config: { claims: [{ key: 'order:' + product.id, ref: 'draft:x', about: 'ordering Oat milk', says: 'order 12', who: 'Weekly order', at: iso(2) }] } })
  const b = p.locator('li').filter({ hasText: 'Order oat milk' }).getByRole('button', { name: 'Approve' }); await arrive(w, '/dashboard/approvals', 'Order oat milk from Milk Co'); await b.click(); await p.getByText(/You already said yes to ordering Oat milk/).first().waitFor(); await look(p, 'second-order'); await b.click(); await p.getByText('Order oat milk from Milk Co').waitFor({ state: 'detached', timeout: 20000 }).catch(() => {}); const r = (await db.rows('aria_autopilot_actions')).find(x => x.id === u(3)); if (r.status !== 'approved') throw new Error('it was ' + r.status) })
await step(p, 'the offer: no is kept', async () => { await p.getByRole('button', { name: 'No, don’t ask again' }).click(); await p.getByText('You will not be asked this again').waitFor(); await arrive(w, '/dashboard/approvals', 'Waiting on you'); await p.waitForTimeout(3000); if (await p.getByText('Want this done for you?').count()) throw new Error('asked again') })
await step(p, 'the checklist goes to staff', async () => { await arrive(w, '/dashboard/aria/checklist', 'Use a checklist you already have'); await p.getByLabel('The list').fill('Night list\n- Count the till\n- Lock the back door'); await p.getByRole('button', { name: 'Turn it into steps' }).click(); await p.getByLabel('Whose list is it?').selectOption('close'); await p.getByRole('button', { name: 'Give it to staff' }).click(); await p.getByText(/It shows on their next shift/).waitFor() })
await step(p, 'a correction becomes the rule', async () => { await arrive(w, '/dashboard/aria/memory', 'Milk comes on Monday'); await p.locator('#memory-' + u(80)).getByRole('button', { name: 'Edit' }).click(); await p.getByLabel('Edit memory').fill('Milk comes on Tuesday'); await p.getByRole('button', { name: 'Make it a rule' }).click(); await p.getByText(/Saved as a house rule/).first().waitFor(); const r = (await db.rows('aria_business_memory')).find(x => x.content === 'Milk comes on Tuesday'); if (r?.kind !== 'house_rule') throw new Error('not a rule') })
await w.close()
console.log(bad ? `${bad} to look at` : 'all good'); process.exit(bad ? 1 : 0)
