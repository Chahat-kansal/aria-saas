#!/usr/bin/env node
/**
 * M24 — the durable engine on a bench: a real production build, the SDK's own file-based engine, and a pretend database that lives in this file.
 * Nothing leaves the machine: every key is absent or made up, so no message, no model call and no shop is touched.
 *
 *   build with NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54499, then:   node scripts/durable-bench.mjs        (add `crash` for part 4 alone)
 *
 * What it does that a unit test cannot: starts the same job twice through real HTTP, closes the "phone" in the middle of a plan, and kills the
 * server in the middle of a job that must not run twice.
 */
import http from 'node:http'
import { spawn } from 'node:child_process'
import { rmSync, writeFileSync } from 'node:fs'
import { setTimeout as wait } from 'node:timers/promises'

const DB = 54499, APP = 3299, BASE = `http://127.0.0.1:${APP}`, SECRET = 'bench-secret'
const U = '00000000-0000-4000-8000-000000000001', B = '00000000-0000-4000-8000-000000000002', P = '00000000-0000-4000-8000-000000000003'
const jwt = [{ alg: 'HS256' }, { sub: U, exp: 4102444800, role: 'authenticated' }].map(x => Buffer.from(JSON.stringify(x)).toString('base64url')).join('.') + '.x'
const user = { id: U, aud: 'authenticated', email: 'o@example.com', app_metadata: {}, user_metadata: {} }
const cookie = 'sb-127-auth-token=base64-' + Buffer.from(JSON.stringify({ access_token: jwt, refresh_token: 'r', token_type: 'bearer', expires_in: 9e8, expires_at: 4102444800, user })).toString('base64url')

// ── the pretend database ──
const step = (i, type, data = {}, stepup = false) => ({ id: `00000000-0000-4000-8000-0000000001${String(i).padStart(2, '0')}`, business_id: B, plan_id: P, step_index: i, title: 'Step ' + i, description: '', status: 'pending', kind: 'plan_step', action_type: type, action_data: data, domain: 'supply', requires_stepup: stepup, outcome_note: null, outcome_data: null, resolved_at: null, created_at: '2026-12-26T00:00:00Z' })
const T = {
  businesses: [{ id: B, user_id: U, name: 'Bench', timezone: 'Australia/Melbourne' }],
  aria_plans: [{ id: P, business_id: B, conversation_id: null, request: 'Sort the oat milk', title: 'Oat milk', status: 'approved', unplannable_reason: null, report: null, created_at: '2026-12-26T00:00:00Z', approved_at: '2026-12-26T00:01:00Z', approved_by: U, completed_at: null }],
  aria_autopilot_actions: [step(1, 'read_revenue_day', { date: '2026-12-25' }), step(2, 'adjust_stock', { product_name: 'Oat milk', adjust_type: 'set', quantity: 4 }), step(3, 'create_promotion', {}, true)],
}
const seen = []                       // every request: 'PATCH table'
const hold = new Map()                // 'GET table' → ms to sit on the answer
const refuse = new Map()              // 'PATCH table' → how many times to answer 500
const count = w => seen.filter(s => s === w).length
const cmp = { eq: (a, b) => String(a) === b, is: (a, b) => (b === 'null' ? a == null : String(a) === b), in: (a, b) => b.slice(1, -1).split(',').map(x => x.replace(/^"|"$/g, '')).includes(String(a)), lt: (a, b) => a != null && a < b, lte: (a, b) => a != null && a <= b, gt: (a, b) => a != null && a > b, gte: (a, b) => a != null && a >= b, neq: (a, b) => String(a) !== b }
const db = http.createServer(async (req, res) => {
  let body = ''; for await (const c of req) body += c
  const url = new URL(req.url, 'http://x'), send = (code, v) => { res.writeHead(code, { 'content-type': 'application/json', 'content-range': `0-${Array.isArray(v) ? v.length : 0}/*` }); res.end(JSON.stringify(v)) }
  if (url.pathname.startsWith('/auth/v1/user')) return send(200, user)
  const table = url.pathname.replace('/rest/v1/', ''), what = req.method + ' ' + table
  seen.push(what)
  if (hold.has(what)) await wait(hold.get(what))
  if ((refuse.get(what) ?? 0) > 0) { refuse.set(what, refuse.get(what) - 1); return send(500, { message: 'bench says no' }) }
  let rows = (T[table] ?? []).filter(r => [...url.searchParams].every(([k, v]) => { const m = /^(eq|is|in|lt|lte|gt|gte|neq)\.(.*)$/.exec(v); return !m || !(k in r) || cmp[m[1]](r[k], m[2]) }))
  if (req.method === 'PATCH') rows.forEach(r => Object.assign(r, JSON.parse(body)))
  if (req.method === 'POST') rows = []
  rows = rows.map(r => ({ ...r }))
  if (String(req.headers.accept).includes('vnd.pgrst.object')) return rows.length === 1 ? send(200, rows[0]) : send(406, { code: 'PGRST116', message: rows.length + ' rows', details: 'The result contains 0 rows' })
  return send(200, rows)
}).listen(DB, '127.0.0.1')

