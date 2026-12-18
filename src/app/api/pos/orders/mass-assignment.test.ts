import { describe, it, expect, vi, beforeEach } from 'vitest'
import { state, reset, jsonReq, writesTo } from '@/app/api/pos/lr5-fake-db'

// LIVE-REPAIR-5 A3 — POST spread the body into the insert; PATCH used `.update(body)`.
// MUTATION CHECK: use `parsed.data` in place of `pickWritable(parsed.data, PURCHASE_ORDER_WRITABLE)` and these go red.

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

import { POST, PATCH } from './route'
import { call } from '@/app/api/pos/lr5-fake-db'

describe('A3 pos/orders', () => {
  it('POST: an attack body never reaches the insert; the real caller body does', async () => {
    const res = await call(POST, jsonReq(U + '/orders', 'POST', { source: 'manual', created_by: 'user', id: 'x', business_id: 'evil', order_number: 'HACK', created_at: '2000-01-01' }))
    expect(res.status).toBe(200)
    expect(writesTo('pos_purchase_orders', 'insert')[0].payload).toEqual({ status: 'draft', source: 'manual', created_by: 'user', business_id: 'biz-1', order_number: 'PO-TEST-0001' })
  })
  it('PATCH: only allow-listed columns are written', async () => {
    const res = await call(PATCH, jsonReq(U + '/orders?id=o1', 'PATCH', { status: 'sent', id: 'x', business_id: 'evil', created_at: '2000-01-01' }))
    expect(res.status).toBe(200)
    expect(writesTo('pos_purchase_orders', 'update')[0].payload).toEqual({ status: 'sent' })
  })
})
