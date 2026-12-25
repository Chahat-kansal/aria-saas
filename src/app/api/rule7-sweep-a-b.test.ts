import { describe, it, expect, vi, beforeEach } from 'vitest'

/**
 * FIX-SWEEP-A PHASE 13 — (coordinator add, sweep-b items 3+4) RULE 7 on supplier-reorder, the
 * community marketer, story highlights, ad impressions and shift analysis. One failing read/write per
 * case; the route must say so instead of reporting an empty or successful result.
 */

type R = { data: unknown; error: null | { message: string } }
const h = vi.hoisted(() => ({
  tables: {} as Record<string, R | ((op: string) => R)>,
  ops: [] as Array<{ table: string; op: string; filters: Array<[string, unknown]> }>,
  logs: [] as string[],
}))
const ok = (data: unknown): R => ({ data, error: null })
const bad = (m = 'boom'): R => ({ data: null, error: { message: m } })

function chain(table: string) {
  const rec = { table, op: 'select', filters: [] as Array<[string, unknown]> }
  h.ops.push(rec)
  const res = (): R => { const t = h.tables[table]; return typeof t === 'function' ? t(rec.op) : (t ?? ok([])) }
  const self: Record<string, unknown> = {}
  for (const m of ['select', 'order', 'limit', 'in', 'gte', 'lte', 'or', 'not', 'is', 'range']) self[m] = () => self
  self.eq = (c: string, v: unknown) => { rec.filters.push([c, v]); return self }
  for (const m of ['insert', 'update', 'upsert', 'delete']) self[m] = () => { rec.op = m; return self }
  self.maybeSingle = async () => { const r = res(); return { ...r, data: Array.isArray(r.data) ? (r.data[0] ?? null) : r.data } }
  self.single = self.maybeSingle
  self.then = (f: (v: unknown) => unknown, rj?: (e: unknown) => unknown) => Promise.resolve(res()).then(f, rj)
  return self
}
const client = { auth: { getUser: async () => ({ data: { user: { id: 'u1' } }, error: null }) }, from: chain }
vi.mock('@/lib/supabase-server', () => ({ createServerSupabaseClient: () => client }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: chain } }))
vi.mock('@/lib/community/resolveOwnerBusinessId', () => ({ resolveOwnerBusinessId: async () => 'b1' }))
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Melbourne' }))
vi.mock('@vercel/functions', () => ({ waitUntil: (p: Promise<unknown>) => { void p } }))
vi.mock('@anthropic-ai/sdk', () => ({ default: class { messages = { create: async () => { throw new Error('no model in tests') } } } }))
vi.mock('@/lib/api/with-error-capture', () => ({
  withErrorCapture: (_n: string, f: unknown) => f,
  withBusinessContext: (_n: string, f: (req: Request, c: unknown, x: unknown) => Promise<Response>) =>
    (req: Request, c: unknown) => f(req, c, { supabase: client, userId: 'u1', businessId: 'b1' }),
}))
const crossPost = vi.fn(async () => ({ results: [{ channel: 'community', ok: true, id: 'p1', label: 'Community' }], any_ok: true }))
vi.mock('@/lib/community/cross-post', () => ({ crossPost: (...a: unknown[]) => (crossPost as unknown as (...x: unknown[]) => unknown)(...a) }))

vi.spyOn(console, 'error').mockImplementation((...a: unknown[]) => { h.logs.push(a.map(String).join(' ')) })
beforeEach(() => { h.tables = {}; h.ops = []; h.logs = [] })

