import { describe, it, expect, vi } from 'vitest'

// FIX-SECURITY-LEFTOVERS-1 item 4 — the anonymous kiosk branch of GET /api/aria/bundle-builder
// (?business_id=…, no session) returned `times_sold`, an internal sales figure, to anyone. The mock
// admin client holds a FULL product_bundles row and projects only the columns the route selects,
// so the test sees exactly what the route would send.
//
// MUTATION CHECK: add `times_sold` back to the public select → "anonymous" goes red.

const FULL_ROW = {
  id: 'b1', business_id: 'biz', status: 'active', bundle_name: 'Brekkie', bundle_pitch: 'Coffee + toast',
  bundle_price: 12, individual_total: 15, product_ids: ['p1', 'p2'], times_sold: 87, revenue_generated: 1044,
  created_at: '2026-12-01',
}

function adminFrom() {
  let cols = '*'
  const q: Record<string, unknown> = {}
  Object.assign(q, {
    select: (c: string) => { cols = c; return q },
    eq: () => q, order: () => q,
    limit: async () => {
      if (cols.trim() === '*') return { data: [FULL_ROW], error: null }
      const keep = cols.split(',').map(s => s.trim())
      const row = Object.fromEntries(Object.entries(FULL_ROW).filter(([k]) => keep.includes(k)))
      return { data: [row], error: null }
    },
  })
  return q
}

let signedIn = false
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: () => adminFrom() } }))
vi.mock('@/lib/supabase-server', () => ({
  createServerSupabaseClient: () => ({
    auth: { getUser: async () => ({ data: { user: signedIn ? { id: 'u1' } : null }, error: null }) },
    from: () => {
      const q: Record<string, unknown> = {}
      Object.assign(q, {
        select: () => q, eq: () => q, order: () => q, limit: () => q,
        maybeSingle: async () => ({ data: { business_id: 'biz', id: 'biz' }, error: null }),
      })
      return q
    },
  }),
}))

type H = (r: Request) => Promise<Response>

describe('aria/bundle-builder GET', () => {
  it('anonymous kiosk mode: no internal sales figures, every field the kiosk renders', async () => {
    signedIn = false
    const { GET } = await import('./route')
    const res = await (GET as H)(new Request('http://t/api/aria/bundle-builder?business_id=biz'))
    expect(res.status).toBe(200)
    const { bundles } = await res.json() as { bundles: Array<Record<string, unknown>> }
    expect(bundles).toHaveLength(1)
    expect(bundles[0]).not.toHaveProperty('times_sold')
    expect(bundles[0]).not.toHaveProperty('revenue_generated')
    // BundlesShelf.tsx reads exactly these:
    for (const k of ['id', 'bundle_name', 'bundle_pitch', 'bundle_price', 'individual_total', 'product_ids']) {
      expect(bundles[0]).toHaveProperty(k)
    }
  })

  it('signed-in dashboard mode still returns times_sold (dashboard/bundles reads it)', async () => {
    signedIn = true
    const { GET } = await import('./route')
    const res = await (GET as H)(new Request('http://t/api/aria/bundle-builder'))
    expect(res.status).toBe(200)
    const { bundles } = await res.json() as { bundles: Array<Record<string, unknown>> }
    expect(bundles[0].times_sold).toBe(87)
  })
})
