import { describe, it, expect, vi, beforeEach } from 'vitest'
import { state, reset, jsonReq, writesTo } from '@/app/api/pos/lr5-fake-db'

// LIVE-REPAIR-5 A2 — PATCH spread the whole body into pos_customers (business_id, loyalty balances, invite token).
// MUTATION CHECK: replace the allow-list loop with `Object.assign(body, raw)` and the first test goes red.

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
  state.tables.pos_customers = [{ id: 'c1', business_id: 'biz-1' }]
})

import { PATCH } from './route'
import { call } from '@/app/api/pos/lr5-fake-db'

const ATTACK = { id: 'x', business_id: 'evil', created_at: '2000-01-01', points_balance: 9999, stamps_count: 99, loyalty_points: 9999, loyalty_balance: 9999, loyalty_invite_token: 'tok' }

describe('A2 pos/customers PATCH', () => {
  it('an attack body never reaches the write', async () => {
    const res = await call(PATCH, jsonReq(U + '/customers?id=c1', 'PATCH', { notes: 'regular', ...ATTACK }))
    expect(res.status).toBe(200)
    const w = writesTo('pos_customers', 'update')[0]
    for (const k of Object.keys(ATTACK)) expect(w.payload).not.toHaveProperty(k)
    expect((w.payload as Record<string, unknown>).notes).toBe('regular')
    expect(w.filters).toContainEqual(['business_id', 'biz-1'])
  })
  it('the real caller bodies reach the write unchanged', async () => {
    await call(PATCH, jsonReq(U + '/customers?id=c1', 'PATCH', { sms_consent: true, email_consent: false }))
    expect(writesTo('pos_customers', 'update')[0].payload).toMatchObject({ sms_consent: true, email_consent: false, marketing_consent: true, consent_source: 'staff_update' })
  })
  it('a body with nothing writable is refused, not written', async () => {
    const res = await call(PATCH, jsonReq(U + '/customers?id=c1', 'PATCH', { points_balance: 5 }))
    expect(res.status).toBe(400)
    expect(writesTo('pos_customers', 'update')).toHaveLength(0)
  })
})
