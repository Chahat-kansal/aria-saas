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

import { getRevenueForRange, getRevenueSnapshot } from './revenue-snapshot'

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
