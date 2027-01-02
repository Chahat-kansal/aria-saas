import { readFileSync } from 'node:fs'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { schemaDb, type SchemaDb } from '@/lib/testing/schema-db'

// M11P3 + G3 — the real stop, the real switch, the real campaign sender and the real feed, over a database that answers like the live one.
const h = vi.hoisted(() => ({ db: null as unknown as SchemaDb, user: 'owner' as string | null, texts: [] as string[], onText: null as null | (() => Promise<unknown>) }))
const client = { from: (t: string) => h.db.from(t), auth: { getUser: async () => ({ data: { user: h.user ? { id: h.user } : null } }) } }
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: client }))
vi.mock('@/lib/supabase-server', () => ({ createServerSupabaseClient: () => client }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, f: unknown) => f }))
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Melbourne' }))
vi.mock('@/lib/clicksend', () => ({ sendSMS: async (to: string) => { h.texts.push(to); await h.onText?.(); return { ok: true } } }))
vi.mock('@/lib/marketing/reach', async o => ({ ...(await o<object>()), smsAudience: async () => ({ people: Array.from({ length: 40 }, (_, i) => ({ id: 'c' + i, name: 'P', phone: '04' + i })), left_out: {} }) }))

const { stopEverything, startAgain, ariaStopped, stoppedShops, readStop } = await import('./stop-all')
const { agentOn } = await import('@/lib/agents/switch')
const { buildFeed, readFeed } = await import('./who-feed')
const { runCampaign, sendDueCampaigns } = await import('@/lib/marketing/campaign-send')
const { GET, POST } = await import('@/app/api/aria/who/route') as unknown as { GET: () => Promise<Response>; POST: (r: Request) => Promise<Response> }

const NOW = new Date(), iso = (m: number) => new Date(NOW.getTime() - m * 60_000).toISOString()
const job = (id: string, status: string, x: object = {}) => ({ id, business_id: 'a', title: 'Job ' + id, task_prompt: 'x', status, schedule: null, enabled: true, steps: [{ label: 'Reading your sales', state: 'done' }, { label: 'Writing it up', state: 'active' }, { label: 'Checking', state: 'pending' }], spec: {}, created_at: iso(5), started_at: iso(4), completed_at: null, last_run_at: null, error_message: null, ...x })
beforeEach(() => {
  h.user = 'owner'; h.texts = []; h.onText = null
  h.db = schemaDb({
    businesses: [{ id: 'a', user_id: 'owner', is_active: true, name: 'A' }, { id: 'b', user_id: 'other', is_active: true, name: 'B' }],
    aria_user_tasks: [job('1', 'running'), job('2', 'queued', { steps: [] }), job('3', 'done', { completed_at: NOW.toISOString() }), { ...job('9', 'running'), business_id: 'b' }],
    aria_autopilot_actions: [{ id: 'x1', business_id: 'a', title: 'Order milk', status: 'executed', agent_type: 'reorder', executed_at: NOW.toISOString(), created_at: iso(1), resolved_at: null, expires_at: null, action_data: {} }],
    campaign_recipients: [{ business_id: 'a', status: 'pending', error_message: null, campaign_id: 'k', customer_id: 'c1' }], social_posts: [{ business_id: 'a', status: 'scheduled' }], agent_settings: [], pos_rosters: [], staff_shifts: [], campaigns: [], pos_users: [], user_active_business: [],
  } as never)
})

describe('stop everything', () => {
  it('ends this shop’s jobs, says how far each got and what had already happened, and leaves the next shop alone', async () => {
    const d = await stopEverything('a', 'owner', NOW)
    expect(d.report).toMatchObject({ jobs: [{ title: 'Job 1', got_to: 'Writing it up', steps_done: 1, steps: 3 }, { title: 'Job 2', steps_done: 0 }], waiting_texts: 1, held_posts: 1, not_read: [] })
    expect(d.report!.done_today.map(x => x.what).sort()).toEqual(['Made: Job 3', 'Order milk'])
    expect(h.db.tables.aria_user_tasks.map(t => t.status)).toEqual(['cancelled', 'cancelled', 'done', 'running'])
    expect(await agentOn('a', 'reorder')).toBe(false); expect(await agentOn('b', 'reorder')).toBe(true)
    expect([...(await stoppedShops(['a', 'b']))]).toEqual(['a'])
  })
  it('the stop is saved before anything is ended, so nothing starts in between', async () => {
    await stopEverything('a', 'owner', NOW)
    const order = h.db.calls.filter(c => c.op !== 'select').map(c => c.table)
    expect(order[0]).toBe('agent_settings'); expect(order).toContain('aria_user_tasks')
  })
  it('pressed twice, the first answer stands; start again lets everything run', async () => {
    const first = await stopEverything('a', 'owner', NOW)
    expect((await stopEverything('a', 'owner', new Date(NOW.getTime() + 60_000))).report).toEqual(first.report)
    await startAgain('a')
    expect(await ariaStopped('a')).toBe(false); expect(await agentOn('a', 'reorder')).toBe(true)
  })
  it('when it cannot be read, nothing runs by itself', async () => {
    h.db.fail['agent_settings:select'] = 'down'
    expect(await ariaStopped('a')).toBe(true); await expect(stoppedShops(['a'])).rejects.toThrow()
  })
  it('a job that could not be ended is said, not hidden', async () => {
    h.db.fail['aria_user_tasks:update'] = 'down'
    expect((await stopEverything('a', 'owner', NOW)).report!.not_read).toContain('the jobs that were running')
  })
})

