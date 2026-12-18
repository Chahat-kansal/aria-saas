import { describe, it, expect, vi, beforeEach } from 'vitest'
import { state, reset, jsonReq, writesTo } from '@/app/api/pos/lr5-fake-db'

// LIVE-REPAIR-5 A6 — PATCH stored the whole body as the policy JSON and ignored the update error.
// MUTATION CHECK: store `raw` in place of `policies` (first red) or drop the error check (second red).

vi.mock('@/lib/supabase-server', async () => ({ createServerSupabaseClient: (await import('@/app/api/pos/lr5-fake-db')).fakeDb }))
vi.mock('@/lib/supabase-admin', async () => ({ supabaseAdmin: (await import('@/app/api/pos/lr5-fake-db')).fakeDb() }))
vi.mock('@/lib/api/with-error-capture', async () => {
  const f = await import('@/app/api/pos/lr5-fake-db')
  return {
    withErrorCapture: (_n: string, h: unknown) => h,
    withBusinessContext: (_n: string, h: (req: Request, ctx: unknown, b: unknown) => unknown) =>
      (req: Request, ctx: unknown) => h(req, ctx, { supabase: f.fakeDb(), userId: 'u1', businessId: 'biz-1' }),
  }
})

const U = 'http://aria.test/api/pos'
beforeEach(() => {
  reset()
  state.tables.user_active_business = [{ user_id: 'u1', business_id: 'biz-1' }]

})

import { PATCH } from './route'
import { call } from '@/app/api/pos/lr5-fake-db'

describe('A6 pos/enterprise-policies PATCH', () => {
  it('only the caller\'s policy keys are stored', async () => {
    const res = await call(PATCH, jsonReq(U + '/enterprise-policies', 'PATCH', { max_discount_pct: 20, void_requires_manager: true, business_id: 'evil', injected: { a: 1 } }))
    expect(res.status).toBe(200)
    expect(writesTo('businesses', 'update')[0].payload).toEqual({ enterprise_policies: { max_discount_pct: 20, void_requires_manager: true } })
    expect(writesTo('businesses', 'update')[0].filters).toEqual([['id', 'biz-1']])
  })
  it('an update error is reported', async () => {
    state.errors['businesses:update'] = { message: 'boom' }
    const res = await call(PATCH, jsonReq(U + '/enterprise-policies', 'PATCH', { min_sale_amount: 1 }))
    expect(res.status).toBe(500)
  })
})
