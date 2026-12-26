import { describe, it, expect, vi, beforeEach } from 'vitest'

// LIVE-REPAIR-4 B2 — PATCH /api/staff/leave/[id] spread the raw body into a service-role update.
//
// MUTATION CHECK: put `.update({ ...parsed.data, updated_at })` back and the first test goes red.

const h = vi.hoisted(() => {
  const writes: { table: string; payload: Record<string, unknown> }[] = []
  const staffInBiz: Record<string, string> = {}
  const sms: string[] = []
  function fakeDb() {
    return {
      auth: { getUser: async () => ({ data: { user: { id: 'u1' } }, error: null }) },
      from: (table: string) => {
        let op = 'select'
        let payload: Record<string, unknown> = {}
        const filters: Record<string, unknown> = {}
        const q: Record<string, unknown> = {}
        for (const m of ['select', 'order', 'limit']) q[m] = () => q
        q.eq = (c: string, v: unknown) => { filters[c] = v; return q }
        q.update = (p: Record<string, unknown>) => { op = 'update'; payload = p; writes.push({ table, payload: p }); return q }
        const result = () => {
          if (table === 'businesses') return { id: 'b1' }
          if (table === 'staff_members') return staffInBiz[String(filters.id)] === filters.business_id ? { id: filters.id } : null
          if (op === 'update') return { id: 'L1', leave_type: 'annual', start_date: 'a', end_date: 'b', ...payload, staff_members: { first_name: 'Sam', mobile: '0400' } }
          // TEAM-8 — an answer is checked against the request as it is now.
          if (table === 'staff_leave') return { status: 'pending', notes: null, staff_id: 's2', start_date: '2026-12-28', end_date: '2026-12-28' }
          return null
        }
        q.single = async () => ({ data: result(), error: null })
        q.maybeSingle = async () => ({ data: result(), error: null })
        return q
      },
    }
  }
  return { writes, staffInBiz, sms, fakeDb }
})

vi.mock('@/lib/supabase-server', () => ({ createServerSupabaseClient: () => h.fakeDb() }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: h.fakeDb() }))
vi.mock('@/lib/staff/notices-store', () => ({ noticeNow: async () => undefined }))
vi.mock('@/lib/clicksend', () => ({ sendSMS: async (to: string) => { h.sms.push(to); return null } }))

async function call(body: unknown): Promise<Response> {
  const { PATCH } = await import('./route')
  return PATCH(new Request('http://aria.test/api/staff/leave/L1', {
    method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  }), { params: { id: 'L1' } }) as Promise<Response>
}

beforeEach(() => {
  h.writes.length = 0
  h.sms.length = 0
  for (const k of Object.keys(h.staffInBiz)) delete h.staffInBiz[k]
  h.staffInBiz.s2 = 'b1'
  h.staffInBiz.evil = 'b9'
})

describe('B2 — body cannot write protected columns', () => {
  // staff_leave has no updated_at column (live schema, 18 Dec 2026) — writing one made every
  // Approve/Reject fail. The update must be exactly the allowed fields, nothing server-added
  // but when and by whom it was answered (TEAM-8), which is what tells the person.
  it('business_id / id / created_at / updated_at never reach the update', async () => {
    const res = await call({ status: 'rejected', business_id: 'b9', id: 'x', created_at: '2000-01-01', updated_at: '2000-01-01' })
    expect(res.status).toBe(200)
    expect(h.writes[0].payload).toEqual({ status: 'rejected', approved_at: expect.any(String), approved_by: 'u1' })
  })

  it('the real caller ({ status: approved }) still approves and texts the staff member', async () => {
    const res = await call({ status: 'approved' })
    expect(res.status).toBe(200)
    expect(h.writes[0].payload.status).toBe('approved')
    expect(h.sms).toEqual(['0400'])
  })

  it('re-pointing at another business\u2019s staff member is refused', async () => {
    const res = await call({ staff_id: 'evil' })
    expect(res.status).toBe(403)
    expect(h.writes).toHaveLength(0)
  })

  it('a swap partner from another business is refused', async () => {
    const res = await call({ swap_with_staff_id: 'evil' })
    expect(res.status).toBe(403)
    expect(h.writes).toHaveLength(0)
  })

  it('re-pointing at a staff member in the same business works', async () => {
    const res = await call({ staff_id: 's2' })
    expect(res.status).toBe(200)
    expect(h.writes[0].payload.staff_id).toBe('s2')
  })
})