describe('texts', () => {
  const camp = { id: 'k', business_id: 'a', status: 'active', message: 'hi', channel: 'sms', target_type: 'all', recipients_count: 40, scheduled_at: iso(10), sent_at: iso(9), error: null, completed_at: null, name: 'K', type: 'promotion' }
  it('pressed while texts are going, the rest are held and can carry on', async () => {
    h.db.tables.campaigns = [camp]
    h.db.tables.campaign_recipients = Array.from({ length: 40 }, (_, i) => ({ id: 'r' + i, campaign_id: 'k', customer_id: 'c' + i, business_id: 'a', status: 'pending', error_message: null }))
    const real = Date.now(); let t = real
    const spy = vi.spyOn(Date, 'now').mockImplementation(() => t)
    h.onText = async () => { if (h.texts.length === 5) { t += 10_000; await stopEverything('a', 'owner', new Date(real + 5_000)) } }
    const r = await runCampaign(camp as never, { name: 'A' }, real + 1e7); spy.mockRestore()
    expect(r).toMatchObject({ stopped: true, stopped_by_you: true, more: false })
    expect(h.texts.length).toBeLessThan(12); expect(r.left).toBe(40 - h.texts.length)
    expect(h.db.tables.campaigns[0].error).toBeNull() // not "your text account refused"
  })
  it('the five-minute job does not start a campaign for a stopped shop', async () => {
    h.db.tables.campaigns = [camp]; await stopEverything('a', 'owner', NOW); h.texts = []
    await sendDueCampaigns(Date.now() + 10_000); expect(h.texts).toEqual([])
  })
})

it('every timed job that acts for a shop asks first', () => {
  const root = __dirname + '/../../'
  for (const f of ['app/api/cron/standing-jobs-scan/route.ts', 'app/api/cron/marketing-automations/route.ts', 'app/api/cron/loyalty-birthday/route.ts', 'app/api/cron/loyalty-winback/route.ts', 'lib/marketing/campaign-send.ts']) expect(readFileSync(root + f, 'utf8'), f).toMatch(/await stoppedShops\(/)
  for (const f of ['lib/agents/switch.ts', 'lib/invoices/chase-store.ts', 'lib/inbox/after-ingest.ts']) expect(readFileSync(root + f, 'utf8'), f).toMatch(/await ariaStopped\(/)
})

describe('who is doing what', () => {
  it('shows who has it, who had it before, and what is waiting for whom', () => {
    const items = buildFeed({
      now: NOW, since: iso(600), own: [{ who: 'Priya', title: 'Clean the grinder', done_at: null, shift: 's1' }],
      lists: [{ list_id: 'l', name: 'Opening', who: 'Sam', done: 1, of: 3, left: ['Turn on the oven', 'Count the float'] }],
      tasks: [job('1', 'running'), job('2', 'needs_input'), job('4', 'queued', { schedule: 'mon_07:00', title: 'The Closer', status: 'done', completed_at: iso(99999), last_run_at: iso(99999) })] as never,
      acts: [
        { id: 'p', title: 'Order 40 kg of beans', status: 'pending', agent_type: 'reorder', created_at: iso(1), executed_at: null, resolved_at: null, expires_at: null, action_data: {} },
        { id: 'q', title: 'From a job', status: 'pending', agent_type: null, created_at: iso(2), executed_at: null, resolved_at: null, expires_at: null, action_data: { source_job_id: '4' } },
        { id: 'z', title: 'Too late', status: 'pending', agent_type: 'reorder', created_at: iso(3), executed_at: null, resolved_at: null, expires_at: iso(1), action_data: {} },
      ],
    })
    const by = Object.fromEntries(items.map(i => [i.what, i]))
    expect(by['Order 40 kg of beans']).toMatchObject({ who: 'You', from: 'Reorder agent', state: 'you' })
    expect(by['From a job'].from).toBe('The Closer')
    expect(by['Too late']).toBeUndefined()
    expect(by['Job 1']).toMatchObject({ who: 'Aria', now: 'Writing it up', state: 'working' })
    expect(by['Opening']).toMatchObject({ who: 'Sam', now: '1 of 3 done. Next: Turn on the oven', state: 'team' })
    expect(by['Clean the grinder']).toMatchObject({ who: 'Priya', state: 'team' }); expect(by['The Closer'].state).toBe('next')
    expect(items[0].state).toBe('you')
  })
  it('a part that cannot be read is named', async () => {
    h.db.fail['aria_autopilot_actions:select'] = 'down'
    const f = await readFeed('a', NOW); expect(f.not_read).toEqual(['what the agents raised']); expect(f.counts.working).toBe(2)
  })
})

describe('who may press it', () => {
  const press = (action: string) => POST(new Request('http://x', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action }) }))
  it('the owner, yes; nobody signed in, or a cashier whose sign-in has the shop open, no', async () => {
    expect((await press('stop')).status).toBe(200); expect((await readStop('a')).by).toBe('owner')
    await startAgain('a')
    h.user = null; expect((await press('stop')).status).toBe(401)
    h.user = 'cash'; h.db.tables.user_active_business.push({ user_id: 'cash', business_id: 'a' }); h.db.tables.pos_users.push({ business_id: 'a', auth_user_id: 'cash', role: 'cashier', is_active: true, permissions: {} })
    expect((await press('stop')).status).toBe(403); expect((await GET()).status).toBe(403); expect(await ariaStopped('a')).toBe(false)
  })
  it('a linked manager may', async () => {
    h.user = 'mgr'; h.db.tables.user_active_business.push({ user_id: 'mgr', business_id: 'a' }); h.db.tables.pos_users.push({ business_id: 'a', auth_user_id: 'mgr', role: 'manager', is_active: true, permissions: {} })
    expect((await press('stop')).status).toBe(200)
  })
})
