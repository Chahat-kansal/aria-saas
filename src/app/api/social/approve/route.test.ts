import { describe, it, expect, vi, beforeEach } from 'vitest'

// LIVE-REPAIR-3 A7 — DELETE (skip a post) never checked that the caller owns business_id; it
// relied on RLS alone. It now runs the same businesses.user_id check as POST in the same file.
//
// MUTATION CHECK: delete the businesses ownership block in _DELETE and the first test goes red
// (the foreign post is marked skipped).

const updates: Array<{ row: Record<string, unknown>; filters: Array<[string, unknown]> }> = []
const OWNED = new Set(['b-mine'])

vi.mock('@/lib/supabase-server', () => ({
  createServerSupabaseClient: () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'u1' } }, error: null }) },
    from: (table: string) => {
      const filters: Array<[string, unknown]> = []
      let row: Record<string, unknown> | null = null
      const q: Record<string, unknown> = {
        select: () => q,
        update: (r: Record<string, unknown>) => { row = r; return q },
        eq: (c: string, v: unknown) => { filters.push([c, v]); return q },
        maybeSingle: async () => {
          if (table !== 'businesses') return { data: null, error: null }
          const id = filters.find(([c]) => c === 'id')?.[1] as string
          const uid = filters.find(([c]) => c === 'user_id')?.[1]
          return { data: OWNED.has(id) && uid === 'u1' ? { id } : null, error: null }
        },
        then: (res: (v: unknown) => void) => {
          if (row) updates.push({ row, filters })
          res({ error: null })
        },
      }
      return q
    },
  }),
}))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, fn: unknown) => fn }))

async function del(qs: string): Promise<Response> {
  const { DELETE } = await import('./route')
  const call = DELETE as unknown as (r: Request) => Promise<Response>
  return call(new Request('http://aria.test/api/social/approve' + qs, { method: 'DELETE' }))
}

beforeEach(() => { updates.length = 0 })

describe('DELETE /api/social/approve — ownership checked', () => {
  it("another business's post is 403 and not touched", async () => {
    const res = await del('?post_id=p1&business_id=b-other')
    expect(res.status).toBe(403)
    expect(updates).toHaveLength(0)
  })

  it("the caller's own post is skipped as before", async () => {
    const res = await del('?post_id=p1&business_id=b-mine')
    expect(res.status).toBe(200)
    expect(updates).toHaveLength(1)
    expect(updates[0].row).toEqual({ status: 'skipped' })
  })
})