const json = (body: unknown, method = 'POST') => new Request('http://x/api', { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
const call = (fn: unknown, req: Request) => (fn as (r: Request, c?: unknown) => Promise<Response>)(req, undefined)

describe('aria/supplier-reorder', () => {
  const run = async () => call((await import('./aria/supplier-reorder/route')).POST, json({ supplier_id: '00000000-0000-4000-a000-000000000001' }))
  it('supplier read error → 500 (was "supplier not found")', async () => {
    h.tables.pos_suppliers = bad()
    expect((await run()).status).toBe(500)
  })
  it('the supplier read is scoped to this business', async () => {
    h.tables.pos_suppliers = ok({ id: 's1', name: 'Milk Co' })
    await run()
    expect(h.ops.find(o => o.table === 'pos_suppliers')?.filters).toContainEqual(['business_id', 'b1'])
  })
  it('velocity read error → 500 (was "nothing sold" → a guessed draft)', async () => {
    h.tables.pos_suppliers = ok({ id: 's1', name: 'Milk Co' })
    h.tables.pos_products = ok([{ id: 'p1', name: 'Milk', stock_quantity: 1, low_stock_threshold: 2, cost_price: 1, supplier_id: 's1' }])
    h.tables.pos_sale_items = bad()
    expect((await run()).status).toBe(500)
  })
})

describe('community/owner/highlights', () => {
  it('GET read error → 500 (was "no highlights")', async () => {
    h.tables.community_story_highlights = bad()
    expect((await (await import('./community/owner/highlights/route')).GET(new Request('http://x'))).status).toBe(500)
  })
  it('DELETE that the database rejects → 500 (was ok)', async () => {
    h.tables.community_story_highlights = bad()
    expect((await call((await import('./community/owner/highlights/route')).DELETE, new Request('http://x/api?id=h1', { method: 'DELETE' }))).status).toBe(500)
  })
})

describe('community/owner/marketer', () => {
  it('rules: a rejected save → 500 (was ok — rules believed in force)', async () => {
    h.tables.aria_marketing_autopost_rules = bad()
    expect((await call((await import('./community/owner/marketer/rules/route')).PUT, json({ enabled: true }, 'PUT'))).status).toBe(500)
  })
  it('drafts: a rejected delete → 500', async () => {
    h.tables.aria_marketing_drafts = bad()
    expect((await call((await import('./community/owner/marketer/drafts/route')).DELETE, new Request('http://x/api?id=d1', { method: 'DELETE' }))).status).toBe(500)
  })
  it('plan GET: read error → 500 (was "no drafts")', async () => {
    h.tables.aria_marketing_drafts = bad()
    expect((await call((await import('./community/owner/marketer/plan/route')).GET, new Request('http://x/api'))).status).toBe(500)
  })
  it('post-all: posted but not marked posted → status_saved:false and logged (it could post again)', async () => {
    h.tables.aria_marketing_drafts = (op: string) => op === 'update'
      ? bad('mark failed')
      : ok([{ id: 'd1', post_type: 'post', draft_title: 't', draft_body: 'b', draft_hashtags: [], channels: ['community'] }])
    const res = await call((await import('./community/owner/marketer/post-all/route')).POST, json({}))
    const j = await res.json() as { results: Array<{ draft_id: string; status_saved?: boolean }> }
    expect(j.results[0]).toMatchObject({ draft_id: 'd1', status_saved: false })
    expect(h.logs.join('\n')).toContain('could post again')
  })
  it('post-all: drafts read error → 500 (was "nothing to post")', async () => {
    h.tables.aria_marketing_drafts = bad()
    expect((await call((await import('./community/owner/marketer/post-all/route')).POST, json({}))).status).toBe(500)
  })
})

describe('pos/ad-impressions', () => {
  it('an impression the database rejects → 500 (was ok — under-counted)', async () => {
    h.tables.ad_campaigns = ok({ id: 'c1' })
    h.tables.ad_impressions = bad()
    expect((await (await import('./pos/ad-impressions/route')).POST(json({ campaign_id: '00000000-0000-4000-a000-000000000001', business_id: '00000000-0000-4000-a000-000000000002' }))).status).toBe(500)
  })
})

describe('aria/shift-analysis', () => {
  it('completed sales only, bucketed by the venue’s clock hour', async () => {
    h.tables.pos_shift_reports = ok({ id: 'r1', shift_start: '2026-12-19T21:00:00Z', shift_end: '2026-12-20T05:00:00Z', staff_on_shift: [], total_revenue: 0, total_transactions: 0, top_products: [] })
    h.tables.pos_sales = ok([
      { total_amount: 10, created_at: '2026-12-19T22:15:00Z', status: 'completed' }, // 9:15 am AEDT
      { total_amount: 99, created_at: '2026-12-19T22:20:00Z', status: 'draft' },
      { total_amount: 50, created_at: '2026-12-19T22:30:00Z', status: 'open' },
    ])
    const j = await (await call((await import('./aria/shift-analysis/route')).POST, json({ report_id: 'r1' }))).json() as { hourly_revenue: Record<string, number> }
    expect(j.hourly_revenue).toEqual({ '09': 10 })
  })
  it('sales read error → 500', async () => {
    h.tables.pos_shift_reports = ok({ id: 'r1', shift_start: 'a', shift_end: 'b', staff_on_shift: [] })
    h.tables.pos_sales = bad()
    expect((await call((await import('./aria/shift-analysis/route')).POST, json({ report_id: 'r1' }))).status).toBe(500)
  })
})
