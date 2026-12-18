import { describe, it, expect, vi, beforeEach } from 'vitest'

// LIVE-REPAIR-3 A5 — GET spliced `parent_id` from the query string straight into a PostgREST
// `.or()` filter string, so `x,user_id.neq.0` style input could add filter terms of its own.
// Only a plain uuid is accepted now; anything else is a 400 before the query is built.
// Follow-up: parent_id must also belong to the caller — one of their own businesses, or the
// parent their own business points at — else 404. Before, the route relied on RLS alone.
//
// MUTATION CHECKS: delete the `if (toNullableUuid(parentId) !== parentId) return ... 400` line and
// the first test goes red. Delete the ownership block and the "not the caller's" test goes red.

const MINE = 'ff5055a0-c351-4ada-817a-1804961035f3'
const FOREIGN = '0b0b0b0b-1111-4222-8333-444444444444'
const BUSINESSES = [
  { id: MINE, user_id: 'u1', parent_account_id: MINE },
  { id: FOREIGN, user_id: 'u2', parent_account_id: FOREIGN },
]
const orCalls: string[] = []
let listQueries = 0

vi.mock('@/lib/supabase-server', () => ({
  createServerSupabaseClient: () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'u1' } } }) },
    from: () => {
      let userId: unknown
      let orIds: string[] = []
      const match = () => BUSINESSES.filter(b =>
        (userId === undefined || b.user_id === userId) &&
        (orIds.length === 0 || orIds.includes(b.id) || orIds.includes(b.parent_account_id)))
      const q = {
        select: () => q,
        or: (f: string) => { orCalls.push(f); orIds = f.split(',').map(t => t.split('.eq.')[1]); return q },
        eq: (c: string, v: unknown) => { if (c === 'user_id') userId = v; return q },
        limit: () => q,
        maybeSingle: async () => ({ data: match()[0] ?? null, error: null }),
        order: async () => { listQueries++; return { data: match(), error: null } },
      }
      return q
    },
  }),
}))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: {} }))
vi.mock('@/lib/slug', () => ({ generateBusinessIdAndSlug: vi.fn() }))
vi.mock('@/lib/pos/ensure-default-outlet', () => ({ ensureDefaultOutlet: vi.fn() }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, fn: unknown) => fn }))

async function get(qs: string): Promise<Response> {
  const { GET } = await import('./route')
  const call = GET as unknown as (r: Request) => Promise<Response>
  return call(new Request('http://aria.test/api/settings/locations' + qs))
}

beforeEach(() => { orCalls.length = 0; listQueries = 0 })

describe('GET /api/settings/locations — parent_id must be a uuid the caller owns', () => {
  it('a filter-injection value is rejected with 400 and never reaches .or()', async () => {
    const res = await get('?parent_id=' + encodeURIComponent('x,user_id.neq.00000000-0000-0000-0000-000000000000'))
    expect(res.status).toBe(400)
    expect(orCalls).toHaveLength(0)
  })

  it("a uuid that is not the caller's is 404 and the sibling list is never read", async () => {
    const res = await get('?parent_id=' + FOREIGN)
    expect(res.status).toBe(404)
    expect(listQueries).toBe(0)
  })

  it("the caller's own parent is used as before", async () => {
    const res = await get('?parent_id=' + MINE)
    expect(res.status).toBe(200)
    expect(orCalls).toContain(`id.eq.${MINE},parent_account_id.eq.${MINE}`)
    expect((await res.json()).locations).toHaveLength(1)
  })

  it('no parent_id still returns an empty list', async () => {
    const res = await get('')
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ locations: [] })
  })
})
