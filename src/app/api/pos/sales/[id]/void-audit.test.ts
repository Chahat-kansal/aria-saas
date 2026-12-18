import { describe, it, expect, vi, beforeEach } from 'vitest'
import { state, reset, jsonReq, writesTo, call } from '@/app/api/pos/lr5-fake-db'

// SCAM-FIX-1 P6 — the till's live void (/pos/void → PATCH ?action=void) and the unlinked refund now
// write pos_audit_log through the shared admin writer, naming the till's POS user when it belongs to
// the business. MUTATION CHECK: remove the writeAuditLog call from the PATCH void branch → red.

vi.mock('@/lib/supabase-server', async () => ({ createServerSupabaseClient: (await import('@/app/api/pos/lr5-fake-db')).fakeDb }))
vi.mock('@/lib/supabase-admin', async () => ({ supabaseAdmin: (await import('@/app/api/pos/lr5-fake-db')).fakeDb() }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, h: unknown) => h }))
vi.mock('@/lib/pos/sale-audit', () => ({ logSaleEdit: async () => undefined }))
vi.mock('@/lib/loyalty/reverseEarnOnSale', () => ({ reverseEarnOnSale: async () => undefined }))
vi.mock('@/lib/inventory/outlet-stock', () => ({ resolveOutletId: async () => null, adjustOutletStock: async () => 0 }))
vi.mock('@/lib/inventory/record-sale-movement', () => ({ recordSaleMovements: async () => undefined, VOID_MOVEMENT_TYPE: 'void', REFUND_MOVEMENT_TYPE: 'refund' }))
vi.mock('@/lib/pos/manager-token', () => ({ verifyManagerToken: (t: string) => (t === 'ok' ? '33333333-3333-4333-8333-333333333333' : null) }))

import { PATCH } from './route'
import { POST as UNLINKED } from '../../refund-unlinked/route'

const PU = '22222222-2222-4222-8222-222222222222'
beforeEach(() => {
  reset()
  state.tables.user_active_business = [{ user_id: 'u1', business_id: 'b1' }]
  state.tables.pos_sales = [{ id: 's1', business_id: 'b1', status: 'completed', total_amount: 42 }]
  state.tables.pos_sale_items = []
  state.tables.pos_users = [{ id: PU, business_id: 'b1', is_active: true, name: 'Ana', role: 'cashier' }]
})

describe('till void writes an attributed audit row', () => {
  it('PATCH ?action=void → pos_audit_log void row with the staff member', async () => {
    const res = await call(PATCH, jsonReq('http://aria.test/api/pos/sales/s1?action=void', 'PATCH', { reason: 'wrong item', pos_user_id: PU }), { params: { id: 's1' } })
    expect(res.status).toBe(200)
    const row = writesTo('pos_audit_log', 'insert')[0]?.payload as Record<string, unknown>
    expect(row).toMatchObject({ business_id: 'b1', action: 'void', sale_id: 's1', amount: 42, pos_user_id: PU, performed_by: 'u1', reason_note: 'wrong item' })
  })
  it('a pos user id from another business is not attributed', async () => {
    state.tables.pos_users = [{ id: PU, business_id: 'other', is_active: true }]
    await call(PATCH, jsonReq('http://aria.test/api/pos/sales/s1?action=void', 'PATCH', { pos_user_id: PU }), { params: { id: 's1' } })
    expect((writesTo('pos_audit_log', 'insert')[0]?.payload as Record<string, unknown>).pos_user_id).toBeNull()
  })
})

describe('unlinked refund writes an attributed audit row', () => {
  it('records refund, approver and staff', async () => {
    const res = await call(UNLINKED, jsonReq('http://aria.test/api/pos/refund-unlinked', 'POST', { manager_token: 'ok', amount: 15, pos_user_id: PU }))
    expect(res.status).toBe(200)
    const row = writesTo('pos_audit_log', 'insert')[0]?.payload as Record<string, unknown>
    expect(row).toMatchObject({ action: 'refund', amount: 15, pos_user_id: PU, manager_approved_by: '33333333-3333-4333-8333-333333333333' })
  })
})
