import { describe, it, expect, vi, beforeEach } from 'vitest'
import { state, reset, jsonReq, writesTo } from '@/app/api/pos/lr5-fake-db'

// LIVE-REPAIR-5 A3 — the bulk lines PATCH spread each line (id, business_id, order_id) into the update.
// MUTATION CHECK: spread `...line` in place of `...pickWritable(line, PURCHASE_ORDER_LINE_WRITABLE)` and this goes red.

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

describe('A3 pos/orders/[id]/lines PATCH', () => {
  it('only allow-listed line columns are written, scoped to the order and business', async () => {
    const res = await call(PATCH, jsonReq(U + '/orders/o1/lines', 'PATCH', { lines: [{ id: 'l1', business_id: 'evil', order_id: 'o9', created_at: 'x', confirmed_price: 2 }] }), { params: Promise.resolve({ id: 'o1' }) })
    expect(res.status).toBe(200)
    const w = writesTo('pos_purchase_order_lines', 'update')[0]
    expect(Object.keys(w.payload as object).sort()).toEqual(['confirmed_price', 'updated_at'])
    expect(w.filters).toEqual([['id', 'l1'], ['business_id', 'biz-1'], ['order_id', 'o1']])
  })
})
