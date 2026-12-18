import { describe, it, expect, vi, beforeEach } from 'vitest'

// LIVE-REPAIR-4 B3 — approving an already-approved payroll run added its gross/tax/super to every
// staff member's YTD again. Approval is now a compare-and-set on the status that was read.
//
// MUTATION CHECK: drop the `if (run.status === 'approved')` line and the `.eq('status', run.status)`
// + matched-rows check, and both 409 tests go red (YTD gets written twice).

const h = vi.hoisted(() => {
  const state = {
    run: null as null | Record<string, unknown>,
    casMatches: true,          // does the conditional update match a row?
    flipError: null as null | { message: string },
    ytdError: null as null | { message: string },
  }
  const writes: { table: string; payload: Record<string, unknown>; filters: Record<string, unknown> }[] = []
  function fakeDb() {
    return {
      auth: { getUser: async () => ({ data: { user: { id: 'u1', email: 'o@x.test' } }, error: null }) },
      from: (table: string) => {
        let op = 'select'
        const filters: Record<string, unknown> = {}
        const q: Record<string, unknown> = {}
        q.select = () => q
        q.eq = (c: string, v: unknown) => { filters[c] = v; return q }
        q.update = (p: Record<string, unknown>) => { op = 'update'; writes.push({ table, payload: p, filters }); return q }
        q.maybeSingle = async () => {
          if (table === 'payroll_runs') return { data: state.run, error: null }
          if (table === 'businesses') return { data: { id: 'b1' }, error: null }
          return { data: { ytd_gross_cents: 1000, ytd_tax_cents: 100, ytd_super_cents: 50 }, error: null }
        }
        q.then = (resolve: (v: unknown) => unknown) => {
          if (table === 'payroll_runs' && op === 'update') {
            if (state.flipError) return resolve({ data: null, error: state.flipError })
            const matched = state.casMatches && (!('status' in filters) || filters.status === state.run?.status)
            return resolve({ data: matched ? [{ id: 'r1' }] : [], error: null })
          }
          if (table === 'staff_members' && op === 'update') return resolve({ data: null, error: state.ytdError })
          return resolve({ data: null, error: null })
        }
        return q
      },
    }
  }
  return { state, writes, fakeDb }
})

vi.mock('@/lib/supabase-server', () => ({ createServerSupabaseClient: () => h.fakeDb() }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: h.fakeDb() }))

const LINES = [
  { staff_member_id: 's1', gross_pay_cents: 200, tax_withheld_cents: 20, super_cents: 10 },
  { staff_member_id: 's2', gross_pay_cents: 300, tax_withheld_cents: 30, super_cents: 15 },
]

async function call(): Promise<Response> {
  const { POST } = await import('./route')
  return POST(new Request('http://aria.test/api/staff/payroll/approve', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ run_id: 'r1' }),
  }))
}

const ytdWrites = () => h.writes.filter(w => w.table === 'staff_members')

beforeEach(() => {
  h.writes.length = 0
  h.state.run = { id: 'r1', business_id: 'b1', status: 'draft', line_items: LINES }
  h.state.casMatches = true
  h.state.flipError = null
  h.state.ytdError = null
})

describe('B3 — payroll approval happens once', () => {
  it('a draft run approves and adds YTD exactly once per line (amounts unchanged)', async () => {
    const res = await call()
    expect(res.status).toBe(200)
    expect(ytdWrites().map(w => w.payload)).toEqual([
      { ytd_gross_cents: 1200, ytd_tax_cents: 120, ytd_super_cents: 60 },
      { ytd_gross_cents: 1300, ytd_tax_cents: 130, ytd_super_cents: 65 },
    ])
  })

  it('an already-approved run is a 409 and YTD is not touched', async () => {
    h.state.run!.status = 'approved'
    const res = await call()
    expect(res.status).toBe(409)
    expect(ytdWrites()).toHaveLength(0)
  })

  it('a concurrent approval (status changed after the read) is a 409 and YTD is not touched', async () => {
    h.state.casMatches = false
    const res = await call()
    expect(res.status).toBe(409)
    expect(ytdWrites()).toHaveLength(0)
  })

  it('a failed status update is a 500 and YTD is not touched', async () => {
    h.state.flipError = { message: 'boom' }
    const res = await call()
    expect(res.status).toBe(500)
    expect(ytdWrites()).toHaveLength(0)
  })

  it('a failed YTD write is reported, not returned as ok', async () => {
    h.state.ytdError = { message: 'nope' }
    const res = await call()
    expect(res.status).toBe(500)
    const j = await res.json() as { ytd_failed_staff_ids: string[] }
    expect(j.ytd_failed_staff_ids).toEqual(['s1', 's2'])
  })
})
