import { describe, it, expect, vi, beforeEach } from 'vitest'

// LIVE-REPAIR-5 C1 — rejecting an agent decision must not answer ok:true when the update failed.
// MUTATION CHECK: drop the `if (updateErr) return ... 500` and the first test goes red.

type Op = { m: string; a: unknown[] }
type R = { data: unknown; error: { message: string } | null }
const calls: { table: string; ops: Op[] }[] = []
let resolve: (table: string, ops: Op[]) => R = () => ({ data: null, error: null })
function q(table: string) {
  const ops: Op[] = []
  calls.push({ table, ops })
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const p: any = new Proxy({}, {
    get(_t, k) {
      if (k === 'then') return (a: (v: R) => unknown, b?: (e: unknown) => unknown) => Promise.resolve(resolve(table, ops)).then(a, b)
      return (...args: unknown[]) => {
        ops.push({ m: String(k), a: args })
        if (k === 'single' || k === 'maybeSingle') return Promise.resolve(resolve(table, ops))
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
const has = (ops: Op[], m: string) => ops.some((o) => o.m === m)
const writes = (m: string) => calls.filter((c) => has(c.ops, m))
const ERR = { data: null, error: { message: 'boom' } }
const OK = { data: null, error: null }

vi.mock('@/lib/supabase-server', () => ({ createServerSupabaseClient: () => fakeClient }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: fakeClient }))
vi.mock('@/lib/api/with-error-capture', () => ({
  withErrorCapture: (_n: string, fn: unknown) => fn,
  withBusinessContext: (_n: string, fn: (r: Request, c: unknown, b: unknown) => unknown) =>
    (r: Request, c: unknown) => fn(r, c, { supabase: fakeClient, userId: 'u1', businessId: 'b1' }),
}))

const ID = '11111111-1111-4111-8111-111111111111'
const call = async (method: string, url: string, body?: unknown, ctx: unknown = {}) => {
  const mod = await import('./route') as unknown as Record<string, (r: Request, c: unknown) => Promise<Response>>
  return mod[method](new Request('http://aria.test' + url, {
    method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body),
  }), ctx)
}
beforeEach(() => { calls.length = 0; resolve = () => OK })

const owned = (t: string): R => t === 'agent_decisions' ? { data: { id: 'd1', business_id: 'b1' }, error: null } : { data: { id: 'b1' }, error: null }
const ctx = { params: Promise.resolve({ id: 'd1' }) }
describe('POST /api/pos/agent-decisions/[id]/reject', () => {
  it('answers 500 when the update errors', async () => {
    resolve = (t, ops) => has(ops, 'update') ? ERR : owned(t)
    expect((await call('POST', '/api/pos/agent-decisions/d1/reject', { reason: 'no' }, ctx)).status).toBe(500)
  })
  it('answers ok when the update works', async () => {
    resolve = (t, ops) => has(ops, 'update') ? OK : owned(t)
    expect(await (await call('POST', '/api/pos/agent-decisions/d1/reject', { reason: 'no' }, ctx)).json()).toEqual({ ok: true })
  })
})

// LIVE-REPAIR-5 follow-up — the decision read uses maybeSingle and checks its error.
describe('reject: decision read', () => {
  it('answers 500 and writes nothing when the decision read errors', async () => {
    resolve = (t, ops) => t === 'agent_decisions' && !has(ops, 'update') ? ERR : owned(t)
    expect((await call('POST', '/api/pos/agent-decisions/d1/reject', {}, ctx)).status).toBe(500)
    expect(writes('update')).toHaveLength(0)
  })
  it('uses maybeSingle (a missing decision is 404, not a thrown .single())', async () => {
    resolve = (t) => t === 'agent_decisions' ? OK : owned(t)
    expect((await call('POST', '/api/pos/agent-decisions/d1/reject', {}, ctx)).status).toBe(404)
    expect(calls.find((c) => c.table === 'agent_decisions')!.ops.some((o) => o.m === 'maybeSingle')).toBe(true)
  })
})