// ── the app ──
const DATA = '/tmp/durable-bench-data'
rmSync(DATA, { recursive: true, force: true })
let app, log = ''
async function up(env = {}) {
  app = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '-p', String(APP), '-H', '127.0.0.1'], {
    env: { PATH: process.env.PATH, HOME: process.env.HOME, NODE_ENV: 'production', PORT: String(APP), NEXT_PUBLIC_SUPABASE_URL: `http://127.0.0.1:${DB}`, NEXT_PUBLIC_SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'service', NEXT_PUBLIC_APP_URL: BASE, CRON_SECRET: SECRET, WORKFLOW_TARGET_WORLD: 'local', WORKFLOW_LOCAL_DATA_DIR: DATA, NODE_OPTIONS: '--max-old-space-size=2048', ...env },
  })
  for (const s of [app.stdout, app.stderr]) s.on('data', d => { log += d })
  for (let i = 0; i < 90; i++) { if (await fetch(BASE + '/api/cron/durable-check').then(r => r.status === 401, () => false)) return; await wait(1000) }
  throw new Error('the app did not come up\n' + log.slice(-3000))
}
const down = async sig => { app.kill(sig); await new Promise(r => app.once('exit', r)) }
const cron = path => fetch(BASE + '/api/cron/' + path, { headers: { authorization: 'Bearer ' + SECRET } }).then(async r => ({ status: r.status, ...(await r.json()) }))
const run = signal => fetch(`${BASE}/api/aria/works/plan/${P}/run`, { method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body: JSON.stringify({ business_id: B }), signal }).then(async r => ({ status: r.status, ...(await r.json()) }))
const until = async (what, f, s = 120) => { for (let i = 0; i < s * 2; i++) { if (f()) return true; await wait(500) } console.log('  gave up waiting for: ' + what); return false }
const linesOf = d => [...log.matchAll(new RegExp(`\\[cron-dispatch:${d}\\] (\\{.*\\})`, 'g'))].map(m => JSON.parse(m[1]))
const fresh = () => { Object.assign(T.aria_plans[0], { id: P.replace(/3$/, '4'), status: 'approved', report: null, completed_at: null }); T.aria_autopilot_actions = [1, 2, 3].map(i => ({ ...T.aria_autopilot_actions[i - 1], plan_id: P.replace(/3$/, '4'), status: 'pending', outcome_note: null, outcome_data: null, resolved_at: null })) }
let bad = 0
const say = (ok, what, more = '') => { if (!ok) bad++; console.log((ok ? '✓ ' : '✗ ') + what + (more ? '  ' + more : '')) }

