import { describe, it, expect, vi, beforeEach } from 'vitest'

// LIVE-REPAIR-4 A2 — DELETE must only remove a timesheet in the caller's business.
// MUTATION CHECK: drop `.eq('business_id', bid)` from _DELETE and the first test goes red.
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
let bid: string | null = 'b1'
// Who may pass the owner gate is tested in lib/staff/team3-lock.test.ts; here the signed-in user is the owner.
vi.mock('@/lib/staff/team-actor', async orig => (await import('@/lib/staff/test-owner')).ownerGates(orig))
vi.mock('@/lib/auth/get-bid', () => ({ getBid: async () => bid }))
vi.mock('@/lib/supabase-server', () => ({ createServerSupabaseClient: () => fakeClient }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: fakeClient }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, fn: unknown) => fn }))

beforeEach(() => {
  calls.length = 0
  resolve = (c) => {
    if (c.table === 'pos_timesheets' && has(c, 'delete')) {
      const b = eqVal(c, 'business_id')
      return { data: b !== undefined && b !== 'b2' ? [] : [{ id: 't1' }], error: null }
    }
    return { data: null, error: null }
  }
})
const del = async () => {
  const { DELETE } = await import('./route')
  return (DELETE as unknown as (r: Request) => Promise<Response>)(
    new Request('http://aria.test/api/staff/timesheets?id=t1', { method: 'DELETE' }))
}

describe('DELETE /api/staff/timesheets', () => {
  it("cannot delete another business's timesheet", async () => {
    bid = 'b1'
    expect((await del()).status).toBe(404)
  })
  it("deletes the caller's own timesheet", async () => {
    bid = 'b2'
    const res = await del()
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true })
  })
})
