import { describe, it, expect, vi, beforeEach } from 'vitest'

// FIX-SECURITY-LEFTOVERS-1 P7 — aria/pos-insight and aria/pos-suggestions resolved
// `body.business_id ?? getBid()` with no ownership check (safe only because their RLS reads return
// nothing for a foreign id). A supplied id the user cannot use → 404 before any read; the in-repo
// callers (pos/page, pos/dashboard, terminal) send no business_id and must be unaffected.
//
// MUTATION CHECK: delete either route's userCanUseBusiness block → its "foreign" case goes red.

const OWN = '11111111-1111-4111-8111-111111111111'
const FOREIGN = '22222222-2222-4222-8222-222222222222'
let reads: string[] = []

function chain(table: string) {
  const handler: ProxyHandler<object> = {
    get(_t, prop) {
      if (prop === 'then') return (res: (v: unknown) => unknown) => { reads.push(table); return res({ data: [], error: null }) }
      if (prop === 'maybeSingle' || prop === 'single') return async () => { reads.push(table); return { data: null, error: null } }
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
      : chain(t),
  }),
}))
vi.mock('@/lib/auth/get-bid', () => ({ userCanUseBusiness: async (_u: string, b: string) => b === OWN }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, fn: unknown) => fn }))
vi.mock('@/lib/aria/get-business-context', () => ({ getBusinessContext: async () => '{}', hasEnoughData: () => false }))
vi.mock('@/lib/aria/get-system-prompt', () => ({ getSystemPrompt: () => '' }))
vi.mock('@/lib/aria/write-outcome', () => ({ writeAriaOutcome: async () => {} }))
vi.mock('@/lib/aria/ai-telemetry', () => ({ trackAICall: async () => ({ content: [] }) }))

beforeEach(() => { reads = [] })
type H = (r: Request) => Promise<Response>
const post = (body: Record<string, unknown>) => new Request('http://t/x', {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
})

const ROUTES: Array<[string, () => Promise<{ POST: unknown }>, Record<string, unknown>]> = [
  ['aria/pos-insight', () => import('./pos-insight/route'), {}],
  ['aria/pos-suggestions', () => import('./pos-suggestions/route'), { cart_item_ids: [OWN] }],
]

describe('POS insight routes refuse a supplied business the user cannot use', () => {
  for (const [name, load, extra] of ROUTES) {
    it(`${name}: foreign business_id → 404, nothing read`, async () => {
      const { POST } = await load()
      const res = await (POST as H)(post({ ...extra, business_id: FOREIGN }))
      expect(res.status).toBe(404)
      expect(reads).toEqual([])
    })
    it(`${name}: own business_id → not refused`, async () => {
      const { POST } = await load()
      const res = await (POST as H)(post({ ...extra, business_id: OWN }))
      expect(res.status).not.toBe(404)
    })
    it(`${name}: business_id omitted (what every in-repo caller sends) → not refused`, async () => {
      const { POST } = await load()
      const res = await (POST as H)(post({ ...extra }))
      expect(res.status).not.toBe(404)
    })
  }
})
