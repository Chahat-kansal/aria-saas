import { describe, it, expect, vi, beforeEach } from 'vitest'

// LIVE-REPAIR-5 C1 — parcel DELETE without an id is 400 (was .eq('id', undefined)); a failed delete is 500.
// MUTATION CHECK: drop the `if (!id)` guard (first test goes red) or the `if (error)` guard (second test goes red).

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
vi.mock('@/lib/aria/briefing-invalidate', () => ({ markBriefingStale: vi.fn() }))
vi.mock('@/lib/aria/upsert-aria-action', () => ({ upsertAriaAction: vi.fn() }))

const ID = '11111111-1111-4111-8111-111111111111'
const call = async (method: string, url: string, body?: unknown, ctx: unknown = {}) => {
  const mod = await import('./route') as unknown as Record<string, (r: Request, c: unknown) => Promise<Response>>
  return mod[method](new Request('http://aria.test' + url, {
    method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body),
  }), ctx)
}
beforeEach(() => { calls.length = 0; resolve = () => OK })

describe('DELETE /api/pos/parcel-tracking', () => {
  it('answers 400 and deletes nothing without an id', async () => {
    expect((await call('DELETE', '/api/pos/parcel-tracking', {})).status).toBe(400)
    expect(writes('delete')).toHaveLength(0)
  })
  it('answers 500 when the delete errors', async () => {
    resolve = (_t, ops) => has(ops, 'delete') ? ERR : OK
    expect((await call('DELETE', '/api/pos/parcel-tracking', { id: ID })).status).toBe(500)
  })
  it('answers ok when the delete works', async () => {
    expect(await (await call('DELETE', '/api/pos/parcel-tracking', { id: ID })).json()).toEqual({ ok: true })
  })
})
