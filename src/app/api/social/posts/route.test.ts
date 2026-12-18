import { describe, it, expect, vi, beforeEach } from 'vitest'

// LIVE-REPAIR-3 follow-up — social/posts PATCH and DELETE used .single() for the ownership read
// (errors on 0 rows) and DELETE discarded the delete's error, so a failed delete returned ok.
// The fake builder below behaves like PostgREST: .single() on 0 rows returns an error (PGRST116),
// .maybeSingle() returns null.
// MUTATION CHECK: restore `.single()` → the 404 tests go red; drop the delErr check → the
// failed-delete test goes red.

let found = true
let deleteError: { message: string } | null = null

vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, fn: unknown) => fn }))
vi.mock('@/lib/supabase-server', () => ({
  createServerSupabaseClient: () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'u1' } }, error: null }) },
    from: () => {
      const row = { id: 'p1', status: 'draft', business_id: 'b1', businesses: { user_id: 'u1' } }
      const q: Record<string, unknown> = {}
      Object.assign(q, {
        select: () => q, eq: () => q, update: () => q,
        single: async () => found ? { data: row, error: null } : { data: null, error: { code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned' } },
        maybeSingle: async () => ({ data: found ? row : null, error: null }),
        delete: () => ({ eq: async () => ({ error: deleteError }) }),
      })
      return q
    },
  }),
}))

beforeEach(() => { found = true; deleteError = null })

async function call(method: 'PATCH' | 'DELETE') {
  const mod = await import('./route')
  const fn = (method === 'PATCH' ? mod.PATCH : mod.DELETE) as unknown as (r: Request) => Promise<Response>
  return method === 'PATCH'
    ? fn(new Request('http://t/api/social/posts', { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: 'p1', caption: 'x' }) }))
    : fn(new Request('http://t/api/social/posts?id=p1', { method }))
}

describe('social/posts PATCH/DELETE', () => {
  it('PATCH on a missing post is 404', async () => {
    found = false
    expect((await call('PATCH')).status).toBe(404)
  })
  it('DELETE on a missing post is 404', async () => {
    found = false
    expect((await call('DELETE')).status).toBe(404)
  })
  it('DELETE reports a failed delete instead of ok', async () => {
    deleteError = { message: 'permission denied' }
    expect((await call('DELETE')).status).toBe(500)
  })
  it('happy paths still work', async () => {
    expect((await call('PATCH')).status).toBe(200)
    expect((await call('DELETE')).status).toBe(200)
  })
})
