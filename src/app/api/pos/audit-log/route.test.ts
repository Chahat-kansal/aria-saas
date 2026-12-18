import { describe, it, expect, vi, beforeEach } from 'vitest'
import { state, reset, jsonReq, writesTo, call } from '@/app/api/pos/lr5-fake-db'

// SCAM-FIX-1 P2 — the till's scam-pause answer is logged to pos_audit_log through the ADMIN client
// (pos_audit_log has a SELECT-only RLS policy; a session insert is rejected).
// MUTATION CHECK: drop the error check → 'a failed insert is reported' goes red.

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

import { POST } from './route'
const U = 'http://aria.test/api/pos/audit-log'
const PU = '11111111-1111-4111-8111-111111111111'

beforeEach(() => { reset(); state.tables.pos_users = [{ id: PU, business_id: 'biz-1' }] })

describe('POST /api/pos/audit-log (scam pause)', () => {
  it('logs the acknowledgement with staff attribution', async () => {
    const res = await call(POST, jsonReq(U, 'POST', { kind: 'gift_card_sale', decision: 'continued', amount: 300, pos_user_id: PU }))
    expect(res.status).toBe(201)
    const w = writesTo('pos_audit_log', 'insert')[0].payload as Record<string, unknown>
    expect(w).toMatchObject({ business_id: 'biz-1', action: 'scam_warning_acknowledged', reason_code: 'gift_card_sale', amount: 300, pos_user_id: PU, performed_by: 'u1' })
  })
  it('a pos user from another business is not attributed', async () => {
    state.tables.pos_users = [{ id: PU, business_id: 'other' }]
    await call(POST, jsonReq(U, 'POST', { kind: 'refund_to_other_card', decision: 'cancelled', amount: 40, pos_user_id: PU }))
    const w = writesTo('pos_audit_log', 'insert')[0].payload as Record<string, unknown>
    expect(w.pos_user_id).toBeNull()
    expect(w.action).toBe('scam_warning_cancelled')
  })
  it('rejects unknown kinds', async () => {
    const res = await call(POST, jsonReq(U, 'POST', { kind: 'anything', decision: 'continued' }))
    expect(res.status).toBe(400)
    expect(writesTo('pos_audit_log', 'insert')).toHaveLength(0)
  })
  it('a failed insert is reported, not swallowed', async () => {
    state.errors['pos_audit_log:insert'] = { message: 'rls' }
    const res = await call(POST, jsonReq(U, 'POST', { kind: 'gift_card_sale', decision: 'continued', amount: 1 }))
    expect(res.status).toBe(500)
  })
})
