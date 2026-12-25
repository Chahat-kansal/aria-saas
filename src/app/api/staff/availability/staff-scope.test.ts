import { describe, it, expect, vi, beforeEach } from 'vitest'

// LIVE-REPAIR-4 A6 — the staff member must belong to the caller's business before the
// (staff_member_id, day_of_week) upsert runs; otherwise another business's row could be overwritten.
// MUTATION CHECK: remove the staff_members lookup / 404 and the first test goes red.
type R = { data: unknown; error: { message: string; code?: string } | null }
type Call = { table: string; ops: [string, unknown[]][] }
const calls: Call[] = []
let resolve: (c: Call) => R = () => ({ data: null, error: null })
function q(table: string) {
  const c: Call = { table, ops: [] }
  calls.push(c)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const p: any = new Proxy({}, {
    get(_t, k) {
      if (k === 'then') return (a: (v: R) => unknown, b?: (e: unknown) => unknown) => Promise.resolve(resolve(c)).then(a, b)
      return (...args: unknown[]) => {
        c.ops.push([String(k), args])
        if (k === 'single' || k === 'maybeSingle') return Promise.resolve(resolve(c))
        return p
      }
    },
  })
  return p
}
const fakeClient = {
  from: (t: string) => q(t),
  auth: { getUser: async () => ({ data: { user: { id: 'u1' } }, error: null }) },
}
const has = (c: Call, op: string) => c.ops.some((o) => o[0] === op)
const opArgs = (c: Call, op: string) => c.ops.find((o) => o[0] === op)?.[1]
const eqVal = (c: Call, col: string) => c.ops.find((o) => o[0] === 'eq' && o[1][0] === col)?.[1][1]
// Who may pass the owner gate is tested in lib/staff/team3-lock.test.ts; here the signed-in user is the owner.
vi.mock('@/lib/staff/team-actor', async orig => (await import('@/lib/staff/test-owner')).ownerGates(orig))
vi.mock('@/lib/auth/get-bid', () => ({ getBid: async () => 'b1' }))
vi.mock('@/lib/supabase-server', () => ({ createServerSupabaseClient: () => fakeClient }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: fakeClient }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, fn: unknown) => fn }))

let staffBiz = 'b2'
beforeEach(() => {
  calls.length = 0
  resolve = (c) => {
    if (c.table === 'staff_members') return { data: eqVal(c, 'business_id') === staffBiz ? { id: 's1' } : null, error: null }
    if (c.table === 'staff_availability') return { data: has(c, 'insert') ? [{ id: 'a1' }] : [], error: null }   // a list read is a list, as the live one is
    return { data: null, error: null }
  }
})
const post = async () => {
  const { POST } = await import('./route')
  return (POST as unknown as (r: Request) => Promise<Response>)(new Request('http://aria.test/api/staff/availability', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ staff_member_id: 's1', day_of_week: 1, available: false }),
  }))
}
// TEAM-1 — was an upsert on a unique key and columns the live table never had (it failed every time). A day someone can work
// has nothing to store, so the day is posted as one they can't.
const upserts = () => calls.filter((c) => c.table === 'staff_availability' && has(c, 'insert'))

describe('POST /api/staff/availability', () => {
  it("refuses a staff member from another business", async () => {
    staffBiz = 'b2'
    const res = await post()
    expect(res.status).toBe(404)
    expect(upserts()).toHaveLength(0)
  })
  it("saves availability for the caller's own staff member", async () => {
    staffBiz = 'b1'
    const res = await post()
    expect(res.status).toBe(200)
    expect(upserts()).toHaveLength(1)
  })
})
