import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// LIVE-REPAIR-3 A2 — `is_admin` used to be read from the request body, and a truthy value skipped
// the reels_enabled plan check — any signed-in owner could send `is_admin: true` and spend
// Higgsfield credits. Admin status now comes from isAdminEmail(user.email) only.
//
// MUTATION CHECK: in route.ts restore `is_admin = false,` to the body destructure and delete the
// `const is_admin = isAdminEmail(user.email)` line — the first test goes red.

let userEmail = 'owner@example.com'

vi.mock('@/lib/supabase-server', () => ({
  createServerSupabaseClient: () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'u1', email: userEmail } } }) },
    from: (table: string) => {
      const q = {
        select: () => q,
        eq: () => q,
        maybeSingle: async () => {
          if (table === 'businesses') return { data: { id: 'b1' }, error: null }
          if (table === 'social_preferences') return { data: { reels_enabled: false }, error: null }
          return { data: null, error: null }
        },
      }
      return q
    },
  }),
}))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: vi.fn(), rpc: vi.fn() } }))
vi.mock('@vercel/blob', () => ({ put: vi.fn() }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, fn: unknown) => fn }))

async function post(body: Record<string, unknown>): Promise<Response> {
  const { POST } = await import('./route')
  const call = POST as unknown as (r: Request) => Promise<Response>
  return call(new Request('http://aria.test/api/social/generate-video', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  }))
}

const fetchSpy = vi.fn()
beforeEach(() => {
  userEmail = 'owner@example.com'
  process.env.ADMIN_EMAILS = 'admin@example.com'
  delete process.env.HIGGSFIELD_API_KEY
  fetchSpy.mockReset()
  vi.stubGlobal('fetch', fetchSpy)
})
afterEach(() => { vi.unstubAllGlobals() })

describe('POST /api/social/generate-video — is_admin is never taken from the body', () => {
  it('a non-admin sending is_admin:true still hits the reels_enabled gate', async () => {
    const res = await post({ business_id: 'b1', is_admin: true })
    expect(res.status).toBe(403)
    expect((await res.json()).error).toBe('reels_not_enabled')
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('a non-admin without is_admin hits the gate as before', async () => {
    const res = await post({ business_id: 'b1' })
    expect(res.status).toBe(403)
  })

  it('a server-verified admin (ADMIN_EMAILS) passes the gate', async () => {
    userEmail = 'admin@example.com'
    const res = await post({ business_id: 'b1' })
    // Past the plan gate: next stop is the missing-provider-key 503.
    expect(res.status).toBe(503)
  })
})
