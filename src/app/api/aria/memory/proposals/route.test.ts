import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { Call, Result } from '@/lib/aria/test-fakes/recording-supabase'

/**
 * FEEDBACK-LEARN-1 P2 — the routes around a proposed house rule: list / confirm / dismiss, and the
 * memory route keeping a proposal out of "paused" and refusing to activate one by "resume".
 * MUTATION: drop the PATCH proposal guard in /api/aria/memory → "resume cannot activate" goes red.
 */
const h = vi.hoisted(() => ({ resolver: (() => ({ data: null, error: null })) as (c: Call) => Result }))
const fake = await vi.hoisted(async () => {
  const { makeRecordingSupabase } = await import('@/lib/aria/test-fakes/recording-supabase')
  return makeRecordingSupabase(c => h.resolver(c))
})
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: fake.client }))
vi.mock('@/lib/supabase-server', () => ({ createServerSupabaseClient: () => ({ ...fake.client, auth: { getUser: async () => ({ data: { user: { id: 'u1' } }, error: null }) } }) }))
vi.mock('@/lib/aria/providers/openai', () => ({ embedText: async () => null }))
vi.mock('@/lib/api/with-error-capture', () => ({
  withErrorCapture: (_n: string, fn: unknown) => fn,
  withBusinessContext: (_n: string, fn: (r: Request, c: unknown, b: unknown) => unknown) =>
    (r: Request, c: unknown) => fn(r, c, { supabase: fake.client, userId: 'u1', businessId: 'b1' }),
}))
import { has, op, writeOf } from '@/lib/aria/test-fakes/recording-supabase'

const ID = '0b6f8d3e-1c2a-4b5c-9d8e-7f6a5b4c3d2e'
type H = (r: Request, c?: unknown) => Promise<Response>
const json = (method: string, body: unknown) => new Request('http://x', { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
beforeEach(() => { fake.calls.length = 0; h.resolver = () => ({ data: null, error: null }) })

describe('/api/aria/memory/proposals', () => {
  it('GET lists open proposals for this business', async () => {
    h.resolver = c => c.table === 'aria_business_memory' ? { data: [{ id: ID, content: 'R.', topic: 'feedback:takings', created_at: 'x' }], error: null } : { data: [], error: null }
    const { GET } = await import('./route')
    const res = await (GET as unknown as H)(new Request('http://x'))
    expect(res.status).toBe(200)
    const j = await res.json() as { proposals: Array<{ id: string; question: string }> }
    expect(j.proposals[0]!.id).toBe(ID)
    expect(has(fake.calls[0]!, 'eq', 'business_id', 'b1')).toBe(true)
    expect(has(fake.calls[0]!, 'eq', 'is_active', false)).toBe(true)
  })
  it('GET: a failed read is a 500, never an empty list', async () => {
    h.resolver = () => ({ data: null, error: { message: 'boom' } })
    const { GET } = await import('./route')
    expect((await (GET as unknown as H)(new Request('http://x'))).status).toBe(500)
  })
  it('POST confirm activates via the guarded path; dismiss is soft; a bad id or action is 400', async () => {
    h.resolver = () => ({ data: { id: ID }, error: null })
    const { POST } = await import('./route')
    expect((await (POST as unknown as H)(json('POST', { id: ID, action: 'confirm' }))).status).toBe(200)
    expect(writeOf(fake.calls.find(c => writeOf(c))!)!.args[0]).toMatchObject({ is_active: true, source_type: 'owner_stated' })
    fake.calls.length = 0
    expect((await (POST as unknown as H)(json('POST', { id: ID, action: 'dismiss' }))).status).toBe(200)
    expect(writeOf(fake.calls.find(c => writeOf(c))!)!.args[0]).toMatchObject({ deleted_reason: 'owner_dismissed_proposal' })
    expect((await (POST as unknown as H)(json('POST', { id: 'nope', action: 'confirm' }))).status).toBe(400)
    expect((await (POST as unknown as H)(json('POST', { id: ID, action: 'activate' }))).status).toBe(400)
  })
})

describe('/api/aria/memory keeps proposals the owner’s to confirm', () => {
  it('a proposal is kept out of "paused"', async () => {
    h.resolver = c => c.table === 'user_active_business' ? { data: { business_id: 'b1' }, error: null } : { data: [], error: null }
    const { GET } = await import('@/app/api/aria/memory/route')
    await (GET as unknown as H)(new Request('http://x'))
    const paused = fake.calls.find(c => c.table === 'aria_business_memory' && has(c, 'eq', 'is_active', false))!
    expect(op(paused, 'or')?.args[0]).toBe('kind.neq.house_rule,source_type.neq.signal')
  })
  it('"resume" (or an edit) cannot activate a proposal — 409, nothing written', async () => {
    h.resolver = () => ({ data: { id: ID, is_active: false, superseded_by: null, deleted_at: null, kind: 'house_rule', source_type: 'signal' }, error: null })
    const { PATCH } = await import('@/app/api/aria/memory/route')
    expect((await (PATCH as unknown as H)(json('PATCH', { id: ID, paused: false }))).status).toBe(409)
    expect(fake.calls.some(c => writeOf(c))).toBe(false)
  })
})
