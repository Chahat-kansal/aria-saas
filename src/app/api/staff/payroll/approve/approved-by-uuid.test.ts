import { describe, it, expect, vi, beforeEach } from 'vitest'

// FIX-MONEY-1 P3 — POST /api/staff/payroll/approve wrote `approved_by: user.email` into
// payroll_runs.approved_by, a uuid column. Postgres rejects that (invalid input syntax for type
// uuid), approvePayrollRunOnce checks the error, so every approval here returned 500. The fake
// below rejects a non-uuid exactly as the column does.
//
// MUTATION CHECK: put `user.email` back in the route and this test goes red (500, not 200).

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const USER_ID = '0b7f3d1e-2c4a-4f6b-9d8e-1a2b3c4d5e6f'

const h = vi.hoisted(() => {
  const writes: { table: string; payload: Record<string, unknown> }[] = []
  function fakeDb() {
    return {
      auth: { getUser: async () => ({ data: { user: { id: '0b7f3d1e-2c4a-4f6b-9d8e-1a2b3c4d5e6f', email: 'owner@example.test' } }, error: null }) },
      from: (table: string) => {
        let op = 'select'
        let payload: Record<string, unknown> = {}
        const q: Record<string, unknown> = {}
        q.select = () => q
        q.eq = () => q
        q.update = (p: Record<string, unknown>) => { op = 'update'; payload = p; writes.push({ table, payload: p }); return q }
        q.maybeSingle = async () => {
          if (table === 'payroll_runs') return { data: { id: 'r1', business_id: 'b1', status: 'draft', line_items: [] }, error: null }
          if (table === 'businesses') return { data: { id: 'b1' }, error: null }
          return { data: null, error: null }
        }
        q.then = (resolve: (v: unknown) => unknown) => {
          if (table === 'payroll_runs' && op === 'update') {
            const by = payload.approved_by
            if (by != null && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(by))) {
              return resolve({ data: null, error: { message: `invalid input syntax for type uuid: "${String(by)}"`, code: '22P02' } })
            }
            return resolve({ data: [{ id: 'r1' }], error: null })
          }
          return resolve({ data: null, error: null })
        }
        return q
      },
    }
  }
  return { writes, fakeDb }
})

vi.mock('@/lib/supabase-server', () => ({ createServerSupabaseClient: () => h.fakeDb() }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: h.fakeDb() }))

beforeEach(() => { h.writes.length = 0 })

describe('POST /api/staff/payroll/approve', () => {
  it('records the approver as their user id (uuid), so the approval actually lands', async () => {
    const { POST } = await import('./route')
    const res = await POST(new Request('http://aria.test/api/staff/payroll/approve', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ run_id: 'r1' }),
    }))
    expect(res.status).toBe(200)
    const w = h.writes.find(x => x.table === 'payroll_runs')!
    expect(w.payload.approved_by).toBe(USER_ID)
    expect(String(w.payload.approved_by)).toMatch(UUID)
  })
})
