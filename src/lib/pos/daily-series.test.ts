import { describe, it, expect, vi, beforeEach, afterEach, afterAll } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { venueDailySeries, pulseFromSeries } from './daily-series'

/**
 * FIX-SWEEP-A PHASE 12 — the dashboard's chart and pulse count sales by the VENUE's day, through the
 * revenue rail. Before: `created_at.slice(0,10)` (UTC day) and `status !== 'voided'` in the browser.
 */

// Production runs in UTC; this box runs in Melbourne, which would hide a UTC-day bug.
const ORIGINAL_TZ = process.env.TZ
process.env.TZ = 'UTC'
afterAll(() => { process.env.TZ = ORIGINAL_TZ })

describe('venueDailySeries', () => {
  it('a 9:30 am Melbourne sale belongs to that Melbourne day, not the UTC day before', () => {
    // 2026-12-19T22:30Z = Sun 20 Dec 9:30 am AEDT
    const s = venueDailySeries([{ created_at: '2026-12-19T22:30:00Z', total_amount: 12 }], 'Australia/Melbourne')
    expect(s).toEqual([{ date: '2026-12-20', revenue: 12, count: 1 }])
  })

  it('zero-fills every day in the window, in order', () => {
    const s = venueDailySeries([{ created_at: '2026-12-19T22:30:00Z', total_amount: 5 }], 'Australia/Melbourne', { from: '2026-12-18', to: '2026-12-20' })
    expect(s.map(d => [d.date, d.revenue])).toEqual([['2026-12-18', 0], ['2026-12-19', 0], ['2026-12-20', 5]])
  })

  it('a refund row (negative) nets off the day', () => {
    const s = venueDailySeries([
      { created_at: '2026-12-20T01:00:00Z', total_amount: 20 },
      { created_at: '2026-12-20T02:00:00Z', total_amount: -5 },
    ], 'Australia/Melbourne')
    expect(s[0].revenue).toBe(15)
  })
})

describe('pulseFromSeries', () => {
  it('keeps the pulse windows (today; d-7…d0; d-14…d-7; d-7) in venue days', () => {
    const daily = Array.from({ length: 15 }, (_, i) => ({ date: `2026-12-${String(6 + i).padStart(2, '0')}`, revenue: i + 1, count: 1 }))
    // today = 2026-12-20 (revenue 15); d-7 = 13th (8)
    const p = pulseFromSeries(daily, '2026-12-20')
    expect(p.todayRevenue).toBe(15)
    expect(p.todayCount).toBe(1)
    expect(p.week).toBe(8 + 9 + 10 + 11 + 12 + 13 + 14 + 15)
    expect(p.lastWeek).toBe(1 + 2 + 3 + 4 + 5 + 6 + 7 + 8)
    expect(p.todayLastWeek).toBe(8)
  })
})

// ── the route ────────────────────────────────────────────────────────────────────────────────────
const h = vi.hoisted(() => ({ salesErr: null as null | { message: string }, sales: [] as unknown[], filters: [] as Array<[string, string, unknown]> }))
function chain(table: string) {
  const self: Record<string, unknown> = {}
  for (const m of ['select', 'order', 'limit', 'range', 'not']) self[m] = () => self
  for (const m of ['eq', 'in', 'gte', 'lte']) self[m] = (c: string, v: unknown) => { if (table === 'pos_sales') h.filters.push([m, c, v]); return self }
  self.maybeSingle = async () => ({ data: table === 'user_active_business' ? { business_id: 'b1' } : null, error: null })
  self.then = (f: (v: unknown) => unknown) => Promise.resolve({ data: h.salesErr ? null : h.sales, error: h.salesErr }).then(f)
  return self
}
vi.mock('@/lib/supabase-server', () => ({
  createServerSupabaseClient: () => ({ auth: { getUser: async () => ({ data: { user: { id: 'u1' } }, error: null }) }, from: chain }),
}))
// MS-MONEY: the route also asks for opening hours now. None here = an ordinary day, midnight to midnight.
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: () => ({ select: () => ({ eq: async () => ({ data: [], error: null }) }) }) } }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, f: unknown) => f }))
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Melbourne' }))

describe('GET /api/pos/reports', () => {
  beforeEach(() => { h.salesErr = null; h.sales = []; h.filters = []; vi.useFakeTimers({ now: new Date('2026-12-19T22:30:00Z'), toFake: ['Date'] }) })
  afterEach(() => vi.useRealTimers())
  const get = async (q: string) => {
    const { GET } = await import('@/app/api/pos/reports/route')
    return (GET as unknown as (r: Request) => Promise<Response>)(new Request('http://x/api/pos/reports' + q))
  }

  it('?days=7 → the 7 venue days ending the venue’s today, zero-filled, revenue-rail statuses', async () => {
    h.sales = [{ id: 's1', total_amount: 12, tax_amount: 0, discount_amount: 0, payment_method: 'card', created_at: '2026-12-19T22:00:00Z', status: 'completed' }]
    const j = await (await get('?days=7')).json() as { today: string; daily: Array<{ date: string; revenue: number }> }
    expect(j.today).toBe('2026-12-20') // 9:30 am Sunday in Melbourne; still the 19th in UTC
    expect(j.daily.map(d => d.date)).toEqual(['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20'])
    expect(j.daily.at(-1)?.revenue).toBe(12)
    expect(h.filters).toContainEqual(['in', 'status', ['completed', 'refunded']])
  })

  it('a failed sales read is a 500, not $0', async () => {
    h.salesErr = { message: 'down' }
    expect((await get('?days=1')).status).toBe(500)
  })
})

describe('the dashboard surfaces read the venue-day series', () => {
  const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
  // M23 — the dashboard's own chart takes the last 7 of the 15 venue days its pulse already reads, so the two share one request.
  it('both 7-day charts: the venue-day series, no voided filter, no UTC day key', () => {
    for (const f of ['src/components/dashboard/RevenueChart.tsx', 'src/components/dashboard/RetailDashboard.tsx']) {
      const src = read(f)
      if (f.endsWith('RevenueChart.tsx')) expect(src, f).toContain('/api/pos/reports?days=7')
      else { expect(src, f).toContain("SALES_15 = '/api/pos/reports?days=15'"); expect(src, f).toContain('.slice(-7)') }
      expect(src, f).not.toMatch(/!== 'voided'/)
      expect(src, f).not.toMatch(/created_at\?\.split\('T'\)/)
    }
  })
  it('the pulse uses one venue-day series', () => {
    const src = read('src/components/dashboard/RetailDashboard.tsx')
    expect(src).toContain("/api/pos/reports?days=15")
    expect(src).toContain('pulseFromSeries(')
  })
  it('locations counts revenue through the revenue rail', () => {
    const src = read('src/app/dashboard/locations/page.tsx')
    expect(src).not.toMatch(/!== 'voided'/)
    expect(src).toContain('sumSales(')
  })
})
