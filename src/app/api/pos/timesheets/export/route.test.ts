import { describe, it, expect, vi, beforeEach } from 'vitest'
import { state, reset, call } from '@/app/api/pos/lr5-fake-db'

// SCAM-FIX-1 P4 — the timesheet/payroll export resolved the business from user_active_business
// as-is (browser-writable; RLS checks only user_id). It now uses the canonical getBid, which only
// returns a business the user owns or is a POS user of.
// MUTATION CHECK: restore the local trusting getBid → 'foreign business' goes red.

vi.mock('@/lib/supabase-server', async () => ({ createServerSupabaseClient: (await import('@/app/api/pos/lr5-fake-db')).fakeDb }))
vi.mock('@/lib/supabase-admin', async () => ({ supabaseAdmin: (await import('@/app/api/pos/lr5-fake-db')).fakeDb() }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, h: unknown) => h }))
const recordDataExport = vi.fn(async (_a: unknown) => undefined)
vi.mock('@/lib/security/export-watch', () => ({ recordDataExport: (a: unknown) => recordDataExport(a) }))

import { GET } from './route'
const url = 'http://aria.test/api/pos/timesheets/export?start_date=2026-12-01&end_date=2026-12-14&format=csv'

beforeEach(() => {
  reset(); recordDataExport.mockClear()
  state.tables.businesses = [{ id: 'mine', user_id: 'u1', is_active: true }, { id: 'victim', user_id: 'someone-else', is_active: true }]
  state.tables.pos_users = []
})

describe('GET /api/pos/timesheets/export — business resolution', () => {
  it('a user_active_business row pointing at a foreign business is not trusted', async () => {
    state.tables.user_active_business = [{ user_id: 'u1', business_id: 'victim' }]
    const res = await call(GET, new Request(url))
    expect(res.status).toBe(200)
    const calls = recordDataExport.mock.calls.map(c => (c[0] as { businessId: string }).businessId)
    expect(calls).toEqual(['mine'])
  })
  it('the user\'s own active business still exports', async () => {
    state.tables.user_active_business = [{ user_id: 'u1', business_id: 'mine' }]
    const res = await call(GET, new Request(url))
    expect(res.status).toBe(200)
  })
  it('a failed timesheet read is a 500, not an empty file', async () => {
    state.tables.user_active_business = [{ user_id: 'u1', business_id: 'mine' }]
    state.errors['pos_timesheets:select'] = { message: 'boom' }
    const res = await call(GET, new Request(url))
    expect(res.status).toBe(500)
    expect(recordDataExport).not.toHaveBeenCalled()
  })
})
