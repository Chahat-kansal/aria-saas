import { describe, it, expect, vi, beforeEach } from 'vitest'

// LIVE-REPAIR-5 B13 — ModifierEditor POSTs group_id, allow_quantity, max_quantity, is_default; POST
// dropped all four and wrote modifier_group / available, which are not live pos_modifiers columns
// (information_schema, 18 Dec 2026), so PostgREST rejected the insert. The fake table below rejects
// unknown columns the same way.
//
// MUTATION CHECK: restore the old insert ({ name, price_adjustment, modifier_group, available,
// business_id }) → test 1 red.

const LIVE = new Set(['id', 'business_id', 'group_id', 'name', 'price_cents', 'is_active', 'sort_order', 'price_adjustment', 'price_per_size', 'is_default', 'allow_quantity', 'max_quantity', 'inventory_link', 'display_order', 'updated_at', 'kds_color'])
const inserted: Array<Record<string, unknown>> = []
let groupOwned = true

vi.mock('@/lib/supabase-server', () => ({
  createServerSupabaseClient: () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'u1' } }, error: null }) },
    from: (table: string) => {
      let err: { message: string; code: string } | null = null
      const q: Record<string, unknown> = {
        select: () => q, eq: () => q, limit: () => q, order: () => q,
        maybeSingle: async () => {
          if (table === 'user_active_business') return { data: { business_id: 'b1' }, error: null }
          if (table === 'pos_modifier_groups') return { data: groupOwned ? { id: 'g1' } : null, error: null }
          return { data: null, error: null }
        },
        insert: (r: Record<string, unknown>) => {
          const bad = Object.keys(r).find(k => !LIVE.has(k))
          err = bad ? { message: `column ${bad} does not exist`, code: 'PGRST204' } : null
          if (!bad) inserted.push(r)
          return q
        },
        single: async () => ({ data: err ? null : { id: 'm1' }, error: err }),
      }
      return q
    },
  }),
}))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, fn: unknown) => fn }))

const post = async (body: unknown) => {
  const { POST } = await import('./route')
  return (POST as unknown as (r: Request) => Promise<Response>)(new Request('http://t/api/pos/modifiers', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  }))
}

beforeEach(() => { inserted.length = 0; groupOwned = true })

describe('modifiers POST stores the editor fields in live columns', () => {
  it('stores group_id, allow_quantity, max_quantity, is_default', async () => {
    const res = await post({ group_id: 'g1', business_id: 'b1', name: 'Oat milk', price_adjustment: 0.8, allow_quantity: true, max_quantity: 3, is_default: true })
    expect(res.status).toBe(200)
    expect(inserted[0]).toMatchObject({ group_id: 'g1', allow_quantity: true, max_quantity: 3, is_default: true, business_id: 'b1', is_active: true })
  })

  it('refuses a group that is not this business’s', async () => {
    groupOwned = false
    const res = await post({ group_id: 'g-other', name: 'X' })
    expect(res.status).toBe(404)
    expect(inserted).toHaveLength(0)
  })
})
