import { describe, it, expect, vi, beforeEach } from 'vitest'
import { state, reset, jsonReq, call } from '@/app/api/pos/lr5-fake-db'

// SCAM-FIX-1 P5 — business_id may be omitted; the route resolves it with the canonical getBid and
// membership still gates it. MUTATION CHECK: revert to '' when omitted → 'omitted' goes red (400).

vi.mock('@/lib/supabase-server', async () => ({ createServerSupabaseClient: (await import('@/app/api/pos/lr5-fake-db')).fakeDb }))
vi.mock('@/lib/supabase-admin', async () => ({ supabaseAdmin: (await import('@/app/api/pos/lr5-fake-db')).fakeDb() }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, h: unknown) => h }))
const resolveMembership = vi.fn(async (_u: string, b: string) => (b === 'mine' ? { is_owner: true, role: 'owner' } : null))
vi.mock('@/lib/access/membership', () => ({ resolveMembership: (u: string, b: string) => resolveMembership(u, b) }))
const recordDataExport = vi.fn(async (_a: unknown) => ({ logged: true, flags: [] }))
vi.mock('@/lib/security/export-watch', () => ({ recordDataExport: (a: unknown) => recordDataExport(a) }))

import { POST } from './route'
const U = 'http://aria.test/api/security/export-seen'

beforeEach(() => {
  reset(); recordDataExport.mockClear(); resolveMembership.mockClear()
  state.tables.businesses = [{ id: 'mine', user_id: 'u1', is_active: true }]
  state.tables.user_active_business = [{ user_id: 'u1', business_id: 'mine' }]
})

describe('POST /api/security/export-seen', () => {
  it('omitted business_id is resolved and recorded', async () => {
    const res = await call(POST, jsonReq(U, 'POST', { kind: 'staff', row_count: 5, source: 'POS timesheets CSV' }))
    expect(res.status).toBe(200)
    expect((recordDataExport.mock.calls[0][0] as { businessId: string }).businessId).toBe('mine')
  })
  it('an explicit foreign business_id is still refused', async () => {
    const res = await call(POST, jsonReq(U, 'POST', { business_id: 'victim', kind: 'staff', row_count: 5 }))
    expect(res.status).toBe(403)
    expect(recordDataExport).not.toHaveBeenCalled()
  })
})
