import { describe, it, expect, vi, beforeEach } from 'vitest'

// FIX-AUTHZ-SWEEP-1 P3 — three routes took ?/body business_id and read on the ADMIN path:
//   aria/supplier-ai-suggestions GET → any business's supplier suggestions
//   social/media GET                 → any business's media library
//   aria/price-intelligence POST     → any business's getBusinessContext() into the model prompt
// The admin mock returns rows for ANY id; only the ownership check can refuse.
//
// MUTATION CHECK: delete the `userCanUseBusiness` block from any of the three routes → its
// "foreign" case goes red.

const OWN = '11111111-1111-4111-8111-111111111111'
const FOREIGN = '22222222-2222-4222-8222-222222222222'
let adminTables: string[] = []
const ctx = vi.fn(async () => '{}')

function chain() {
  const handler: ProxyHandler<object> = {
    get(_t, prop) {
      if (prop === 'then') return (res: (v: unknown) => unknown) => res({ data: [], error: null })
      if (prop === 'maybeSingle' || prop === 'single') return async () => ({ data: null, error: null })
      return () => proxy
    },
  }
  const proxy: object = new Proxy({}, handler)
  return proxy
}

vi.mock('@/lib/supabase-server', () => ({
  createServerSupabaseClient: () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'u1' } }, error: null }) },
    from: (t: string) => t === 'user_active_business'
      ? { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { business_id: OWN }, error: null }) }) }) }
      : chain(),
  }),
}))
vi.mock('@/lib/supabase-admin', () => ({
  supabaseAdmin: { from: (t: string) => { adminTables.push(t); return chain() } },
}))
vi.mock('@/lib/auth/get-bid', () => ({ userCanUseBusiness: async (_u: string, b: string) => b === OWN }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, fn: unknown) => fn }))
vi.mock('@/lib/aria/get-business-context', () => ({ getBusinessContext: (...a: unknown[]) => ctx(...(a as [])), hasEnoughData: () => true }))
vi.mock('@/lib/aria/get-system-prompt', () => ({ getSystemPrompt: () => '' }))
vi.mock('@/lib/aria/write-outcome', () => ({ writeAriaOutcome: async () => {} }))
const track = vi.fn(async (_meta: { businessId?: string }, _fn: unknown) => ({ content: [] }))
vi.mock('@/lib/aria/ai-telemetry', () => ({ trackAICall: (...a: unknown[]) => track(...(a as [{ businessId?: string }, unknown])) }))
vi.mock('@/lib/inventory/resolve-cost', () => ({ resolveCostBatch: async () => new Map() }))

beforeEach(() => { adminTables = []; ctx.mockClear(); track.mockClear() })
type H = (r: Request) => Promise<Response>

describe('aria/supplier-ai-suggestions GET', () => {
  it('foreign business_id → 404, no admin read', async () => {
    const { GET } = await import('./aria/supplier-ai-suggestions/route')
    const res = await (GET as H)(new Request(`http://t/x?business_id=${FOREIGN}`))
    expect(res.status).toBe(404)
    expect(adminTables).toEqual([])
  })
  it('own business_id → 200', async () => {
    const { GET } = await import('./aria/supplier-ai-suggestions/route')
    const res = await (GET as H)(new Request(`http://t/x?business_id=${OWN}`))
    expect(res.status).toBe(200)
    expect(adminTables).toEqual(['supplier_ai_suggestions'])
  })
})

describe('social/media GET', () => {
  it('foreign business_id → 404, no admin read', async () => {
    const { GET } = await import('./social/media/route')
    const res = await (GET as H)(new Request(`http://t/x?business_id=${FOREIGN}`))
    expect(res.status).toBe(404)
    expect(adminTables).toEqual([])
  })
  it('own business_id → 200', async () => {
    const { GET } = await import('./social/media/route')
    const res = await (GET as H)(new Request(`http://t/x?business_id=${OWN}`))
    expect(res.status).toBe(200)
    expect(adminTables).toEqual(['business_media'])
  })
})

describe('aria/price-intelligence POST', () => {
  const post = (business_id: string) => new Request('http://t/x', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ business_id, cart_items: [{ product_id: 'p1', product_name: 'Flat white', quantity: 1 }] }),
  })
  it('foreign business_id → 404, business context never built', async () => {
    const prev = process.env.ANTHROPIC_API_KEY
    process.env.ANTHROPIC_API_KEY = 'test-not-a-key'
    try {
      const { POST } = await import('./aria/price-intelligence/route')
      const res = await (POST as H)(post(FOREIGN))
      expect(res.status).toBe(404)
      expect(ctx).not.toHaveBeenCalled()
    } finally {
      if (prev === undefined) delete process.env.ANTHROPIC_API_KEY; else process.env.ANTHROPIC_API_KEY = prev
    }
  })
  it('own business_id → 200', async () => {
    const { POST } = await import('./aria/price-intelligence/route')
    const res = await (POST as H)(post(OWN))
    expect(res.status).toBe(200)
  })

  // FIX-SECURITY-LEFTOVERS-1 item 3 — getBusinessContext() and the aria_ai_calls attribution took the
  // RAW body business_id, which is undefined when the client omits it. Both must get the server-
  // resolved id. MUTATION: put `business_id` back in either call → the matching case goes red.
  it('business_id omitted → context and telemetry use the server-resolved business', async () => {
    const prev = process.env.ANTHROPIC_API_KEY
    process.env.ANTHROPIC_API_KEY = 'test-not-a-key'
    try {
      const { POST } = await import('./aria/price-intelligence/route')
      const res = await (POST as H)(new Request('http://t/x', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ cart_items: [{ product_id: 'p1', product_name: 'Flat white', quantity: 1 }] }),
      }))
      expect(res.status).toBe(200)
      expect(ctx).toHaveBeenCalledTimes(1)
      expect((ctx.mock.calls[0] as unknown[])[0]).toBe(OWN)
      expect(track).toHaveBeenCalledTimes(1)
      expect(track.mock.calls[0][0].businessId).toBe(OWN)
    } finally {
      if (prev === undefined) delete process.env.ANTHROPIC_API_KEY; else process.env.ANTHROPIC_API_KEY = prev
    }
  })
})
