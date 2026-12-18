import { describe, it, expect, vi, beforeEach } from 'vitest'

// LIVE-REPAIR-4 C3 — POST/PATCH must not answer ok when the tour upsert failed, and POST must not
// overwrite stored progress with a one-step list when the read failed.
// MUTATION CHECK: drop the `if (stepErr) return ... 500` line in route.ts and the first test goes red.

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

describe('/api/onboarding-tour writes', () => {
  it('POST: a failed step upsert answers 500', async () => {
    resolve = failWrites
    expect((await call('POST', { skip_step: 'products' })).status).toBe(500)
  })
  it('POST: a failed progress read answers 500 and writes nothing', async () => {
    resolve = failReads
    expect((await call('POST', { skip_step: 'products' })).status).toBe(500)
    expect(calls.some((c) => writeOp(c.ops))).toBe(false)
  })
  it('PATCH: a failed dismiss upsert answers 500', async () => {
    resolve = failWrites
    expect((await call('PATCH', { dismissed: true })).status).toBe(500)
  })
  it('POST and PATCH answer ok when the write works', async () => {
    resolve = (t) => (t === 'businesses' ? { data: { id: 'b1' }, error: null } : { data: null, error: null })
    expect((await call('POST', { skip_step: 'products' })).status).toBe(200)
    expect((await call('PATCH', { dismissed: true })).status).toBe(200)
  })
})

// LIVE-REPAIR-4 follow-up — GET must answer 500 when persisting tour progress fails, and its sale
// counts read completed sales only (RULE 6).
// MUTATION CHECK: drop the `if (insertErr) return ... 500` line → first test red; put back
// the old not-voided sale filter → last test red.
const getTour = async () => {
  const mod = await import('./route') as Record<string, unknown>
  return (mod.GET as () => Promise<Response>)()
}
describe('GET /api/onboarding-tour', () => {
  it('a failed progress insert answers 500', async () => {
    resolve = (t, ops) => (t === 'businesses' ? { data: { id: 'b1', created_at: new Date().toISOString() }, error: null } : writeOp(ops) ? { data: null, error: { message: 'boom' } } : { data: null, error: null })
    expect((await getTour()).status).toBe(500)
  })
  it('a failed progress update answers 500', async () => {
    resolve = (t, ops) => {
      if (t === 'businesses') return { data: { id: 'b1', created_at: new Date().toISOString() }, error: null }
      if (writeOp(ops)) return { data: null, error: { message: 'boom' } }
      if (t === 'onboarding_tour_progress') return { data: { step: 'nope', completed_steps: [], dismissed: false, completed_at: null }, error: null }
      return { data: null, error: null }
    }
    expect((await getTour()).status).toBe(500)
  })
  it('counts only completed sales', async () => {
    resolve = (t) => (t === 'businesses' ? { data: { id: 'b1', created_at: new Date().toISOString() }, error: null } : { data: null, error: null })
    expect((await getTour()).status).toBe(200)
    const sales = calls.filter((c) => c.table === 'pos_sales')
    expect(sales.length).toBeGreaterThan(0)
    for (const c of sales) expect(c.ops).not.toContain('neq')
  })
})
