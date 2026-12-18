import { describe, it, expect, vi, beforeEach } from 'vitest'

// LIVE-REPAIR-3 — GET and POST looked up the caller's business with `.single()`, which turns
// "not yours" (0 rows) into an error, and they ignored every error. Both now use maybeSingle:
// 0 rows → 404, a real DB error → 500.
//
// MUTATION CHECK: change either lookup back to `.single()` without the error check and that
// handler's DB-error test goes red (it answers 404 instead of 500).

let bizResult: { data: unknown; error: { message: string } | null } = { data: null, error: null }
const fakeClient = {
  auth: { getUser: async () => ({ data: { user: { id: 'u1' } }, error: null }) },
  from: () => {
    const q = {
      select: () => q, eq: () => q, order: () => q, limit: async () => ({ data: [], error: null }),
      maybeSingle: async () => bizResult,
      // `.single()` errors on 0 rows, the way PostgREST does
      single: async () => (bizResult.data ? bizResult : { data: null, error: { message: 'PGRST116' } }),
    }
    return q
  },
}
vi.mock('@/lib/supabase-server', () => ({ createServerSupabaseClient: () => fakeClient }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: fakeClient }))
vi.mock('@vercel/functions', () => ({ waitUntil: () => {} }))
vi.mock('@anthropic-ai/sdk', () => ({ default: class { messages = { create: vi.fn() } } }))
vi.mock('@/lib/api/with-error-capture', () => ({
  withErrorCapture: (_n: string, fn: unknown) => fn,
  withBusinessContext: (_n: string, fn: unknown) => fn,
}))

const get = async () => {
  const { GET } = await import('./route')
  return (GET as unknown as (r: Request) => Promise<Response>)(new Request('http://aria.test/api/recipes/import?businessId=b1'))
}
const post = async () => {
  const { POST } = await import('./route')
  return (POST as unknown as (r: Request) => Promise<Response>)(new Request('http://aria.test/api/recipes/import', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ source_url: 'https://example.com/r', businessId: 'b1' }),
  }))
}

beforeEach(() => { bizResult = { data: null, error: null } })

describe('recipes/import business lookup', () => {
  it('GET: not the caller\'s business → 404', async () => { expect((await get()).status).toBe(404) })
  it('POST: not the caller\'s business → 404', async () => { expect((await post()).status).toBe(404) })
  it('GET: DB error → 500', async () => {
    bizResult = { data: null, error: { message: 'db down' } }
    expect((await get()).status).toBe(500)
  })
  it('POST: DB error → 500', async () => {
    bizResult = { data: null, error: { message: 'db down' } }
    expect((await post()).status).toBe(500)
  })
})
