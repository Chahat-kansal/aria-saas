import { describe, it, expect, vi, beforeEach } from 'vitest'
// M133 — the patterns Aria finds in the sales: right hour, whole months, honest words; and the nightly job that keeps them.
const h = vi.hoisted(() => ({ rows: {} as Record<string, Array<Record<string, unknown>>>, tz: 'Australia/Melbourne', fail: '' , writes: [] as Array<{ table: string; op: string; row: Record<string, unknown> }>, allowed: true }))
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => h.tz }))
vi.mock('@/lib/auth/cron', () => ({ verifyCronAuth: () => null }))
vi.mock('@/lib/aria/log-ai-call', () => ({ logAICallSafe: async () => true }))
vi.mock('@/lib/aria/memory/write-gate', () => ({ memoryWriteGate: async () => ({ allowed: h.allowed }) }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (table: string) => {
  const keep: Array<(r: Record<string, unknown>) => boolean> = []; let op = '', row: Record<string, unknown> = {}, by = '', up = true, from = 0, to = 1e9
  const get = (r: Record<string, unknown>, c: string) => c.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown> | null)?.[k], r)
  const run = () => {
    if (table === h.fail) return { data: null, error: { message: 'down' } }
    if (op) { h.writes.push({ table, op, row }); const made = { id: 'new' + h.writes.length, ...row }; if (op === 'insert') (h.rows[table] ??= []).push(made); else for (const r of (h.rows[table] ?? []).filter(r => keep.every(k => k(r)))) Object.assign(r, row); return { data: made, error: null } }
    return { data: (h.rows[table] ?? []).filter(r => keep.every(k => k(r))).sort((a, b) => (by ? (String(a[by]) < String(b[by]) ? -1 : 1) * (up ? 1 : -1) : 0)).slice(from, to + 1), error: null }
  }
  const q: Record<string, unknown> = { select: () => q, order: (c: string, o?: { ascending?: boolean }) => { by = c; up = o?.ascending !== false; return q }, limit: () => q, range: (a: number, b: number) => { from = a; to = b; return q }, in: (c: string, v: unknown[]) => { keep.push(r => v.includes(get(r, c))); return q },
    eq: (c: string, v: unknown) => { keep.push(r => get(r, c) === v); return q }, is: (c: string, v: unknown) => { keep.push(r => (get(r, c) ?? null) === v); return q }, not: (c: string) => { keep.push(r => get(r, c) != null); return q },
    gt: (c: string, v: string) => { keep.push(r => String(get(r, c)) > v); return q }, gte: (c: string, v: string) => { keep.push(r => String(get(r, c)) >= v); return q },
    insert: (r: Record<string, unknown>) => { op = 'insert'; row = r; return q }, update: (r: Record<string, unknown>) => { op = 'update'; row = r; return q },
    maybeSingle: async () => { const r = run(); return { ...r, data: Array.isArray(r.data) ? r.data[0] ?? null : r.data } }, then: (f: (r: unknown) => unknown) => Promise.resolve(f(run())) }
  return q
} } }))
const { detectPatterns } = await import('./pattern-detection')
const { GET } = await import('@/app/api/cron/pattern-memory/route')
const NOW = new Date('2027-01-20T02:00:00Z')
let n = 0
const sale = (at: string, x: object = {}) => ({ id: 's' + String(++n).padStart(6, '0'), business_id: 'b1', status: 'completed', total_amount: 10, customer_id: null, created_at: at, ...x })
const days = (count: number, hourUtc: string, each: (i: number) => object = () => ({})) => Array.from({ length: count }, (_, i) => sale(new Date(NOW.getTime() - (i + 1) * 86_400_000).toISOString().slice(0, 11) + hourUtc, each(i)))
const find = async (topic: string) => (await detectPatterns('b1')).find(p => p.topic === topic)?.content
beforeEach(() => { vi.useFakeTimers({ now: NOW, toFake: ['Date'] }); h.rows = { businesses: [{ id: 'b1', is_active: true, subscription_status: 'active' }], pos_sales: [], pos_sale_items: [], aria_business_memory: [] }; h.tz = 'Australia/Melbourne'; h.fail = ''; h.writes = []; h.allowed = true })

