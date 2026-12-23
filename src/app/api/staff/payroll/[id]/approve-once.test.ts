import { describe, it, expect, vi, beforeEach } from 'vitest'

// LIVE-REPAIR-4 — PATCH /api/staff/payroll/[id] approved a run WITHOUT adding YTD, so YTD depended
// on which route approved it. It now goes through the same once-only approval as /approve
// (src/lib/staff/approve-payroll-run.ts).
//
// MUTATION CHECK: restore the route's own `.update({ status: 'approved', ... }).eq('id', ...)` in
// place of approvePayrollRunOnce and the YTD and 409 tests go red.

const h = vi.hoisted(() => {
  const state = {
    run: null as null | Record<string, unknown>,
    casMatches: true,
    lockError: null as null | { message: string },
  }
  const writes: { table: string; payload: Record<string, unknown> }[] = []
  function fakeDb() {
    return {
      auth: { getUser: async () => ({ data: { user: { id: 'u1' } }, error: null }) },
      from: (table: string) => {
        let op = 'select'
        const filters: Record<string, unknown> = {}
        const q: Record<string, unknown> = {}
        q.select = () => q
        q.in = () => q
        q.eq = (c: string, v: unknown) => { filters[c] = v; return q }
        q.update = (p: Record<string, unknown>) => { op = 'update'; writes.push({ table, payload: p }); return q }
        q.maybeSingle = async () => {
          if (table === 'payroll_runs') return { data: state.run, error: null }
          return { data: { ytd_gross_cents: 1000, ytd_tax_cents: 100, ytd_super_cents: 50 }, error: null }
        }
        q.then = (resolve: (v: unknown) => unknown) => {
          if (table === 'payroll_runs' && op === 'update') {
            const matched = state.casMatches && (!('status' in filters) || filters.status === state.run?.status)
            return resolve({ data: matched ? [{ id: 'r1' }] : [], error: null })
          }
          if (table === 'payroll_line_items') return resolve({ data: [{ timesheet_ids: ['t1'] }], error: null })
          if (table === 'pos_timesheets') return resolve({ data: null, error: state.lockError })
          return resolve({ data: null, error: null })
        }
        return q
      },
    }
  }
  return { state, writes, fakeDb }
})

// Who may pass the owner gate is tested in lib/staff/team3-lock.test.ts; here the signed-in user is the owner.
vi.mock('@/lib/staff/team-actor', async orig => (await import('@/lib/staff/test-owner')).ownerGates(orig))
vi.mock('@/lib/supabase-server', () => ({ createServerSupabaseClient: () => h.fakeDb() }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: h.fakeDb() }))
vi.mock('@/lib/auth/get-bid', () => ({ getBid: async () => 'b1' }))

async function call(): Promise<Response> {
  const { PATCH } = await import('./route')
  return PATCH(new Request('http://aria.test/api/staff/payroll/r1', { method: 'PATCH' }), { params: { id: 'r1' } }) as Promise<Response>
}
const ytd = () => h.writes.filter(w => w.table === 'staff_members').map(w => w.payload)

beforeEach(() => {
  h.writes.length = 0
  h.state.run = { status: 'draft', line_items: [{ staff_member_id: 's1', gross_pay_cents: 200, tax_withheld_cents: 20, super_cents: 10 }] }
  h.state.casMatches = true
  h.state.lockError = null
})

describe('payroll/[id] PATCH approves through the once-only path', () => {
  it('approving a draft adds YTD once and locks timesheets', async () => {
    const res = await call()
    expect(res.status).toBe(200)
    expect(ytd()).toEqual([{ ytd_gross_cents: 1200, ytd_tax_cents: 120, ytd_super_cents: 60 }])
    expect(h.writes.some(w => w.table === 'pos_timesheets')).toBe(true)
    const flip = h.writes.find(w => w.table === 'payroll_runs')!.payload
    expect(flip.status).toBe('approved')
    expect(flip.approved_by).toBe('u1')
  })

  it('an already-approved run is a 409; no YTD, no timesheet lock', async () => {
    h.state.run!.status = 'approved'
    const res = await call()
    expect(res.status).toBe(409)
    expect(ytd()).toHaveLength(0)
    expect(h.writes.some(w => w.table === 'pos_timesheets')).toBe(false)
  })

  it('losing the race to /approve is a 409; no YTD', async () => {
    h.state.casMatches = false
    const res = await call()
    expect(res.status).toBe(409)
    expect(ytd()).toHaveLength(0)
  })

  it('a failed timesheet lock is reported, not ok', async () => {
    h.state.lockError = { message: 'lock failed' }
    const res = await call()
    expect(res.status).toBe(500)
  })
})
