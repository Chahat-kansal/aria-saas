import { describe, it, expect, vi, beforeEach } from 'vitest'
import { state, reset, call } from '@/app/api/pos/lr5-fake-db'

// SCAM-FIX-1 P4 — linesQ.error was never read: a failed line-items read produced a valid-looking
// payroll CSV with no staff in it. Now a 500.
// MUTATION CHECK: drop the linesQ.error check → 'failed lines read' goes red.

vi.mock('@/lib/supabase-server', async () => ({ createServerSupabaseClient: (await import('@/app/api/pos/lr5-fake-db')).fakeDb }))
vi.mock('@/lib/supabase-admin', async () => ({ supabaseAdmin: (await import('@/app/api/pos/lr5-fake-db')).fakeDb() }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, h: unknown) => h }))
vi.mock('@/lib/security/export-watch', () => ({ recordDataExport: async () => undefined }))

import { GET } from './route'
const ctx = { params: { id: 'run-1' } }

beforeEach(() => {
  reset()
  state.tables.businesses = [{ id: 'mine', user_id: 'u1', is_active: true, name: 'Sip' }]
  state.tables.user_active_business = [{ user_id: 'u1', business_id: 'mine' }]
  state.tables.payroll_runs = [{ id: 'run-1', business_id: 'mine', period_start: '2026-12-01', period_end: '2026-12-14', status: 'approved' }]
  state.tables.payroll_line_items = [{ payroll_run_id: 'run-1', staff_name: 'Ana', hours_worked: 10 }]
})

describe('GET /api/staff/payroll/[id]/export', () => {
  it('exports when reads succeed', async () => {
    const res = await call(GET, new Request('http://aria.test/x'), ctx)
    expect(res.status).toBe(200)
  })
  it('a failed lines read is a 500, not an empty CSV', async () => {
    state.errors['payroll_line_items:select'] = { message: 'boom' }
    const res = await call(GET, new Request('http://aria.test/x'), ctx)
    expect(res.status).toBe(500)
  })
})
