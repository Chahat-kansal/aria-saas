import { describe, it, expect, vi, beforeEach } from 'vitest'

// FIX-AUTHZ-SWEEP-1 — the five agent GET routes resolved the business with
//   supabaseAdmin.from('businesses').eq(business_id ? 'id' : 'user_id', business_id ?? user.id)
// i.e. when ?business_id= was supplied the ADMIN lookup matched on id alone, so any signed-in user
// read any business's CLV / flash-revenue / menu-engineering data. The admin mock below returns a
// row for ANY id (exactly what the service role does), so only the new ownership check can 404.
//
// MUTATION CHECK: delete the `if (business_id && !(await userCanUseBusiness(...)))` block from any of
// the five routes — its "foreign id" case goes red (200 instead of 404).

const OWN = '11111111-1111-4111-8111-111111111111'
const FOREIGN = '22222222-2222-4222-8222-222222222222'
let adminTables: string[] = []

function chain(table: string) {
  const result = { data: table === 'businesses' ? { id: 'any' } : [], error: null, count: 0 }
  const handler: ProxyHandler<object> = {
    get(_t, prop) {
      if (prop === 'then') return (res: (v: unknown) => unknown) => res({ data: [], error: null, count: 0 })
      if (prop === 'maybeSingle' || prop === 'single') return async () => result
      return () => proxy
    },
  }
  const proxy: object = new Proxy({}, handler)
  return proxy
}

vi.mock('@/lib/supabase-server', () => ({
  createServerSupabaseClient: () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'u1' } }, error: null }) },
    from: (t: string) => chain(t),
  }),
}))
vi.mock('@/lib/supabase-admin', () => ({
  supabaseAdmin: { from: (t: string) => { adminTables.push(t); return chain(t) } },
}))
vi.mock('@/lib/auth/get-bid', () => ({
  userCanUseBusiness: async (_u: string, b: string) => b === OWN,
}))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, fn: unknown) => fn }))
vi.mock('@/lib/agents/clv-agent', () => ({ CLV_PREDICTION_GROUNDING: '' }))
vi.mock('@/lib/agents/flash-revenue-agent', () => ({ FlashRevenueAgent: class {} }))
vi.mock('@/lib/agents/menu-engineering-agent', () => ({ MenuEngineeringAgent: class {} }))

beforeEach(() => { adminTables = [] })

const ROUTES: Array<[string, () => Promise<{ GET: unknown }>]> = [
  ['agents/clv', () => import('./clv/route')],
  ['agents/clv/customers', () => import('./clv/customers/route')],
  ['agents/flash-revenue', () => import('./flash-revenue/route')],
  ['agents/menu-engineering/actions', () => import('./menu-engineering/actions/route')],
  ['agents/menu-engineering/scores', () => import('./menu-engineering/scores/route')],
]

describe('agent GET routes refuse a business_id the caller cannot use', () => {
  for (const [name, load] of ROUTES) {
    it(`${name}: foreign business_id → 404, no admin read`, async () => {
      const { GET } = await load()
      const res = await (GET as (r: Request) => Promise<Response>)(new Request(`http://t/api/${name}?business_id=${FOREIGN}`))
      expect(res.status).toBe(404)
      expect(adminTables).toEqual([])
    })
    it(`${name}: own business_id is not refused`, async () => {
      const { GET } = await load()
      const res = await (GET as (r: Request) => Promise<Response>)(new Request(`http://t/api/${name}?business_id=${OWN}`))
      expect(res.status).not.toBe(404)
      expect(adminTables[0]).toBe('businesses')
    })
  }
})
