import { describe, it, expect, vi, beforeEach } from 'vitest'
import { makeTestDb, type TestDb } from '@/lib/aria/proactive/test-db'

// M46 — only the owner or a linked manager reaches an agent; changes are versions; two people cannot overwrite each other.
const h = vi.hoisted(() => ({ db: null as unknown as TestDb, user: 'owner' }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => h.db.from(t) } }))
vi.mock('@/lib/supabase-server', () => ({ createServerSupabaseClient: () => ({ auth: { getUser: async () => ({ data: { user: h.user ? { id: h.user } : null } }) } }) }))
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Melbourne' }))
vi.mock('@/lib/aria/ask/strategies/skill', () => ({ runJobSkill: async () => ({ text: 'Takings', figures: [], rowsRead: {}, unknown: [] }) }))
const one = await import('./[id]/route'), all = await import('./route')

const ctx = { params: { id: 'j1' } }
const req = (method: string, body: object = {}) => new Request('http://x/api/owner/agents/j1?business_id=b1', { method, ...(method === 'GET' ? {} : { headers: { 'content-type': 'application/json' }, body: JSON.stringify({ business_id: 'b1', ...body }) }) })
beforeEach(() => {
  h.user = 'owner'
  h.db = makeTestDb({
    businesses: [{ id: 'b1', user_id: 'owner' }], business_events: [],
    pos_users: [{ id: 'p1', business_id: 'b1', auth_user_id: 'mgr', role: 'manager', is_active: true }, { id: 'p2', business_id: 'b1', auth_user_id: 'till', role: 'cashier', is_active: true }],
    aria_user_tasks: [{ id: 'j1', business_id: 'b1', title: 'The Closer', task_prompt: '/close', schedule: 'daily_21:00', enabled: true, updated_at: 't0', created_at: 'c', spec: { kind: 'role_skill', skill: 'close' } },
      { id: 'j9', business_id: 'b1', title: 'One-off', task_prompt: 'x', schedule: null, updated_at: 't0', spec: {} }],
  })
})
const row = () => h.db.tables.aria_user_tasks[0] as { schedule: string; spec: { cap_cents?: number; versions?: unknown[] } }

describe('owner/agents', () => {
  it.each(['till', 'stranger'])('%s is refused everywhere and nothing is written', async who => {
    h.user = who
    for (const r of [await all.GET(req('GET'), {}), await one.GET(req('GET'), ctx), await one.POST(req('POST'), ctx), await one.PATCH(req('PATCH', { cap_cents: 100 }), ctx)]) expect(r.status).toBe(403)
    expect(h.db.log).toEqual([])
  })
  it('lists standing jobs only', async () => {
    const j = await (await all.GET(req('GET'), {})).json()
    expect(j.agents.map((a: { id: string }) => a.id)).toEqual(['j1'])
    expect(j.agents[0]).toMatchObject({ free: true, version: 1, cap_cents: null })
  })
  it('a manager sets a limit, then a time, then goes back to the start', async () => {
    h.user = 'mgr'
    expect((await one.PATCH(req('PATCH', { cap_cents: 500 }), ctx)).status).toBe(200)
    expect((await one.PATCH(req('PATCH', { schedule: 'daily_22:15' }), ctx)).status).toBe(200)
    expect(row()).toMatchObject({ schedule: 'daily_22:15', spec: { cap_cents: 500 } })
    const j = await (await one.PATCH(req('PATCH', { back_to: 1 }), ctx)).json()
    expect(j.agent.version).toBe(4)
    expect(row().schedule).toBe('daily_21:00'); expect(row().spec.cap_cents).toBeUndefined()
  })
  it('refuses a limit or a time that makes no sense', async () => {
    for (const b of [{ cap_cents: 3 }, { cap_cents: -100 }, { schedule: 'daily_25:00' }, { schedule: 'on_a_whim' }, { back_to: 7 }, {}]) expect((await one.PATCH(req('PATCH', b), ctx)).status).toBe(400)
    expect(h.db.log).toEqual([])
  })
  it('a practice run answers and writes nothing', async () => {
    const j = await (await one.POST(req('POST'), ctx)).json()
    expect(j.practice).toMatchObject({ real: true, text: 'Takings' }); expect(h.db.log).toEqual([])
  })
})
