import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// LIVE-REPAIR-3 D4 — nightly-sync's Square step called its own route with fetch(url, { body }) and
// no method. Node refuses a GET with a body, so the step threw, the outer catch skipped the rest of
// the business's nightly work, and no Square sync ever ran from here. It now calls
// runSquareFullSync() in-process.
//
// MUTATION CHECK: restore the old fetch block and both tests go red (runSquareFullSync is never
// called; the throw skips the business so businesses_processed is 0).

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
  auth: { getUser: async () => ({ data: { user: { id: 'u1', email: 'admin@aria.test' } }, error: null }) },
}
const writeOp = (ops: string[]) => ops.find((o) => ['update', 'delete', 'insert', 'upsert'].includes(o))

const sync = vi.fn(async (_id: string) => ({ products: 1, customers: 1, sales: 1 }))
vi.mock('@/lib/integrations/square', () => ({ runSquareFullSync: (id: string) => sync(id) }))
vi.mock('@/lib/supabase-lazy', () => ({ makeLazyServiceRoleClient: () => fakeClient }))
vi.mock('@/lib/auth/cron', () => ({ verifyCronAuth: () => null }))
vi.mock('@/lib/api/retry', () => ({ withRetry: (fn: () => unknown) => fn() }))
vi.mock('@/app/api/cron/_lib/track-cron', () => ({ trackCron: (_n: string, fn: () => unknown) => fn() }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, fn: unknown) => fn }))

const realFetch = globalThis.fetch
beforeEach(() => {
  calls.length = 0; sync.mockClear()
  // Real Node behaviour for the old call shape: a GET with a body is refused.
  globalThis.fetch = vi.fn(async (_u: unknown, init?: RequestInit) => {
    if (init?.body && !init.method) throw new TypeError('Request with GET/HEAD method cannot have body.')
    return new Response('{}', { status: 200 })
  }) as unknown as typeof fetch
  resolve = (t) => t === 'businesses'
    ? { data: [{ id: 'b1', square_connected: true, basiq_user_id: null }], error: null }
    : { data: null, error: null }
})
afterEach(() => { globalThis.fetch = realFetch })

async function run(): Promise<{ businesses_processed: number; errors: { error: string }[] }> {
  const { GET } = await import('./route')
  const res = await (GET as unknown as (r: Request) => Promise<Response>)(new Request('http://aria.test/api/cron/nightly-sync'))
  return res.json()
}

describe('cron/nightly-sync — Square step', () => {
  it('runs the Square sync in-process for a Square-connected business', async () => {
    const out = await run()
    expect(sync).toHaveBeenCalledWith('b1')
    expect(out.businesses_processed).toBe(1)
  })
  it('a failed sync is recorded and the business is still processed', async () => {
    sync.mockRejectedValueOnce(new Error('No Square connection found'))
    const out = await run()
    expect(out.errors).toEqual([{ business_id: 'b1', error: 'No Square connection found' }])
    expect(out.businesses_processed).toBe(1)
  })

  // Follow-up: the intelligence_events insert error was discarded.
  // MUTATION CHECK: drop the `if (ieErr) { ... }` block → this test goes red.
  it('a failed intelligence_events insert is logged and recorded in errors', async () => {
    resolve = (t, ops) => t === 'businesses' ? { data: [{ id: 'b1', square_connected: false, basiq_user_id: null }], error: null }
      : t === 'pos_products' ? { data: [{ id: 'x', name: 'Milk' }], error: null }
      : t === 'intelligence_events' && ops.includes('insert') ? { data: null, error: { message: 'insert refused' } }
      : { data: null, error: null }
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    const out = await run()
    expect(out.errors).toEqual([{ business_id: 'b1', error: 'intelligence_events: insert refused' }])
    expect(err.mock.calls.some((c) => String(c[0]).includes('intelligence_events insert failed'))).toBe(true)
    err.mockRestore()
  })
})
