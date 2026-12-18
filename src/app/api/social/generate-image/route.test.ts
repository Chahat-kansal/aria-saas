import { describe, it, expect, vi, beforeEach } from 'vitest'

// LIVE-REPAIR-3 A3 — an `x-internal-call: true` header used to skip auth entirely and let the
// caller reach the service-role social_posts update. Internal calls (social-suggest) now prove
// themselves with `Authorization: Bearer <CRON_SECRET>` through the shared verifyCronAuth helper.
//
// MUTATION CHECK: in route.ts put back
//   const isInternal = (req as Request).headers.get('x-internal-call') === 'true'
// and the first two tests go red.

const updates: Array<Record<string, unknown>> = []
let updateError: { message: string } | null = null

vi.mock('@/lib/supabase-server', () => ({
  createServerSupabaseClient: () => ({
    auth: { getUser: async () => ({ data: { user: null }, error: { message: 'no session' } }) },
    from: vi.fn(),
  }),
}))
vi.mock('@/lib/supabase-admin', () => ({
  supabaseAdmin: {
    from: () => ({
      update: (row: Record<string, unknown>) => ({ eq: async () => { updates.push(row); return { error: updateError } } }),
    }),
  },
}))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, fn: unknown) => fn }))

async function post(headers: Record<string, string>): Promise<Response> {
  const { POST } = await import('./route')
  const call = POST as unknown as (r: Request) => Promise<Response>
  return call(new Request('http://aria.test/api/social/generate-image', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify({ search_query: 'latte art', post_id: 'p1', business_id: 'b1' }),
  }))
}

beforeEach(() => {
  updates.length = 0
  updateError = null
  process.env.CRON_SECRET = 'test-cron-secret'
  delete process.env.PEXELS_API_KEY
  delete process.env.UNSPLASH_ACCESS_KEY
  delete process.env.PIXABAY_API_KEY
  delete process.env.STABILITY_AI_KEY
})

describe('POST /api/social/generate-image — internal calls need the cron secret', () => {
  it('x-internal-call: true without a session is refused', async () => {
    const res = await post({ 'x-internal-call': 'true' })
    expect(res.status).toBe(401)
    expect(updates).toHaveLength(0)
  })

  it('x-internal-call plus a wrong bearer is refused', async () => {
    const res = await post({ 'x-internal-call': 'true', authorization: 'Bearer wrong' })
    expect(res.status).toBe(401)
  })

  it('the cron/internal secret is accepted and the post is updated', async () => {
    const res = await post({ authorization: 'Bearer test-cron-secret' })
    expect(res.status).toBe(200)
    expect((await res.json()).provider).toBe('unsplash_collection')
    expect(updates).toHaveLength(1)
  })

  it('a failed social_posts update is a 500, not a silent success', async () => {
    // MUTATION CHECK: drop the `if (updErr) { ... return 500 }` block and this goes red.
    updateError = { message: 'boom' }
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const res = await post({ authorization: 'Bearer test-cron-secret' })
    expect(res.status).toBe(500)
    expect((await res.json()).image_url).toBeUndefined()
  })

  it('the social-suggest caller sends the bearer secret, not x-internal-call', async () => {
    const { readFileSync } = await import('node:fs')
    const { join } = await import('node:path')
    const src = readFileSync(join(__dirname, '../../aria/social-suggest/route.ts'), 'utf8')
    expect(src).not.toContain("'x-internal-call'")
    expect(src).toContain('Bearer ${process.env.CRON_SECRET')
  })
})
