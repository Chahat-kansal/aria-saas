import { describe, it, expect, vi, beforeEach } from 'vitest'

/**
 * FIX-ROSTER-TZ P2 (found by BRAIN-1+3) — getRevenueSnapshot / getRevenueForRange page through the
 * window. The fake below behaves like PostgREST: it returns AT MOST 1,000 rows per request whatever
 * .limit() asks for (Supabase's default max-rows), with no error — which is exactly how the old
 * single-request sum undercounted. Live: Sip Café holds 1,802 completed sales ($34,248.87, SQL read
 * 20 Dec 2026); an all-time window through the old code could return at most 1,000 of them.
 *
 * MUTATION CHECKS (each turns this file red): return after the first page (`if (true) return`);
 * drop the `.gt('id', lastId)` resume (every page re-reads page 1 → overcount / MAX_PAGES throw);
 * ignore the page error.
 * getRevenueByDay (TEAM-7): split days on UTC instead of the venue's clock; read one week of a long range twice; drop the site filter.
 */
const MAX_ROWS = 1000
const h = vi.hoisted(() => ({
  rows: [] as Array<{ id: string; business_id: string; status: string; created_at: string; total_amount: number }>,
  failOnPage: -1,
  requests: 0,
}))
vi.mock('@/lib/supabase-admin', () => {
  const chain = (table: string) => {
    const f: Array<(r: Record<string, unknown>) => boolean> = []
    let lim = Infinity
    let ordered = false
    const q: Record<string, unknown> = {}
    q.select = () => q
    q.eq = (c: string, v: unknown) => { f.push(r => r[c] === v); return q }
    q.gte = (c: string, v: string) => { f.push(r => String(r[c]) >= v); return q }
    q.lte = (c: string, v: string) => { f.push(r => String(r[c]) <= v); return q }
    q.or = (e: string) => { const parts = e.split(',').map(x => x.split('.')); f.push(r => parts.some(([c, o, v]) => (o === 'is' ? (r[c] ?? null) === null : r[c] === v))); return q }
    q.gt = (c: string, v: string) => { f.push(r => String(r[c]) > v); return q }
    q.order = () => { ordered = true; return q }
    q.limit = (n: number) => { lim = n; return q }
    q.maybeSingle = async () => ({ data: table === 'businesses' ? { timezone: 'Australia/Melbourne' } : null, error: null })
    q.then = (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => {
      const page = h.requests++
      if (page === h.failOnPage) return Promise.resolve({ data: null, error: { message: 'page read failed' } }).then(res, rej)
      let out = h.rows.filter(r => f.every(x => x(r as unknown as Record<string, unknown>)))
      if (ordered) out = [...out].sort((a, b) => (a.id < b.id ? -1 : 1))
      return Promise.resolve({ data: out.slice(0, Math.min(lim, MAX_ROWS)), error: null }).then(res, rej)
    }
    return q
  }
  return { supabaseAdmin: { from: chain } }
})

import { getRevenueByDay, getRevenueForRange, getRevenueSnapshot } from './revenue-snapshot'

const BID = 'b1'
function seed(n: number, day: string, amount = 1.5, extra: Partial<{ status: string; business_id: string }> = {}) {
  for (let i = 0; i < n; i++) {
    h.rows.push({
      id: `${day}-${extra.status ?? 'c'}-${extra.business_id ?? BID}-${String(i).padStart(6, '0')}`,
      business_id: extra.business_id ?? BID, status: extra.status ?? 'completed',
      created_at: `${day}T02:00:00.000Z`, total_amount: amount,
    })
  }
}

beforeEach(() => { h.rows.length = 0; h.failOnPage = -1; h.requests = 0 })

describe('revenue-snapshot paging — more than 1,000 completed sales', () => {
  it('getRevenueForRange sums all 2,345 sales, not the first 1,000', async () => {
    seed(1200, '2026-12-15', 2)
    seed(1145, '2026-12-16', 3)
    seed(50, '2026-12-16', 99, { status: 'voided' })        // filters still apply on every page
    seed(30, '2026-12-16', 99, { business_id: 'other' })
    const r = await getRevenueForRange(BID, '2026-12-14', '2026-12-20', 'Australia/Melbourne')
    expect(r.transaction_count).toBe(2345)
    expect(r.revenue).toBe(1200 * 2 + 1145 * 3)
    expect(h.requests).toBe(3)                                 // 1000 + 1000 + 345
  })

  it('getRevenueSnapshot sums a 1,500-sale day', async () => {
    seed(1500, '2026-12-16', 4)
    const s = await getRevenueSnapshot(BID, '2026-12-16', 'Australia/Melbourne')
    expect(s.transaction_count).toBe(1500)
    expect(s.revenue).toBe(6000)
  })

  it('exactly 1,000 rows: reads one more (empty) page and returns the whole 1,000', async () => {
    seed(1000, '2026-12-16', 1)
    const s = await getRevenueSnapshot(BID, '2026-12-16', 'Australia/Melbourne')
    expect(s.transaction_count).toBe(1000)
    expect(h.requests).toBe(2)
  })

  it('a failed page throws — never a partial sum (RULE 7)', async () => {
    seed(2500, '2026-12-16', 1)
    h.failOnPage = 1
    await expect(getRevenueForRange(BID, '2026-12-16', '2026-12-16', 'Australia/Melbourne')).rejects.toThrow(/page read failed/)
  })

  it('under 1,000: one request, unchanged result', async () => {
    seed(12, '2026-12-16', 10)
    const s = await getRevenueSnapshot(BID, '2026-12-16', 'Australia/Melbourne')
    expect([s.transaction_count, s.revenue, h.requests]).toEqual([12, 120, 1])
  })
})

describe('getRevenueByDay — the same money, split', () => {
  const total = (days: Array<{ revenue: number; transaction_count: number }>) => { let revenue = 0, transaction_count = 0; for (const d of days) { revenue += d.revenue; transaction_count += d.transaction_count } return { revenue, transaction_count } }
  it('the days add up to getRevenueForRange for the same dates: past 1,000 sales a day, over weeks, daylight saving and all', async () => {
    seed(2300, '2026-09-28', 1.35); seed(40, '2026-10-05', 12.1); seed(3, '2026-10-20', 99.99); seed(5, '2026-10-06', 500, { status: 'draft' }); seed(5, '2026-10-06', -20, { status: 'refunded' }); seed(5, '2026-10-07', 70, { business_id: 'other' })
    seed(2, '2026-10-21', 1000)   // the day after the range
    const days = await getRevenueByDay(BID, '2026-09-28', '2026-10-20'), all = await getRevenueForRange(BID, '2026-09-28', '2026-10-20'), t = total(days)
    expect(days.map(d => d.date)).toEqual(['2026-09-28', '2026-10-05', '2026-10-20']); expect(t.revenue).toBeCloseTo(all.revenue, 2); expect(t.transaction_count).toBe(all.transaction_count); expect(t.transaction_count).toBe(2343)
    for (const d of days) { let h = 0; for (const v of Object.values(d.by_hour)) h += v; expect(h).toBeCloseTo(d.revenue, 2); expect((await getRevenueSnapshot(BID, d.date)).revenue).toBeCloseTo(d.revenue, 2) }
  })
  it('a day is the venue’s day, and the hour is its clock', async () => {
    h.rows.push({ id: 'a', business_id: BID, status: 'completed', created_at: '2026-12-13T13:30:00.000Z', total_amount: 10 }, { id: 'b', business_id: BID, status: 'completed', created_at: '2026-12-13T12:59:00.000Z', total_amount: 4 })
    expect(await getRevenueByDay(BID, '2026-12-13', '2026-12-14', 'Australia/Melbourne')).toEqual([{ date: '2026-12-13', revenue: 4, transaction_count: 1, by_hour: { 23: 4 } }, { date: '2026-12-14', revenue: 10, transaction_count: 1, by_hour: { 0: 10 } }])
    expect((await getRevenueByDay(BID, '2026-12-13', '2026-12-14', 'Australia/Perth')).map(d => d.date)).toEqual(['2026-12-13'])
  })
  it('one site’s sales, and any with no site on them', async () => {
    seed(1, '2026-12-14', 5, { outlet_id: 'o1' } as never); Object.assign(h.rows[0], { outlet_id: 'o1' }); seed(1, '2026-12-15', 7); Object.assign(h.rows[1], { outlet_id: 'o2' }); seed(1, '2026-12-16', 9)
    expect((await getRevenueByDay(BID, '2026-12-14', '2026-12-16', null, 'o1')).map(d => d.revenue)).toEqual([5, 9])
  })
  it('one read of five weeks is five requests, not one a day; a failed page throws', async () => {
    seed(1, '2026-12-14'); h.requests = 0; await getRevenueByDay(BID, '2026-11-16', '2026-12-20', 'Australia/Melbourne'); expect(h.requests).toBe(5)
    h.requests = 0; h.failOnPage = 2; await expect(getRevenueByDay(BID, '2026-11-16', '2026-12-20', 'Australia/Melbourne')).rejects.toThrow('page read failed')
  })
})
