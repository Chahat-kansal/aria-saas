import { describe, it, expect, vi, beforeEach } from 'vitest'
import { buildCustomerPanelIntel } from './intel'

// LIVE-REPAIR-3 C7 — dashboard/customers calls GET /api/aria/customer-intel?customer_id=<customers.id>.
// The route had only POST (405) and looked ids up in pos_customers. GET now resolves against
// `customers` and returns the panel's facts from completed sales — no model call.
//
// MUTATION CHECK: delete `export const GET = ...` from route.ts — the GET tests go red.

vi.mock('@anthropic-ai/sdk', () => ({ default: class { messages = { create: vi.fn() } } }))
vi.mock('@/lib/aria/ai-telemetry', () => ({ trackAICall: vi.fn() }))
vi.mock('@/lib/aria/get-business-context', () => ({ getBusinessContext: vi.fn(), hasEnoughData: vi.fn() }))
vi.mock('@/lib/aria/get-system-prompt', () => ({ getSystemPrompt: vi.fn() }))
vi.mock('@/lib/aria/write-outcome', () => ({ writeAriaOutcome: vi.fn() }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, fn: unknown) => fn }))

let owner = 'u1'
const salesFilters: Array<Record<string, unknown>> = []

vi.mock('@/lib/supabase-server', () => ({
  createServerSupabaseClient: () => ({
    auth: { getUser: async () => ({ data: { user: { id: owner } }, error: null }) },
    from: () => {
      const f: Record<string, unknown> = {}
      const q = { select: () => q, eq: (k: string, v: unknown) => { f[k] = v; return q },
        maybeSingle: async () => ({ data: f.user_id === 'u1' ? { id: 'b1' } : null, error: null }) }
      return q
    },
  }),
}))
vi.mock('@/lib/supabase-admin', () => ({
  supabaseAdmin: {
    from: (table: string) => {
      const f: Record<string, unknown> = {}
      const q: Record<string, unknown> = {}
      Object.assign(q, {
        select: () => q, is: () => q, order: () => q,
        eq: (k: string, v: unknown) => { f[k] = v; return q },
        in: (k: string, v: unknown) => { f[k] = v; return q },
        maybeSingle: async () => table === 'customers' && f.id === 'c1'
          ? { data: { id: 'c1', business_id: 'b1', phone: '0400', email: null }, error: null }
          : { data: null, error: null },
        limit: async () => {
          if (table === 'pos_customers') return { data: [{ id: 'pc9' }], error: null }
          salesFilters.push({ ...f })
          if (f.customer_phone === '0400') return { data: [
            { id: 's2', total_amount: 12, created_at: '2026-12-10T01:00:00Z', pos_sale_items: [{ product_name: 'Latte', quantity: 2 }] },
          ], error: null }
          return { data: [
            { id: 's1', total_amount: 8.5, created_at: '2026-12-03T01:00:00Z', pos_sale_items: [{ product_name: 'Latte', quantity: 1 }, { product_name: 'Muffin', quantity: 1 }] },
          ], error: null }
        },
      })
      return q
    },
  },
}))

beforeEach(() => { owner = 'u1'; salesFilters.length = 0 })

async function get(id: string) {
  const mod = await import('./route') as Record<string, unknown>
  const GET = mod.GET as ((r: Request) => Promise<Response>) | undefined
  expect(GET, 'GET handler must exist').toBeTypeOf('function')
  return GET!(new Request('http://t/api/aria/customer-intel?customer_id=' + id))
}

describe('GET /api/aria/customer-intel — the customers panel', () => {
  it('resolves a customers.id and returns purchases, favourite and frequency from completed sales', async () => {
    const res = await get('c1')
    expect(res.status).toBe(200)
    const d = await res.json()
    expect(d.purchases).toHaveLength(2)
    expect(d.purchases[0]).toEqual({ date: '2026-12-10T01:00:00Z', amount: 12, items: '2× Latte' })
    expect(d.favourite_product).toBe('Latte')
    expect(d.visit_frequency).toBe('About every 7 days')
    expect(salesFilters.every(f => f.status === 'completed' && f.business_id === 'b1')).toBe(true)
    expect(salesFilters[0].customer_id).toEqual(['c1', 'pc9'])
  })
  it('another owner gets 404', async () => {
    owner = 'u2'
    const res = await get('c1')
    expect(res.status).toBe(404)
  })
  it('unknown customer gets 404', async () => {
    const res = await get('nope')
    expect(res.status).toBe(404)
  })
})

describe('buildCustomerPanelIntel', () => {
  it('omits what it cannot compute', () => {
    expect(buildCustomerPanelIntel([])).toEqual({ purchases: [] })
    const one = buildCustomerPanelIntel([{ id: 'a', total_amount: 5, created_at: '2026-12-01T00:00:00Z', pos_sale_items: [] }])
    expect(one).not.toHaveProperty('visit_frequency')
    expect(one).not.toHaveProperty('favourite_product')
  })
})
