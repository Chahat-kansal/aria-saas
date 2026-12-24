import { describe, it, expect, vi, beforeEach } from 'vitest'

/**
 * FIX-SWEEP-A PHASE 8 — RULE 7: five routes discarded Supabase `{ error }`s and reported a failure as
 * an empty or successful result. Each case below makes one read/write fail and asserts the route says so.
 *
 * Fake client: every table resolves `{ data, error }` from `h.tables[table]` (default: empty, no error).
 * `h.rpc` / `h.authDelete` cover account/delete.
 */

type R = { data: unknown; error: null | { message: string } }
const h = vi.hoisted(() => ({
  tables: {} as Record<string, R>,
  rpc: { data: ['b1'], error: null } as R,
  authDelete: { error: null } as { error: null | { message: string } },
  logs: [] as string[],
}))
const ok = (data: unknown): R => ({ data, error: null })
const bad = (m = 'boom'): R => ({ data: null, error: { message: m } })

function chain(table: string) {
  const res = () => h.tables[table] ?? ok([])
  const self: Record<string, unknown> = {}
  for (const m of ['select', 'eq', 'neq', 'in', 'is', 'gte', 'lte', 'order', 'limit', 'not', 'or', 'update', 'insert', 'delete', 'upsert', 'range']) self[m] = () => self
  self.maybeSingle = async () => res()
  self.single = async () => res()
  self.then = (f: (v: unknown) => unknown, r?: (e: unknown) => unknown) => Promise.resolve(res()).then(f, r)
  return self
}
const client = {
  auth: { getUser: async () => ({ data: { user: { id: 'u1', email: 'o@x' } }, error: null }) },
  from: chain,
  rpc: async () => h.rpc,
}
vi.mock('@/lib/supabase-server', () => ({ createServerSupabaseClient: () => client }))
vi.mock('@/lib/supabase-admin', () => ({
  supabaseAdmin: { from: chain, auth: { admin: { deleteUser: async () => h.authDelete } } },
}))
vi.mock('@/lib/api/with-error-capture', () => ({
  withErrorCapture: (_n: string, f: (req: Request, c?: unknown) => Promise<Response>) => async (req: Request, c?: unknown) => {
    try { return await f(req, c) } catch (e) { return new Response(JSON.stringify({ error: (e as Error).message }), { status: 500 }) }
  },
  withBusinessContext: (_n: string, f: (req: Request, c: unknown, x: unknown) => Promise<Response>) =>
    (req: Request, c: unknown) => f(req, c, { supabase: client, userId: 'u1', businessId: 'b1' }),
}))
vi.mock('@/lib/auth/step-up', () => ({ hasValidStepUp: () => true, stepUpRequired: () => new Response(null, { status: 428 }) }))
vi.mock('@/lib/aria/customer-pii', () => ({ decryptCustomerPII: () => ({}), encryptCustomerPII: () => ({}) }))
vi.mock('@/lib/security/export-watch', () => ({ recordDataExport: async () => undefined }))
vi.mock('@/lib/auth/cron', () => ({ verifyCronAuth: () => null }))
vi.mock('@/lib/aria/causal-analysis', () => ({ analyzeEvent: async () => ({ p_caused_pct: 90, reasoning: 'r' }) }))
vi.mock('@/lib/aria/event-emitter', () => ({ scanAndEmitEvents: async () => ({ emitted: 0 }) }))
vi.mock('@/lib/aria/upsert-aria-action', () => ({ upsertAriaAction: async () => null }))
vi.mock('@/lib/aria/briefing-invalidate', () => ({ markBriefingStale: async () => undefined }))

const errSpy = vi.spyOn(console, 'error').mockImplementation((...a: unknown[]) => { h.logs.push(a.map(String).join(' ')) })
beforeEach(() => { h.tables = {}; h.rpc = { data: ['b1'], error: null }; h.authDelete = { error: null }; h.logs = []; errSpy.mockClear() })

const call = (fn: unknown, req: Request, ctx?: unknown) => (fn as (r: Request, c?: unknown) => Promise<Response>)(req, ctx)

