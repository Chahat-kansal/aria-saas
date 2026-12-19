// FIX-MOBILE-2 (20 Dec 2026) — RULE 7: a failed pos_staff read must not come back as an empty team.
import { describe, it, expect, vi, beforeEach } from 'vitest'

let selectResult: { data: unknown; error: unknown } = { data: [], error: null }

function chain(final: () => unknown) {
  const c: Record<string, unknown> = {}
  for (const m of ['select', 'eq', 'order', 'limit']) c[m] = () => c
  c.maybeSingle = async () => ({ data: { business_id: 'b1' }, error: null })
  c.then = (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => Promise.resolve(final()).then(res, rej)
  return c
}

vi.mock('@/lib/supabase-server', () => ({
  createServerSupabaseClient: () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'u1' } }, error: null }) },
    from: () => chain(() => selectResult),
  }),
}))
vi.mock('@/lib/api/with-error-capture', () => ({
  withErrorCapture: (_n: string, h: unknown) => h,
  withBusinessContext: (_n: string, h: unknown) => h,
}))
vi.mock('@/lib/pos/staff-pin', () => ({ staffPinColumns: vi.fn(), isDuplicatePinError: () => false, isValidStaffPin: () => true }))

describe('GET /api/pos/staff', () => {
  beforeEach(() => { selectResult = { data: [], error: null } })

  it('returns 500 with the error when the pos_staff read fails (was 200 { staff: [] })', async () => {
    selectResult = { data: null, error: { message: 'permission denied for table pos_staff' } }
    const { GET } = await import('./route')
    const res = await (GET as unknown as (r: Request) => Promise<Response>)(new Request('http://x/api/pos/staff'))
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ error: 'permission denied for table pos_staff' })
  })

  it('still returns the team on success, without the PIN credential', async () => {
    selectResult = { data: [{ id: 's1', name: 'Ann', pin: '1234', pin_hash: 'h', pin_lookup: 'l' }], error: null }
    const { GET } = await import('./route')
    const res = await (GET as unknown as (r: Request) => Promise<Response>)(new Request('http://x/api/pos/staff'))
    expect(res.status).toBe(200)
    const j = await res.json() as { staff: Array<Record<string, unknown>> }
    expect(j.staff[0].has_pin).toBe(true)
    expect(j.staff[0].pin).toBeUndefined()
  })
})
