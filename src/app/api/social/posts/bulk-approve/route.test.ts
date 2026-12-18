import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// LIVE-REPAIR-3 A9 — the publish_now branch called /api/social/posts/[id]/publish with an
// `x-internal-service` header that nothing reads, so every publish was a 401 and `published`
// was always 0. It now sends `Authorization: Bearer <CRON_SECRET>`, which the publish route
// accepts (as cron/publish-scheduled already uses it).
//
// MUTATION CHECK: put `'x-internal-service': process.env.CRON_SECRET ?? ''` back in place of the
// Authorization header and both tests go red.

const sent: Array<{ url: string; headers: Record<string, string> }> = []
let sessionUser: { id: string } | null = null

vi.mock('@/lib/supabase-server', () => ({
  createServerSupabaseClient: () => ({
    auth: { getUser: async () => ({ data: { user: sessionUser } }) },
    from: () => {
      const q: Record<string, unknown> = {
        select: () => q,
        in: async () => ({ data: [{ id: 'p1', business_id: 'b1', scheduled_for: null, businesses: { user_id: 'u1' } }], error: null }),
        update: () => q,
        eq: () => q,
        // publish route's cron path: post lookup — none, so it answers 404 (auth passed)
        single: async () => ({ data: null, error: null }),
        then: (res: (v: unknown) => void) => res({ error: null }),
      }
      return q
    },
  }),
}))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, fn: unknown) => fn }))
// The publish route's cron path reads through supabaseAdmin: no such post here, so it answers 404.
vi.mock('@/lib/supabase-admin', () => ({
  supabaseAdmin: {
    from: () => {
      const q: Record<string, unknown> = { select: () => q, eq: () => q, maybeSingle: async () => ({ data: null, error: null }) }
      return q
    },
  },
}))

beforeEach(() => {
  sent.length = 0
  sessionUser = { id: 'u1' }
  process.env.CRON_SECRET = 'test-cron-secret'
  process.env.NEXT_PUBLIC_APP_URL = 'http://aria.test'
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    sent.push({ url, headers: (init?.headers ?? {}) as Record<string, string> })
    return new Response('{}', { status: 200 })
  }))
})
afterEach(() => { vi.unstubAllGlobals() })

async function bulkApprove(): Promise<Response> {
  const { POST } = await import('./route')
  const call = POST as unknown as (r: Request) => Promise<Response>
  return call(new Request('http://aria.test/api/social/posts/bulk-approve', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ post_ids: ['p1'], publish_now: true }),
  }))
}

describe('POST /api/social/posts/bulk-approve — publish_now authenticates to publish', () => {
  it('sends Authorization: Bearer <CRON_SECRET>', async () => {
    const res = await bulkApprove()
    expect(res.status).toBe(200)
    expect(sent).toHaveLength(1)
    expect(sent[0].url).toBe('http://aria.test/api/social/posts/p1/publish')
    expect(sent[0].headers.Authorization).toBe('Bearer test-cron-secret')
  })

  it('the publish route accepts exactly those headers (passes auth, not 401)', async () => {
    await bulkApprove()
    sessionUser = null // the internal call carries no user session
    const { POST } = await import('../[id]/publish/route')
    const call = POST as unknown as (r: Request, c: unknown) => Promise<Response>
    const res = await call(
      new Request('http://aria.test/api/social/posts/p1/publish', { method: 'POST', headers: sent[0].headers }),
      { params: Promise.resolve({ id: 'p1' }) },
    )
    // Cron path taken: the (mocked, empty) post lookup answers 404. A rejected call would be 401.
    expect(res.status).not.toBe(401)
    expect(res.status).toBe(404)
  })
})
