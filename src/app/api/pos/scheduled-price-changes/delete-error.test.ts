import { describe, it, expect, vi, beforeEach } from 'vitest'

// LIVE-REPAIR-5 C5 — scheduled-price-changes DELETE: no business is 400 (was a delete scoped to business_id = ''), no id is 400, a failed delete is 500.
// MUTATION CHECK: restore `bid ?? ''` (drop the !bid guard) and the no-business test goes red; drop the `if (e)` guard and the 500 test goes red.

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

const withBiz = (t: string): R => t === 'user_active_business' ? { data: { business_id: 'b1' }, error: null } : OK
describe('DELETE /api/pos/scheduled-price-changes', () => {
  it('answers 400 and deletes nothing when the user has no business', async () => {
    resolve = () => OK
    expect((await call('DELETE', '/api/pos/scheduled-price-changes', { id: ID })).status).toBe(400)
    expect(writes('delete')).toHaveLength(0)
  })
  it('answers 400 and deletes nothing without an id', async () => {
    resolve = withBiz
    expect((await call('DELETE', '/api/pos/scheduled-price-changes', {})).status).toBe(400)
    expect(writes('delete')).toHaveLength(0)
  })
  it('answers 500 when the delete errors', async () => {
    resolve = (t, ops) => has(ops, 'delete') ? ERR : withBiz(t)
    expect((await call('DELETE', '/api/pos/scheduled-price-changes', { id: ID })).status).toBe(500)
  })
  it('deletes scoped to the business and answers ok', async () => {
    resolve = withBiz
    expect(await (await call('DELETE', '/api/pos/scheduled-price-changes', { id: ID })).json()).toEqual({ ok: true })
    const del = writes('delete')[0]
    expect(del.ops.filter((o) => o.m === 'eq').map((o) => o.a)).toEqual([['id', ID], ['business_id', 'b1']])
  })
})

// LIVE-REPAIR-5 follow-up — GET read errors are 500, not an empty list.
describe('GET /api/pos/scheduled-price-changes', () => {
  it('answers 500 when the read errors', async () => {
    resolve = (t) => t === 'pos_scheduled_price_changes' ? ERR : withBiz(t)
    expect((await call('GET', '/api/pos/scheduled-price-changes')).status).toBe(500)
  })
})
