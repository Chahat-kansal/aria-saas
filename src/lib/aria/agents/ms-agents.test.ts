import { describe, it, expect, vi, beforeEach } from 'vitest'
import { makeTestDb, type TestDb } from '@/lib/aria/proactive/test-db'
import { laneHook } from '@/lib/db/lane-hook'

// M46 — practice run, run history, a limit that stops, versions.
const h = vi.hoisted(() => ({ db: null as unknown as TestDb, skill: (async () => ({ text: 'ok' })) as () => Promise<unknown> }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => h.db.from(t) } }))
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Melbourne' }))
vi.mock('@/lib/aria/proactive/channels', () => ({ deliverToOwner: async () => ({ channels: {} }) }))
vi.mock('@/lib/aria/ask/strategies/skill', () => ({ runJobSkill: async () => ({ figures: [], rowsRead: {}, unknown: [], ...(await h.skill() as object) }) }))

const { inJobScope, agentMaySpend, AgentLimitReached } = await import('./job-scope')
const { runWithinLimit, recordRun, runsOf, spentThisMonth, LIMIT_NOTE } = await import('./spend')
const { changeAgent, goBack, versionsOf, capOf } = await import('./versions')
const { practiceRun, workOf } = await import('./practice')
const { runRoleSkill } = await import('@/app/api/cron/standing-jobs-scan/role-skill')

const url = (t: string) => 'https://x.supabase.co/rest/v1/' + t
const call = (cents: number) => laneHook.write(url('aria_ai_calls'), { method: 'POST', body: JSON.stringify({ model_id: 'claude-haiku-4-5-20251001', cost_usd_cents: cents }) })
const job = (spec: Record<string, unknown> = {}) => ({ id: 'j1', business_id: 'b1', spec })
/** The database fills occurred_at by itself. */
const stamp = () => { for (const r of h.db.tables.business_events) r.occurred_at ??= new Date().toISOString() }
beforeEach(() => { h.db = makeTestDb({ business_events: [], aria_user_tasks: [], aria_task_outputs: [], businesses: [{ id: 'b1', slug: 'sip' }] }); h.skill = async () => ({ text: 'ok' }) })

describe('a practice run does nothing', () => {
  it('refuses every write under it, and lets them through outside one', async () => {
    expect(laneHook.write(url('purchase_order_drafts'), { method: 'POST', body: '{}' })).toBeNull()
    await inJobScope({ practice: true }, async s => {
      const r = laneHook.write(url('purchase_order_drafts'), { method: 'POST', body: '{}' })
      expect(r!.status).toBe(200); expect(await r!.json()).toEqual([])
      expect(laneHook.write(url('rpc/apply_stock'), { method: 'POST', body: '{}' })!.status).toBe(403)
      expect(laneHook.write('https://x.supabase.co/storage/v1/object/a', { method: 'POST' })!.status).toBe(403)
      expect(s.held).toEqual(['purchase_order_drafts', 'rpc/apply_stock', 'file'])
      await expect(agentMaySpend()).rejects.toThrow(/practice/i)
    })
  })
  it('shows a built-in job’s real result, and only describes one that needs paid AI', async () => {
    h.skill = async () => { laneHook.write(url('purchase_order_drafts'), { method: 'POST', body: '{}' }); return { text: 'Order 6 milk' } }
    expect(await practiceRun('b1', { task_prompt: '/order', spec: { kind: 'role_skill', skill: 'order' } })).toEqual({ real: true, text: 'Order 6 milk', kept_back: 1 })
    const told = await practiceRun('b1', { task_prompt: 'Tell me what my suppliers changed this week', spec: {} })
    expect(told.real).toBe(false); expect(told.text).toMatch(/paid AI/)
    expect(workOf({ task_prompt: 'x', spec: { kind: 'prepared_draft', draft: 'supplier_order' } })).toMatchObject({ skills: [{ id: 'order' }] })
  })
})

