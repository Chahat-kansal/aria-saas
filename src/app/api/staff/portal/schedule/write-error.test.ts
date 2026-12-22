import { describe, it, expect, vi, beforeEach } from 'vitest'

// LIVE-REPAIR-4 C3 — a shift confirmation that was not saved must not answer ok:true.
// MUTATION CHECK: drop the `if (confirmErr) return ... 500` line in route.ts and the first test goes red.

// Minimal chainable Supabase fake: every builder method chains; awaiting (or .single/.maybeSingle)
// resolves to `resolve(table, ops)`. Records every op so a test can see what was written.
type R = { data: unknown; error: { message: string; code?: string } | null }
const calls: { table: string; ops: string[] }[] = []
let resolve: (table: string, ops: string[]) => R = () => ({ data: null, error: null })
function q(table: string) {
  const ops: string[] = []
  calls.push({ table, ops })
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const p: any = new Proxy({}, {
    get(_t, k) {
      if (k === 'then') return (a: (v: R) => unknown, b?: (e: unknown) => unknown) => Promise.resolve(resolve(table, ops)).then(a, b)
      return () => {
        ops.push(String(k))
        if (k === 'single' || k === 'maybeSingle') return Promise.resolve(resolve(table, ops))
        return p
      }
    },
  })
  return p
}
const fakeClient = {
  from: (t: string) => q(t),
  auth: { getUser: async () => ({ data: { user: { id: 'u1', email: 'owner@aria.test' } }, error: null }) },
}
const writeOp = (ops: string[]) => ops.find((o) => ['update', 'delete', 'insert', 'upsert'].includes(o))

vi.mock('@/lib/supabase-server', () => ({ createServerSupabaseClient: () => fakeClient }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: fakeClient }))
vi.mock('@/lib/api/with-error-capture', () => ({
  withErrorCapture: (_n: string, fn: unknown) => fn,
  withBusinessContext: (_n: string, fn: (r: Request, c: unknown, b: unknown) => unknown) =>
    (r: Request, c: unknown) => fn(r, c, { supabase: fakeClient, userId: 'u1', businessId: 'b1' }),
}))
const call = async (method: string, body: unknown, url = 'http://aria.test/x') => {
  const mod = await import('./route') as Record<string, unknown>
  return (mod[method] as (r: Request) => Promise<Response>)(new Request(url, {
    method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  }))
}
const failWrites: (t: string, ops: string[]) => R = (_t, ops) => (writeOp(ops) ? { data: null, error: { message: 'boom' } } : { data: { id: 'b1' }, error: null })
const failReads: (t: string, ops: string[]) => R = (t, ops) => (t === 'businesses' ? { data: { id: 'b1' }, error: null } : writeOp(ops) ? { data: null, error: null } : { data: null, error: { message: 'read failed' } })
beforeEach(() => { calls.length = 0 })
vi.mock('@/lib/staff/portal', () => ({
  resolvePortalIdentity: async () => ({ staff_member_id: 's1', business_id: 'b1' }),
  getOwnShifts: async () => [],
}))
// ROSTER-ONE — the route now reads every outlet's published roster for the week, so the read is a list.
// The second row is another outlet's: with .maybeSingle() this errored and answered "Roster not found".
const roster = [{ id: 'r0', shifts: [] }, { id: 'r1', published: true, shifts: [{ id: 'sh1', staff_member_id: 's1', start_time: '2026-12-26T09:00:00', end_time: '2026-12-26T17:00:00' }, { id: 'sh2', staff_member_id: 'other', start_time: '2026-12-26T09:00:00', end_time: '2026-12-26T17:00:00' }] }]

describe('POST /api/staff/portal/schedule', () => {
  it('a failed confirmation write answers 500', async () => {
    resolve = (_t, ops) => (writeOp(ops) ? { data: null, error: { message: 'boom' } } : { data: roster, error: null })
    expect((await call('POST', { week_start: '2026-12-21', shift_id: 'sh1' })).status).toBe(500)
  })
  it('a write that matched no row is not reported as saved', async () => {
    // TEAM-1 — was 500: the staff member's own client could never update pos_rosters. The server writes it now, only on the
    // version it read, so no row means the owner saved meanwhile four times running: a 409 that asks them to try again.
    resolve = (_t, ops) => (writeOp(ops) ? { data: [], error: null } : { data: roster, error: null })
    expect((await call('POST', { week_start: '2026-12-21', shift_id: 'sh1' })).status).toBe(409)
  })
  it("someone else's shift cannot be answered", async () => {
    resolve = (_t, ops) => (writeOp(ops) ? { data: [{ id: 'r1' }], error: null } : { data: roster, error: null })
    expect((await call('POST', { week_start: '2026-12-21', shift_id: 'sh2' })).status).toBe(409)
    expect(calls.some(c => writeOp(c.ops))).toBe(false)
  })
  it('a decline needs a reason', async () => {
    expect((await call('POST', { week_start: '2026-12-21', shift_id: 'sh1', answer: 'decline', reason: '  ' })).status).toBe(400)
  })
  it('a saved confirmation answers ok', async () => {
    resolve = (_t, ops) => (writeOp(ops) ? { data: [{ id: 'r1' }], error: null } : { data: roster, error: null })
    const res = await call('POST', { week_start: '2026-12-21', shift_id: 'sh1' })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true })
  })
})
