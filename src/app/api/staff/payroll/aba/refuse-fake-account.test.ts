import { describe, it, expect, vi } from 'vitest'

// FIX-MONEY-1 P4 — GET /api/staff/payroll/aba selected businesses.bank_bsb / bank_account (columns
// that do not exist), ignored the error, and wrote 000-000 / 000000000 into the file. With no
// business bank account recorded it must refuse, in words, and must not stamp aba_generated_at.

const writes: string[] = []
let status = 'approved'
vi.mock('@/lib/supabase-server', () => ({
  createServerSupabaseClient: () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'u1' } }, error: null }) },
    from: () => { const q: Record<string, unknown> = {}; q.select = () => q; q.eq = () => q; q.maybeSingle = async () => ({ data: { id: 'b1' }, error: null }); return q },
  }),
}))
vi.mock('@/lib/supabase-admin', () => ({
  supabaseAdmin: {
    from: (table: string) => {
      const q: Record<string, unknown> = {}
      q.select = (cols: string) => { if (table === 'businesses' && /bank_/.test(cols)) throw new Error('selected a column that does not exist: ' + cols); return q }
      q.eq = () => q
      q.update = () => { writes.push(table); return q }
      q.maybeSingle = async () => table === 'payroll_runs'
        ? { data: { id: 'r1', business_id: 'b1', status, period_start: '2027-01-04', period_end: '2027-01-10', line_items: [] }, error: null }
        : { data: { name: 'Sip Cafe', abn: null }, error: null }
      return q
    },
  },
}))

describe('GET /api/staff/payroll/aba', () => {
  it('refuses with a clear message instead of writing a fake business account', async () => {
    const { GET } = await import('./route')
    const res = await GET(new Request('http://aria.test/api/staff/payroll/aba?run_id=r1'))
    expect(res.status).toBe(409)
    const text = await res.text()
    expect(text).toMatch(/bank account .* isn't recorded/)
    expect(text).not.toMatch(/000000000|000-000/)
    expect(writes).not.toContain('payroll_runs')
  })
  // TEAM-7 — a draft has not claimed its hours yet, so a bank file made from it could pay them a second time in another run.
  it('refuses a pay run that is not approved, before anything else', async () => {
    const { GET } = await import('./route')
    for (status of ['draft', 'cancelled']) {
      const res = await GET(new Request('http://aria.test/api/staff/payroll/aba?run_id=r1'))
      expect(res.status).toBe(409)
      expect(await res.text()).toMatch(/not approved/)
    }
    expect(writes).not.toContain('payroll_runs')
  })
})