describe('a limit really stops the agent', () => {
  it('stops before the next model call once the limit is reached, and says so', async () => {
    let calls = 0
    const r = await runWithinLimit(job({ cap_cents: 10 }), async () => { for (;;) { await agentMaySpend(); calls++; call(6) } })
    expect(calls).toBe(2)
    expect(r).toMatchObject({ cost_cents: 12 }); expect((r as { error: Error }).error).toBeInstanceOf(AgentLimitReached)
  })
  it('adds up earlier runs this month and does not start past the limit', async () => {
    await recordRun(job(), true, { cost_cents: 10, note: 'a' }); stamp()
    const work = vi.fn(async () => 1)
    expect(await runWithinLimit(job({ cap_cents: 10 }), work)).toEqual({ held: LIMIT_NOTE })
    expect(work).not.toHaveBeenCalled()
    expect(await runWithinLimit(job({ cap_cents: 11 }), work)).toMatchObject({ value: 1 })
    expect(await runWithinLimit(job(), work)).toMatchObject({ value: 1, cost_cents: 0 })
  })
  it('a run whose price is not known, or spending that cannot be read, stops an agent with a limit', async () => {
    await recordRun(job(), true, { cost_cents: null }); stamp()
    expect(await runWithinLimit(job({ cap_cents: 5000 }), async () => 1)).toEqual({ held: LIMIT_NOTE })
    h.db.from = () => { throw new Error('down') }
    const r = await runWithinLimit(job({ cap_cents: 5000 }), async () => 1)
    expect((r as { held: string }).held).toMatch(/could not be read/)
  })
  it('a hired agent over its limit does not run, says why in its history, and that note is not counted as spending', async () => {
    h.skill = vi.fn(async () => ({ text: 'x' }))
    h.db.tables.aria_user_tasks.push({ id: 'j1', business_id: 'b1' })
    await recordRun(job(), true, { cost_cents: 10 }); stamp()
    await runRoleSkill({ id: 'j1', business_id: 'b1', title: 'The Closer', spec: { skill: 'close', cap_cents: 10 } })
    expect(h.skill).not.toHaveBeenCalled()
    expect(h.db.tables.aria_user_tasks[0]).toMatchObject({ status: 'failed', error_message: LIMIT_NOTE })
    stamp()
    expect((await runsOf('b1', 'j1')).map(r => r.run?.note)).toContain(LIMIT_NOTE)
    expect(await spentThisMonth('b1', 'j1')).toEqual({ cents: 10, unknown: 0, runs: 1 })
  })
})

describe('history in plain words', () => {
  it('a finished run keeps what it said first, its result and its cost', async () => {
    h.skill = async () => ({ text: '**End of day** — takings $412.00\n\nmore' })
    h.db.tables.aria_user_tasks.push({ id: 'j1', business_id: 'b1' })
    await runRoleSkill({ id: 'j1', business_id: 'b1', title: 'The Closer', spec: { skill: 'close' } })
    stamp()
    const [r] = await runsOf('b1', 'j1')
    expect(r).toMatchObject({ ok: true, run: { note: 'End of day — takings $412.00', cost_cents: 0, output_id: expect.any(String) } })
  })
})

describe('versions', () => {
  const now = new Date('2027-01-02T00:00:00Z')
  const row = { title: 'The Closer', task_prompt: '/close', schedule: 'daily_21:00', created_at: '2026-12-25', spec: { kind: 'role_skill', role: 'closer' } as Record<string, unknown> }
  it('an agent from before versions starts at 1; a change adds one; going back adds another and loses nothing', () => {
    expect(versionsOf(row)).toHaveLength(1)
    const two = { ...row, ...changeAgent(row, { schedule: 'daily_22:00', cap_cents: 500 }, 'owner', 'Later', now)! }
    expect(two).toMatchObject({ schedule: 'daily_22:00', spec: { role: 'closer', cap_cents: 500 } })
    const three = { ...two, ...goBack(two, 1, 'manager', now)! }
    expect(three.schedule).toBe('daily_21:00'); expect(capOf(three.spec)).toBeNull()
    expect(versionsOf(three).map(v => v.v)).toEqual([1, 2, 3])
    expect(goBack(three, 9, 'owner', now)).toBeNull()
    expect(changeAgent(three, { schedule: 'daily_21:00' }, 'owner', 'Same', now)).toBeNull()
  })
})

// M45 — the gallery, starting on an event, and what each agent may use.
const { GALLERY, galleryFor } = await import('./gallery')
const { knowsOf, PLAIN } = await import('./knows')
const { lookFor, lowNow, eventOf } = await import('./events')
const { JOB_SKILLS, findJobSkill } = await import('@/lib/aria/skills/registry')
const { describeSchedule, isScheduleDueNow } = await import('@/lib/aria/proactive/schedule')
const { GET: scan } = await import('@/app/api/cron/standing-jobs-scan/route')