try {
  await up({ ARIA_DURABLE: 'local' })
  const check = await cron('durable-check')
  say(check.status === 200 && check.ok, 'the engine runs, and the same token started again is refused', JSON.stringify([check.first, check.second?.state, check.result]))

  const all = process.argv[2] !== 'crash'
  if (all) {
  // 1 · a cron delivered twice, with a job that fails the first time and may be tried again
  refuse.set('PATCH pos_online_orders', 1)
  const [a, b] = await Promise.all([cron('dispatch/h23'), cron('dispatch/h23')])
  say([a.engine, b.engine].sort().join() === 'duplicate,started' && a.run_id === b.run_id, 'h23 delivered twice is one run', `${a.engine} ${b.engine} ${a.run_id}`)
  await until('h23', () => linesOf('h23').length > 0, 150)
  const h23 = linesOf('h23')
  say(h23.length === 1 && h23[0].ran.length === 3 && h23[0].ran.every(r => r.ok), 'its three jobs ran, once', JSON.stringify(h23[0]?.ran))
  say(count('PATCH pos_online_orders') === 2, 'the harmless job that was refused got a second go', count('PATCH pos_online_orders') + ' tries')
  say(count('GET aria_user_tasks') === 1, 'the job that may not be repeated was asked for once', count('GET aria_user_tasks') + ' time')

  // 2 · a plan, two taps, and the phone closed after a second
  hold.set('GET pos_sales', 6_000)
  const phone = new AbortController()
  const first = run(phone.signal).catch(e => ({ closed: e.name }))
  await wait(700)
  const second = await run()
  phone.abort()
  say((await first).closed === 'AbortError' && second.ran === false && /already running/.test(second.note), 'the second tap is told it is already running; the first phone is closed', second.note)
  hold.set('GET pos_sales', 25_000)
  await until('the plan', () => T.aria_plans[0].status === 'reported')
  say(T.aria_plans[0].status === 'reported', 'the plan went on to the end without anybody there', JSON.stringify(T.aria_plans[0].report))
  say(T.aria_autopilot_actions[2].status === 'pending' && T.aria_autopilot_actions[2].resolved_at === null, 'the step that waits for the owner is still waiting, untouched')

  // 3 · a plan that takes longer than the request waits
  fresh()
  const long = await fetch(`${BASE}/api/aria/works/plan/${P.replace(/3$/, '4')}/run`, { method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body: JSON.stringify({ business_id: B }) }).then(r => r.json())
  say(long.ran && long.running === true && !!long.run_id && long.report === null, 'after 20 seconds the request says it is still going', JSON.stringify({ running: long.running, outcomes: long.outcomes?.map(o => [o.step_index, o.result]) }))
  await until('the long plan', () => T.aria_plans[0].status === 'reported')
  say(T.aria_plans[0].status === 'reported', 'and it finishes')
  hold.clear()
  }

  // 4 · the server dies in the middle of a job that must not run twice
  hold.set('GET business_subscriptions', 60_000)
  const h09 = await cron('dispatch/h09')
  await until('trial-warnings', () => count('GET business_subscriptions') > 0)
  await down('SIGKILL'); hold.clear(); log = ''
  // Vercel's queue comes back by itself. The file-based one keeps its queue in memory, so somebody has to tell it to look for unfinished runs.
  writeFileSync('/tmp/durable-bench-recover.mjs', `if (process.argv[1]?.endsWith('next')) setTimeout(async () => { const { createWorld } = await import(${JSON.stringify(new URL('../node_modules/@workflow/world-local/dist/index.js', import.meta.url).href)}); await createWorld().start() }, 6000)`)
  await up({ ARIA_DURABLE: 'local', NODE_OPTIONS: '--max-old-space-size=2048 --import=/tmp/durable-bench-recover.mjs' })
  await until('h09 after the crash', () => linesOf('h09').length > 0, 240)
  const after = linesOf('h09')[0]
  say(count('GET business_subscriptions') === 1, 'killed in the middle of trial-warnings: it is not run again', count('GET business_subscriptions') + ' time · ' + JSON.stringify(after?.ran.find(r => r.job === 'trial-warnings')))
  say(after?.ran.length === h09.count && after.ran.at(-1).job === 'proactive-tick' && after.ran.at(-1).ok, 'and the jobs behind it still run', JSON.stringify(after?.ran.map(r => [r.job, r.ok])))
  await down('SIGTERM')

  // 5 · no engine
  if (all) {
  seen.length = 0; log = ''; fresh(); T.aria_plans[0].id = P; T.aria_autopilot_actions.forEach(s => { s.plan_id = P })
  await up()
  const old = await cron('dispatch/h23')
  say(old.engine === 'unavailable' && old.ran?.length === 3 && old.ran.every(r => r.ok), 'without the engine the dispatcher runs them itself', JSON.stringify(old.ran))
  say(/\[durable\] cron:h23:.*unavailable.*Doing the work here instead, as before\./.test(log), 'and says so in the log', log.split('\n').find(l => l.includes('[durable]')))
  const here = await run()
  say(here.ran && !here.running && here.stored?.plan?.status === 'reported', 'and so does a plan', JSON.stringify(here.summary))
  }
} catch (e) { bad++; console.log('✗ ' + e.stack) } finally {
  if (process.env.BENCH_LOG) console.log(log)
  app?.kill('SIGKILL'); db.close(); db.closeAllConnections()
  console.log(bad ? `${bad} WRONG` : 'ALL RIGHT'); process.exitCode = bad ? 1 : 0
}
