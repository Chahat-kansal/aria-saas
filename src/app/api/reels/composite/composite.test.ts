import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// LIVE-REPAIR-3 D3 — a failed composite must be an error, never the original influencer image
// passed back as `composited_url`. And both D3 routes are wrapped in withErrorCapture.
//
// MUTATION CHECK: restore the old catch (`return NextResponse.json({ composited_url: influencer_url,
// background_url })`) and the "fetch throws" test goes red.

process.env.FAL_API_KEY = 'test-key'

const wrapped: string[] = []
vi.mock('@/lib/api/with-error-capture', () => ({
  withErrorCapture: (name: string, fn: unknown) => { wrapped.push(name); return fn },
}))
vi.mock('@/lib/supabase-server', () => ({
  createServerSupabaseClient: () => ({ auth: { getUser: async () => ({ data: { user: { id: 'u1' } } }) } }),
}))
// PAID-MEDIA-LIMITS — under the daily limit: the tool is being used for the first time today.
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { rpc: async () => ({ data: [{ allowed: true, current_count: 1, retry_after: 60 }], error: null }) } }))
vi.mock('@anthropic-ai/sdk', () => ({ default: class { messages = { create: vi.fn() } } }))

const realFetch = globalThis.fetch
afterEach(() => { globalThis.fetch = realFetch })
beforeEach(() => { vi.resetModules(); wrapped.length = 0 })

async function post(): Promise<Response> {
  const { POST } = await import('./route')
  return (POST as unknown as (r: Request) => Promise<Response>)(new Request('http://aria.test/api/reels/composite', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ influencer_url: 'https://img/aria.png', background_url: 'https://img/bg.png' }),
  }))
}

describe('POST /api/reels/composite', () => {
  it('fetch throws → error, not the original image', async () => {
    globalThis.fetch = vi.fn(async () => { throw new Error('timeout') }) as unknown as typeof fetch
    const res = await post()
    expect(res.status).toBe(502)
    const body = await res.json()
    expect(body.composited_url).toBeUndefined()
  })
  it('no image in the response → error, not the original image', async () => {
    globalThis.fetch = vi.fn(async () => new Response(JSON.stringify({ request_id: 'q1', status: 'IN_QUEUE' }), { status: 200 })) as unknown as typeof fetch
    const res = await post()
    expect(res.status).toBe(502)
  })
  it('image returned → composited_url is that image', async () => {
    globalThis.fetch = vi.fn(async () => new Response(JSON.stringify({ image: { url: 'https://img/cut.png' } }), { status: 200 })) as unknown as typeof fetch
    const res = await post()
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ composited_url: 'https://img/cut.png', background_url: 'https://img/bg.png' })
  })
  it('both D3 routes are wrapped in withErrorCapture', async () => {
    await import('./route')
    await import('../../social/growth-post/route')
    expect(wrapped).toEqual(expect.arrayContaining(['reels/composite', 'social/growth-post']))
  })
})
