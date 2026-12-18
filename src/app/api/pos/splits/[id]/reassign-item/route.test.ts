import { describe, it, expect, vi, beforeEach } from 'vitest'
import { state, reset, jsonReq, writesTo } from '@/app/api/pos/lr5-fake-db'

// LIVE-REPAIR-5 A5 — to_split_id was never checked; writes discarded errors; the upsert lacked business_id and ran after the delete.
// MUTATION CHECK: drop the target-split check (first test red) or put the delete back before the upsert (third test red).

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
  state.tables.businesses = [{ id: 'biz-1', user_id: 'u1' }]
  state.tables.pos_sale_splits = [
    { id: 's1', business_id: 'biz-1', sale_id: 'sale1' },
    { id: 's2', business_id: 'biz-1', sale_id: 'sale1' },
    { id: 'sx', business_id: 'biz-2', sale_id: 'saleX' },
  ]
})

import { POST } from './route'
import { call } from '@/app/api/pos/lr5-fake-db'

const ctx = { params: Promise.resolve({ id: 's1' }) }
describe('A5 splits/[id]/reassign-item', () => {
  it('a to_split_id of another business is refused and nothing is written', async () => {
    const res = await call(POST, jsonReq(U + '/splits/s1/reassign-item', 'POST', { sale_item_id: 'i1', to_split_id: 'sx' }), ctx)
    expect(res.status).toBe(403)
    expect(state.writes.filter(w => w.table === 'pos_split_items')).toHaveLength(0)
  })
  it('a split on the same sale receives the item, with business_id, then the source row is removed', async () => {
    const res = await call(POST, jsonReq(U + '/splits/s1/reassign-item', 'POST', { sale_item_id: 'i1', to_split_id: 's2', quantity_assigned: 1, amount_assigned: 4.5 }), ctx)
    expect(res.status).toBe(200)
    const ops = state.writes.filter(w => w.table === 'pos_split_items').map(w => w.op)
    expect(ops).toEqual(['upsert', 'delete'])
    expect(writesTo('pos_split_items', 'upsert')[0].payload).toEqual({ split_id: 's2', sale_item_id: 'i1', business_id: 'biz-1', quantity_assigned: 1, amount_assigned: 4.5 })
  })
  it('a failed write is reported and the item is not removed from its split', async () => {
    state.errors['pos_split_items:upsert'] = { message: 'boom' }
    const res = await call(POST, jsonReq(U + '/splits/s1/reassign-item', 'POST', { sale_item_id: 'i1', to_split_id: 's2' }), ctx)
    expect(res.status).toBe(500)
    expect(writesTo('pos_split_items', 'delete')).toHaveLength(0)
  })
})
