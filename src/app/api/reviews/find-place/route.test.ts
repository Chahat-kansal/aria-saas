import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// LIVE-REPAIR-3 A1 — the REQUEST_DENIED branch used to return `debug_keyTail` (the last six
// characters of GOOGLE_PLACES_API_KEY) and `debug_full` (Google's raw response) to the browser,
// and the HTTP-error branch echoed Google's raw body.
//
// MUTATION CHECK: put `debug_keyTail: key.slice(-6), debug_full: data` back in the REQUEST_DENIED
// response (or `${body.slice(0, 200)}` back in the HTTP-error message) and these go red.

const KEY = 'AIzaTESTKEY-secret-tail-XYZ123'

vi.mock('@/lib/supabase-server', () => ({
  createServerSupabaseClient: () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'u1' } } }) },
    from: () => {
      const q = {
        select: () => q,
        eq: () => q,
        maybeSingle: async () => ({ data: { id: 'b1', name: 'Sip', city: null, address: null }, error: null }),
      }
      return q
    },
  }),
}))

const BID = 'ff5055a0-c351-4ada-817a-1804961035f3'

async function post(): Promise<Response> {
  const { POST } = await import('./route')
  return POST(new Request('http://aria.test/api/reviews/find-place', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ business_id: BID, query: 'Sip Cafe Melbourne' }),
  }))
}

beforeEach(() => {
  process.env.GOOGLE_PLACES_API_KEY = KEY
  vi.spyOn(console, 'log').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals() })

describe('POST /api/reviews/find-place — no key or raw Google response reaches the browser', () => {
  it('REQUEST_DENIED: no key tail, no raw response', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({
      status: 'REQUEST_DENIED', error_message: 'This API project is not authorized', results: [],
    }), { status: 200 })))
    const res = await post()
    expect(res.status).toBe(500)
    const text = await res.text()
    const body = JSON.parse(text)
    expect(body).not.toHaveProperty('debug_keyTail')
    expect(body).not.toHaveProperty('debug_full')
    expect(text).not.toContain(KEY.slice(-6))
    expect(body.error).toContain('Google rejected')
  })

  it('HTTP error: Google raw body is not echoed', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('RAW-GOOGLE-BODY key=' + KEY, { status: 403 })))
    const res = await post()
    expect(res.status).toBe(500)
    const text = await res.text()
    expect(text).not.toContain('RAW-GOOGLE-BODY')
    expect(text).not.toContain(KEY.slice(-6))
  })
})
