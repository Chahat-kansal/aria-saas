import { describe, it, expect, vi, beforeEach } from 'vitest'
import { state, reset, jsonReq, writesTo } from '@/app/api/pos/lr5-fake-db'

// LIVE-REPAIR-5 A5 — POST never checked that product_id is the caller's.
// MUTATION CHECK: drop the pos_products ownership check and the first test goes red.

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
  state.tables.pos_products = [{ id: 'prod-own', business_id: 'biz-1' }, { id: 'prod-x', business_id: 'biz-2' }]
})

import { POST } from './route'
import { call } from '@/app/api/pos/lr5-fake-db'

describe('A5 pos/variants POST', () => {
  it('another business\'s product is refused', async () => {
    const res = await call(POST, jsonReq(U + '/variants', 'POST', { product_id: 'prod-x', name: 'Large' }))
    expect(res.status).toBe(403)
    expect(writesTo('pos_product_variants', 'insert')).toHaveLength(0)
  })
  it('the real caller body inserts for an own product', async () => {
    const res = await call(POST, jsonReq(U + '/variants', 'POST', { product_id: 'prod-own', name: 'Large', price: 5, barcode: null, stock_quantity: 0 }))
    expect(res.status).toBe(200)
    expect(writesTo('pos_product_variants', 'insert')[0].payload).toMatchObject({ product_id: 'prod-own', name: 'Large', price: 5, business_id: 'biz-1' })
  })
})
