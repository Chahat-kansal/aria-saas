import { describe, it, expect, vi } from 'vitest'
import { makeFakeDb } from '@/lib/aria/snapshot/snapshot-fake-db'

/**
 * REPAIR-6 P5 — the flash agent's 2-hour baseline. It called rpc('sum_revenue'), which does not exist
 * in production, then fell back to ONE unpaged pos_sales read whose error was discarded — so a busy
 * window was capped at 1,000 sales and a failed read became a $0 baseline. It now uses the canonical
 * paged sum; a failed read is unknown (null), never $0.
 */
const holder = vi.hoisted(() => ({ db: null as unknown }))
vi.mock('@/lib/supabase-admin', () => ({ get supabaseAdmin() { return holder.db } }))
vi.mock('@/lib/clicksend', () => ({ sendSMS: async () => ({ ok: false }) }))
vi.mock('@/lib/external-apis', () => ({ sendEmail: async () => false }))

const { readTwoHourRevenueBaseline } = await import('./flash-revenue-agent')

const BID = 'biz-flash'
const NOW = new Date('2026-12-21T03:00:00Z')

function salesInWindow(n: number) {
  const rows = []
  for (let i = 0; i < n; i++) {
    const t = new Date(NOW.getTime() - 60_000 - (i % 100) * 60_000).toISOString()
    rows.push({ id: `s${String(i).padStart(5, '0')}`, business_id: BID, status: 'completed', created_at: t, total_amount: 2 })
  }
  return rows
}

describe('REPAIR-6 P5 — 2h baseline via the canonical paged sum', () => {
  it('more than 1,000 sales in the window are summed exactly (no rpc, no 1,000-row cap)', async () => {
    holder.db = makeFakeDb({ pos_sales: [
      ...salesInWindow(1500),
      { id: 'zz-draft', business_id: BID, status: 'draft', created_at: new Date(NOW.getTime() - 60_000).toISOString(), total_amount: 999 },
      { id: 'zz-old', business_id: BID, status: 'completed', created_at: new Date(NOW.getTime() - 3 * 3600_000).toISOString(), total_amount: 999 },
    ] }, { rowCap: 1000 })
    const r = await readTwoHourRevenueBaseline(BID, NOW)
    expect(r.error).toBeUndefined()
    expect(r.revenue).toBe(3000)
  })

  it('a failed read is unknown (null) with the error — never a $0 baseline', async () => {
    holder.db = makeFakeDb({ pos_sales: salesInWindow(5) }, { fail: ['pos_sales'] })
    const r = await readTwoHourRevenueBaseline(BID, NOW)
    expect(r.revenue).toBeNull()
    expect(r.error?.message).toMatch(/pos_sales unavailable/)
  })

  it('an empty window is a real $0 (the read succeeded)', async () => {
    holder.db = makeFakeDb({ pos_sales: [] })
    expect(await readTwoHourRevenueBaseline(BID, NOW)).toEqual({ revenue: 0 })
  })

  it('the agent no longer calls the non-existent rpc', async () => {
    const { readFileSync } = await import('node:fs')
    expect(readFileSync('src/lib/agents/flash-revenue-agent.ts', 'utf8')).not.toMatch(/rpc\(\s*'sum_revenue'/)
  })
})
