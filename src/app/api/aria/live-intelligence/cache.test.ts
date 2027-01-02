import { beforeEach, describe, expect, it, vi } from 'vitest'
import { schemaDb, type SchemaDb } from '@/lib/testing/schema-db'

const h = vi.hoisted(() => ({ db: null as unknown as SchemaDb, asked: 0 }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => h.db.from(t) } }))
vi.mock('@/lib/supabase-lazy', () => ({ makeLazyServiceRoleClient: () => ({ from: (t: string) => h.db.from(t) }) }))
vi.mock('@/lib/supabase-server', () => ({ createServerSupabaseClient: () => ({ auth: { getUser: async () => ({ data: { user: { id: 'owner' } }, error: null }) }, from: (t: string) => h.db.from(t) }) }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_: string, f: unknown) => f }))
vi.mock('@/lib/aria/invoke', () => ({ ariaInvoke: async () => { h.asked++; return { recommendation: { title: 'Busy lunch', description: 'Lunch is up.', payload: {} }, total_cost_cents: 1 } } }))
import { POST } from './route'
import { insertCouncilRun } from '@/lib/aria/answer-council'

const load = async () => (await (POST as unknown as (r: Request) => Promise<Response>)(new Request('http://x', { method: 'POST' }))).json()

beforeEach(() => { h.asked = 0; h.db = schemaDb({ businesses: [{ id: 'A', user_id: 'owner', is_active: true }], user_active_business: [{ user_id: 'owner', business_id: 'A' }] }) })

describe('B7 — the dashboard card pays for one answer an hour, not one per load', () => {
  it('the second load comes from the cache', async () => {
    await load()
    expect(await load()).toMatchObject({ cached: true, narrative: 'Lunch is up.' })
    expect(h.asked).toBe(1)
  })
  it('after the hour it asks again', async () => {
    await load()
    h.db.tables.aria_signal_cache[0].expires_at = new Date(Date.now() - 1000).toISOString()
    await load()
    expect(h.asked).toBe(2)
    expect(h.db.tables.aria_signal_cache).toHaveLength(1)
  })
})

describe('B16 — council runs are kept', () => {
  it('saves the run with its score, flags, model and reason', async () => {
    await insertCouncilRun('A', 'briefing', null, true, { data_quality_score: 80, honesty_flags: ['LOW_DATA: x'], synthesis_model: 'm', escalation_reason: 'r' })
    expect(h.db.tables.council_runs[0]).toMatchObject({ business_id: 'A', mode: 'briefing', confidence_map: { run_meta: { data_quality_score: 80, honesty_flags: ['LOW_DATA: x'], synthesis_model: 'm', escalation_reason: 'r' } } })
  })
})
