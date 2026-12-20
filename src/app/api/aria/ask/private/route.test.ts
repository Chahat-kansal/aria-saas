import { describe, it, expect, vi, beforeEach } from 'vitest'
import { writeOf, type Call, type Result } from '@/lib/aria/test-fakes/recording-supabase'

/**
 * PARITY-FEAT-1 P2 — starting a private chat, the memory switch, and the nightly purge.
 * MUTATION CHECK: drop `is_incognito: true` from the private-chat insert → the first test goes red.
 */
const h = vi.hoisted(() => ({ resolver: (() => ({ data: null, error: null })) as (c: Call) => Result }))
const fake = await vi.hoisted(async () => {
  const { makeRecordingSupabase } = await import('@/lib/aria/test-fakes/recording-supabase')
  return makeRecordingSupabase(c => h.resolver(c))
})
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: fake.client }))
vi.mock('@/lib/api/with-error-capture', () => ({
  withErrorCapture: (_n: string, fn: unknown) => fn,
  withBusinessContext: (_n: string, fn: (r: Request, c: unknown, b: unknown) => unknown) =>
    (r: Request, c: unknown) => fn(r, c, { supabase: fake.client, userId: 'u1', businessId: 'b1' }),
}))
beforeEach(() => { fake.calls.length = 0; h.resolver = () => ({ data: null, error: null }) })
type H = (r: Request) => Promise<Response>

describe('POST /api/aria/ask/private', () => {
  it('creates an incognito thread with a purge date ≤ 30 days, owned by this business and user', async () => {
    h.resolver = c => c.table === 'aria_conversations' ? { data: { id: 'c9', purge_after: 'p' }, error: null } : { data: null, error: null }
    const { POST } = await import('./route')
    const res = await (POST as unknown as H)(new Request('http://x/api/aria/ask/private', { method: 'POST' }))
    expect(res.status).toBe(200)
    expect((await res.json()).conversation_id).toBe('c9')
    const row = writeOf(fake.calls.find(c => c.table === 'aria_conversations')!)!.args[0] as Record<string, unknown>
    expect(row).toMatchObject({ business_id: 'b1', user_id: 'u1', is_incognito: true, title: 'Private chat', message_count: 0 })
    const days = (Date.parse(String(row.purge_after)) - Date.now()) / 86_400_000
    expect(days).toBeGreaterThan(29.9)
    expect(days).toBeLessThanOrEqual(30)
  })
  it('a failed create is a 500 — the client then sends nothing', async () => {
    h.resolver = c => c.table === 'aria_conversations' ? { data: null, error: { message: 'boom' } } : { data: null, error: null }
    const { POST } = await import('./route')
    expect((await (POST as unknown as H)(new Request('http://x', { method: 'POST' }))).status).toBe(500)
  })
})

describe('PATCH /api/aria/privacy', () => {
  it('pausing memory upserts with a pause date, scoped to the business', async () => {
    h.resolver = c => (c.ops.some(o => o.name === 'upsert')) ? { data: { memory_enabled: false, memory_paused_at: 'now', memory_sensitive_opt_in: false, incognito_retention_days: 30 }, error: null } : { data: null, error: null }
    const { PATCH } = await import('@/app/api/aria/privacy/route')
    const res = await (PATCH as unknown as H)(new Request('http://x', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ memory_enabled: false }) }))
    expect(res.status).toBe(200)
    expect((await res.json()).memory_enabled).toBe(false)
    const w = writeOf(fake.calls.find(c => c.ops.some(o => o.name === 'upsert'))!)!
    expect(w.args[0]).toMatchObject({ business_id: 'b1', memory_enabled: false, updated_by: 'u1' })
    expect((w.args[0] as Record<string, unknown>).memory_paused_at).toBeTruthy()
    expect(w.args[1]).toEqual({ onConflict: 'business_id' })
  })
  it('never writes over settings it could not read', async () => {
    h.resolver = () => ({ data: null, error: { message: 'down' } })
    const { PATCH } = await import('@/app/api/aria/privacy/route')
    const res = await (PATCH as unknown as H)(new Request('http://x', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sensitive_opt_in: true }) }))
    expect(res.status).toBe(500)
    expect(fake.calls.some(c => c.ops.some(o => o.name === 'upsert'))).toBe(false)
  })
  it('an empty patch is a 400', async () => {
    const { PATCH } = await import('@/app/api/aria/privacy/route')
    expect((await (PATCH as unknown as H)(new Request('http://x', { method: 'PATCH', body: '{}' }))).status).toBe(400)
  })
})

describe('GET /api/cron/purge-incognito', () => {
  it('refuses without the cron secret; calls the purge function with it', async () => {
    process.env.CRON_SECRET = 's3'
    const { GET } = await import('@/app/api/cron/purge-incognito/route')
    expect((await GET(new Request('http://x'))).status).toBe(401)
    h.resolver = c => c.table === 'rpc:aria_purge_expired_incognito' ? { data: 2, error: null } : { data: null, error: null }
    const res = await GET(new Request('http://x', { headers: { authorization: 'Bearer s3' } }))
    // PARITY-FEAT-1 P3 — the run now also reports the private-chat files it removed (none here).
    expect(await res.json()).toEqual({ ok: true, purged: 2, files_removed: 0 })
    expect(fake.calls.filter(c => c.table === 'rpc:aria_purge_expired_incognito')).toHaveLength(1)
  })
  it('a failed purge is a 500, not ok', async () => {
    process.env.CRON_SECRET = 's3'
    h.resolver = () => ({ data: null, error: { message: 'x' } })
    const { GET } = await import('@/app/api/cron/purge-incognito/route')
    expect((await GET(new Request('http://x', { headers: { authorization: 'Bearer s3' } }))).status).toBe(500)
  })
})