describe('what it finds', () => {
  it.each([['Australia/Melbourne', '8:00'], ['Australia/Brisbane', '7:00'], ['Australia/Perth', '5:00']])('the peak hour is %s’s own clock in January', async (tz, hour) => {
    h.tz = tz; h.rows.pos_sales = [1, 2, 3, 4].flatMap(() => days(28, '21:10:00Z'))
    expect(await find('peak_hours')).toContain(hour + ' ')
  })
  it('only completed sales of this shop count', async () => {
    h.rows.pos_sales = days(28, '01:00:00Z'); const before = await find('weekday_baseline')
    h.rows.pos_sales.push(...days(28, '01:00:00Z', () => ({ status: 'refunded', total_amount: 999 })), ...days(28, '01:00:00Z', () => ({ business_id: 'b2', total_amount: 999 })))
    expect(await find('weekday_baseline')).toBe(before); expect(before).toMatch(/Monday \$10/)
  })
  it('a steady shop is not falling because this month has only begun', async () => {
    h.rows.pos_sales = days(178, '01:00:00Z')
    const text = await find('revenue_trend')
    expect(Math.abs(Number(/([+-]\d+\.\d)%/.exec(text!)![1]))).toBeLessThan(3) // months are 30 or 31 days long
    expect(text).toContain('whole months')
  })
  it('says what the repeat share is a share of', async () => {
    h.rows.pos_sales = Array.from({ length: 40 }, (_, i) => sale('2027-01-10T01:00:00Z', { customer_id: 'c' + (i % 30) }))
    expect(await find('customer_retention')).toMatch(/known customer.*50%.*Sales with no customer/)
  })
  it('two things sold together are a share of the less common one', async () => {
    h.rows.pos_sale_items = Array.from({ length: 30 }, (_, i) => ['Latte', ...(i < 12 ? ['Muffin'] : [])].map((product_name, j) => ({ id: `i${i}${j}`, sale_id: 's' + i, product_name, pos_sales: { business_id: 'b1', status: 'completed', created_at: '2027-01-10T01:00:00Z' } }))).flat()
    expect(await find('item_co_occurrence')).toMatch(/~100% of the sales with the less common/)
  })
  it('too little is nothing, and a failed read is nothing', async () => {
    h.rows.pos_sales = days(3, '01:00:00Z'); expect(await detectPatterns('b1')).toEqual([])
    h.rows.pos_sales = days(60, '01:00:00Z'); h.fail = 'pos_sales'; vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(await detectPatterns('b1')).toEqual([])
  })
})
describe('the nightly job', () => {
  const go = async () => (await GET(new Request('http://x'))).json()
  it('keeps each pattern once, replaces one that changed, and leaves one that did not', async () => {
    h.rows.pos_sales = days(60, '01:00:00Z')
    expect((await go()).written).toBeGreaterThan(0)
    for (const r of h.rows.aria_business_memory) { Object.assign(r, { is_active: true, deleted_at: null, created_at: '2027-01-01T00:00:00Z' }) }
    const had = h.rows.aria_business_memory.length
    expect(await go()).toMatchObject({ written: 0, superseded: 0 })
    h.rows.pos_sales = days(60, '01:00:00Z', () => ({ total_amount: 20 }))
    const r = await go(); expect(r.superseded).toBe(r.written); expect(r.written).toBeGreaterThan(0)
    expect(h.rows.aria_business_memory.filter(m => m.is_active === false).every(m => m.superseded_by)).toBe(true); expect(h.rows.aria_business_memory.length).toBeGreaterThan(had)
  })
  it('a shop under 30 days old, or with memory paused, is left alone', async () => {
    h.rows.pos_sales = days(20, '01:00:00Z'); expect(await go()).toMatchObject({ skipped: 1, written: 0 })
    h.rows.pos_sales = days(60, '01:00:00Z'); h.allowed = false; expect(await go()).toMatchObject({ skipped: 1, written: 0 }); expect(h.writes).toEqual([])
  })
})
