import { describe, it, expect, vi, beforeEach } from 'vitest'
import { state, reset, jsonReq, writesTo } from '@/app/api/pos/lr5-fake-db'

// LIVE-REPAIR-5 A4 — PATCH used `.update(body)`.
// MUTATION CHECK: replace the allow-list loop with `Object.assign(body, raw)` and this goes red.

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

describe('A4 pos/customer-groups PATCH', () => {
  it('an attack body never reaches the write; the real caller body does (minus non-columns)', async () => {
    const res = await call(PATCH, jsonReq(U + '/customer-groups?id=g1', 'PATCH', { name: 'VIP', description: null, discount_percent: 10, id: 'x', business_id: 'evil' }))
    expect(res.status).toBe(200)
    expect(writesTo('pos_customer_groups', 'update')[0].payload).toEqual({ name: 'VIP', discount_percent: 10 })
  })
})
