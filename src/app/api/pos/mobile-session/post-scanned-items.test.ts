import { describe, it, expect, vi, beforeEach } from 'vitest'

// LIVE-REPAIR-5 B5 — pos/inventory-scan (order mode) POSTs {business_id, session_type, scanned_items};
// POST used to insert scanned_items: [] and drop the scanned lines.
//
// MUTATION CHECK: restore `scanned_items: [],` in _POST's insert — the first test goes red.

const inserted: Array<Record<string, unknown>> = []

vi.mock('@/lib/supabase-server', () => ({
  createServerSupabaseClient: () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'u1' } }, error: null }) },
    from: (table: string) => {
      const q: Record<string, unknown> = {
        select: () => q,
        eq: () => q,
        single: async () => ({ data: table === 'businesses' ? { id: 'b1' } : { id: 's1' }, error: null }),
        insert: (r: Record<string, unknown>) => { inserted.push(r); return q },
      }
      return q
    },
  }),
}))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, fn: unknown) => fn }))

const post = async (body: unknown) => {
  const { POST } = await import('./route')
  return (POST as unknown as (r: Request) => Promise<Response>)(new Request('http://t/api/pos/mobile-session', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  }))
}

beforeEach(() => { inserted.length = 0 })

describe('mobile-session POST stores scanned_items', () => {
  it('keeps the scanned lines the inventory-scan page sends', async () => {
    const entries = [{ product_id: 'p1', qty: 3 }]
    const res = await post({ business_id: 'b1', session_type: 'order', scanned_items: entries })
    expect(res.status).toBe(200)
    expect(inserted[0].scanned_items).toEqual(entries)
  })

  it('still defaults to [] when none are sent', async () => {
    await post({ business_id: 'b1', session_type: 'count' })
    expect(inserted[0].scanned_items).toEqual([])
  })
})
