import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// LIVE-REPAIR-3 A8 — POST fetched a caller-supplied URL server-side with no check: any owner could
// make the function request localhost, private ranges or the cloud metadata address. The URL (and
// every redirect hop) now has to pass the shared SSRF guard, src/lib/security/url-guard.ts.
//
// MUTATION CHECK: remove the `if (!guardUrl(source_url ...).ok) return ... 400` line AND the
// `if (!g.ok) throw` line in extractPageText — every test except the public-URL one goes red.

const fakeClient = {
  auth: { getUser: async () => ({ data: { user: { id: 'u1' } }, error: null }) },
  from: () => {
    const q = {
      select: () => q, eq: () => q, insert: async () => ({ error: null }),
      single: async () => ({ data: { id: 'b1' }, error: null }),
      maybeSingle: async () => ({ data: { id: 'b1' }, error: null }),
    }
    return q
  },
}
vi.mock('@/lib/supabase-server', () => ({ createServerSupabaseClient: () => fakeClient }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: fakeClient }))
vi.mock('@vercel/functions', () => ({ waitUntil: () => {} }))
vi.mock('@anthropic-ai/sdk', () => ({ default: class { messages = { create: vi.fn(async () => { throw new Error('no model in test') }) } } }))
vi.mock('@/lib/api/with-error-capture', () => ({
  withErrorCapture: (_n: string, fn: unknown) => fn,
  withBusinessContext: (_n: string, fn: unknown) => fn,
}))

const fetchSpy = vi.fn()
async function post(source_url: string): Promise<Response> {
  const { POST } = await import('./route')
  const call = POST as unknown as (r: Request) => Promise<Response>
  return call(new Request('http://aria.test/api/recipes/import', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ source_url, businessId: 'b1' }),
  }))
}

beforeEach(() => {
  fetchSpy.mockReset()
  vi.stubGlobal('fetch', fetchSpy)
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe('POST /api/recipes/import — SSRF guard', () => {
  for (const bad of [
    'http://169.254.169.254/latest/meta-data/',
    'http://localhost:3000/api/admin',
    'http://10.0.0.5/',
    'file:///etc/passwd',
    'http://metadata.google.internal/',
  ]) {
    it(`refuses ${bad} without fetching it`, async () => {
      const res = await post(bad)
      expect(res.status).toBe(400)
      expect(fetchSpy).not.toHaveBeenCalled()
    })
  }

  it('a public URL that redirects to the metadata host is not followed', async () => {
    fetchSpy.mockImplementationOnce(async () => new Response(null, {
      status: 302, headers: { location: 'http://169.254.169.254/latest/meta-data/' },
    }))
    const res = await post('https://example.com/recipe')
    expect(fetchSpy).toHaveBeenCalledTimes(1)
    expect((await res.json()).error).toBe('no_recipe_found')
  })

  it('a public URL is still fetched', async () => {
    fetchSpy.mockImplementationOnce(async () => new Response('<html><body>tiny</body></html>', { status: 200 }))
    await post('https://example.com/recipe')
    expect(fetchSpy).toHaveBeenCalledTimes(1)
    expect(fetchSpy.mock.calls[0][0]).toBe('https://example.com/recipe')
  })
})