describe('the gallery', () => {
  it('every one is a built-in job that is free to run, starts on a time or an event the app knows, and is there once', () => {
    for (const g of GALLERY) {
      expect(findJobSkill(g.skill), g.id).not.toBeNull()
      expect(describeSchedule(g.schedule), g.id).not.toBe(g.schedule)
      expect(!!eventOf(g.schedule) || g.schedule === 'quarterly' || /^[a-z]+_\d\d:\d\d$/.test(g.schedule)).toBe(true)
    }
    expect(new Set(GALLERY.map(g => g.id)).size).toBe(GALLERY.length)
  })
  it('a bottle shop sees its own first and loses none', () => {
    const list = galleryFor('liquor')
    expect(list).toHaveLength(GALLERY.length)
    expect(list.findIndex(g => g.id === 'weekend_buyer')).toBeLessThan(list.findIndex(g => g.id === 'host'))
  })
  it('everything a built-in job may use is said in plain words', () => {
    for (const s of JOB_SKILLS) for (const t of s.allowedTools) expect(PLAIN[t], t).toBeDefined()
    for (const g of GALLERY) expect(JSON.stringify(knowsOf({ task_prompt: '/' + g.skill, spec: { kind: 'role_skill', skill: g.skill } }).reads)).not.toMatch(/_|\(read\)/)
  })
})

describe('starting when something happens', () => {
  const now = new Date('2027-01-02T01:00:00Z')
  const p = (id: string, q: number, x: object = {}) => ({ id, business_id: 'b1', is_active: true, deleted_at: null, stock_quantity: q, reorder_point: 5, low_stock_threshold: null, track_stock: true, track_inventory: true, ...x })
  it('low means at or under the level set, for stock that is counted', () => {
    expect(lowNow([p('a', 5), p('b', 6), p('c', 0, { track_stock: false }), p('d', 2, { reorder_point: null }), p('e', 2, { reorder_point: 0, low_stock_threshold: 3 })])).toEqual(['a', 'e'])
  })
  it('the first look only takes note; a newly low item starts it once; one that stays low does not', async () => {
    h.db.tables.pos_products = [p('a', 1), p('b', 9)]
    const first = await lookFor('b1', 'low_stock', null, now)
    expect(first).toMatchObject({ fire: false, state: { low: ['a'] } })
    h.db.tables.pos_products[1].stock_quantity = 4
    const second = await lookFor('b1', 'low_stock', first.state, now)
    expect(second).toMatchObject({ fire: true, what: 'an item ran low' })
    expect((await lookFor('b1', 'low_stock', second.state, now)).fire).toBe(false)
  })
  it('a new unanswered review, or a bill read since the last look, starts it; older and other shops’ do not', async () => {
    const at = (id: string, created_at: string, x: object = {}) => ({ id, business_id: 'b1', created_at, has_reply: false, ...x })
    h.db.tables.google_reviews = [at('1', '2027-01-01T00:00:00Z'), at('2', '2027-01-02T00:30:00.000Z'), at('3', '2027-01-02T00:30:00.000Z', { has_reply: true }), at('4', '2027-01-02T00:30:00.000Z', { business_id: 'b2' })]
    h.db.tables.pos_receipt_scans = [at('5', '2027-01-02T00:30:00.000Z')]; h.db.tables.supplier_invoices = [at('6', '2027-01-02T00:30:00.000Z')]
    const seen = { since: '2027-01-02T00:00:00.000Z' }
    expect(await lookFor('b1', 'new_review', seen, now)).toMatchObject({ fire: true, what: 'a new review came in', state: { since: now.toISOString() } })
    expect(await lookFor('b1', 'supplier_bill', seen, now)).toMatchObject({ fire: true, what: '2 supplier bills arrived' })
    expect((await lookFor('b1', 'new_review', null, now)).fire).toBe(false)
  })
  it('an event start is never due by the clock', () => {
    expect(isScheduleDueNow({ schedule: 'on_low_stock', enabled: true, last_run_at: null }, null, now)).toBe(false)
  })
  it('the hourly scan starts it, keeps why, and does not start it again for the same thing', async () => {
    process.env.CRON_SECRET = 's'
    h.skill = vi.fn(async () => ({ text: 'Order 6 milk' }))
    h.db.tables.pos_products = [p('a', 1)]
    h.db.tables.aria_user_tasks = [{ id: 'j1', business_id: 'b1', title: 'W', schedule: 'on_low_stock', enabled: true, task_prompt: '/order', spec: { kind: 'role_skill', skill: 'order', event_state: { since: 'x', low: [] } } }]
    const go = () => scan(new Request('http://x/', { headers: { authorization: 'Bearer s' } }) as never, {} as never)
    expect(await (await go()).json()).toMatchObject({ fired: 1, looked: 1 })
    expect(await (await go()).json()).toMatchObject({ fired: 0 })
    expect(h.skill).toHaveBeenCalledTimes(1)
    stamp()
    expect((await runsOf('b1', 'j1'))[0].run?.started_by).toBe('an item ran low')
  })
})