describe('account/export', () => {
  const run = async () => call((await import('./account/export/route')).GET, new Request('http://x/api/account/export'))
  it('a failed rate-limit read is a 500, not a skipped limit', async () => {
    h.tables.admin_audit_log = bad()
    expect((await run()).status).toBe(500)
  })
  it('a failed businesses read is a 500, not an empty export', async () => {
    h.tables.admin_audit_log = ok(null)
    h.tables.businesses = bad()
    expect((await run()).status).toBe(500)
  })
  it('a failed table read is a 500, not a file with a hole in it', async () => {
    h.tables.admin_audit_log = ok(null)
    h.tables.businesses = ok([{ id: 'b1' }])
    h.tables.pos_sales = bad('sales down')
    const res = await run()
    expect(res.status).toBe(500)
    expect(h.logs.join('\n')).toContain('pos_sales: sales down')
  })
  it('CONTROL — every read fine → the export is returned', async () => {
    h.tables.admin_audit_log = ok(null)
    h.tables.businesses = ok([{ id: 'b1' }])
    expect((await run()).status).toBe(200)
  })
})

describe('account/delete — check only', () => {
  const run = async () => call((await import('./account/delete/route')).DELETE, new Request('http://x/api/account/delete', {
    method: 'DELETE', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ confirm: 'DELETE MY DATA' }),
  }))
  it('a login that could not be removed is reported, not { deleted: true }', async () => {
    h.authDelete = { error: { message: 'auth down' } }
    const res = await run()
    expect(res.status).toBe(500)
    expect(await res.json()).toMatchObject({ data_deleted: true })
  })
  it('a failed audit row is logged', async () => {
    h.tables.deletion_audit_log = bad('audit down')
    const res = await run()
    expect(res.status).toBe(200)
    expect(h.logs.join('\n')).toContain('audit down')
  })
})

describe('pos/customers/[id]', () => {
  const params = { params: { id: 'c1' } }
  it('a failed sales-history read is a 500, not "no purchases"', async () => {
    h.tables.pos_customers = ok({ id: 'c1' })
    h.tables.pos_sales = bad()
    expect((await call((await import('./pos/customers/[id]/route')).GET, new Request('http://x'), params)).status).toBe(500)
  })
  it('DELETE: a failed read is a 500, not a 404', async () => {
    h.tables.pos_customers = bad()
    expect((await call((await import('./pos/customers/[id]/route')).DELETE, new Request('http://x', { method: 'DELETE' }), params)).status).toBe(500)
  })
})

describe('pos/parcel-tracking', () => {
  it('a failed list read is a 500, not "no parcels"', async () => {
    h.tables.user_active_business = ok({ business_id: 'b1' })
    h.tables.pos_parcel_tracking = bad()
    expect((await call((await import('./pos/parcel-tracking/route')).GET, new Request('http://x/api/pos/parcel-tracking'))).status).toBe(500)
  })
  it('a failed business lookup is a 500, not an empty list', async () => {
    h.tables.user_active_business = bad()
    expect((await call((await import('./pos/parcel-tracking/route')).GET, new Request('http://x/api/pos/parcel-tracking'))).status).toBe(500)
  })
})

describe('cron/causal-analysis', () => {
  const run = async () => call((await import('./cron/causal-analysis/route')).GET, new Request('http://x'))
  it('a failed subscriptions read is a 500, not a clean run over 0 businesses', async () => {
    h.tables.business_subscriptions = bad()
    expect((await run()).status).toBe(500)
  })
  it('a result that could not be stored is an error, not "analysed"', async () => {
    h.tables.business_subscriptions = ok([{ business_id: 'b1' }])
    h.tables.intelligence_events = { data: [{ id: 'e1', data: {} }], error: null }
    // The same fake answers the select AND the update; make the update fail by failing after the read.
    let n = 0
    const orig = h.tables.intelligence_events
    Object.defineProperty(h.tables, 'intelligence_events', { configurable: true, get: () => (n++ === 0 ? orig : bad('store down')) })
    const j = await (await run()).json() as { events_analysed: number; errors: string[] }
    expect(j.events_analysed).toBe(0)
    expect(j.errors.join('\n')).toContain('store e1: store down')
  })
})
