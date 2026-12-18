import { describe, it, expect, vi, beforeEach } from 'vitest'
import { runMoneyCheck, buildMoneyCheckCard, type MoneyCheckInput } from './daily-money-check'
import type { FigureReceipt } from '@/lib/aria/figure-receipt'

const createDecision = vi.fn(async (_p: Record<string, unknown>) => 'dec-1')
vi.mock('@/lib/decisions/createDecision', () => ({ createDecision: (p: Record<string, unknown>) => createDecision(p) }))
vi.mock('@/lib/aria/revenue-snapshot', () => ({
  getRevenueSnapshot: async (_b: string, d: string) => ({ revenue: 500, window_start: d + 'T00:00:00Z', window_end: d + 'T12:00:00Z', computed_at: '2026-12-19T00:00:00Z' }),
}))
import { runDailyMoneyCheck } from './daily-money-check-run'
import type { SupabaseClient } from '@supabase/supabase-js'

// SCAM-2 — daily money check.
const R: FigureReceipt = { source: 'x', computedAt: '2026-12-19T00:00:00Z', kind: 'money' }
const unknown = (reason: string) => ({ state: 'unknown' as const, reason })
const known = <T,>(value: T) => ({ state: 'known' as const, value, receipt: R })

function input(over: Partial<MoneyCheckInput> = {}): MoneyCheckInput {
  return {
    day: '2026-12-18', bankDay: '2026-12-15',
    till: known({ total: 500, cash: 100, card: 400, other: 0 }),
    bankTillCard: known(400), bank: known(395), xero: known(500), ...over,
  }
}

describe('runMoneyCheck', () => {
  it('all agree → no gaps, no card', () => {
    const r = runMoneyCheck(input())
    expect(r.gaps).toEqual([])
    expect(buildMoneyCheckCard('2026-12-18', r)).toBeNull()
  })

  it('a missing source is "unknown — not connected", never $0', () => {
    const r = runMoneyCheck(input({ bank: unknown('not connected (no bank feed).'), xero: unknown('not connected.') }))
    expect(r.gaps).toEqual([])
    expect(r.lines.join('\n')).toContain('Bank: unknown — not connected')
    expect(r.lines.join('\n')).toContain('Xero: unknown — not connected')
    expect(r.lines.join('\n')).not.toMatch(/Bank: \$0\.00|Xero: \$0\.00/)
  })

  it('flags the bank short beyond max($5, 3%) of card takings, not within it', () => {
    expect(runMoneyCheck(input({ bank: known(389) })).gaps).toEqual([]) // short 11 < 12 (3%)
    const g = runMoneyCheck(input({ bank: known(380) })).gaps[0]
    expect(g.kind).toBe('bank_short')
    expect(g.gap).toBe(20)
    expect(g.receipts).toHaveLength(2)
  })

  it('the bank receiving MORE is never a finding', () => {
    expect(runMoneyCheck(input({ bank: known(900) })).gaps).toEqual([])
  })

  it('bank known but card takings unknown → not compared', () => {
    const r = runMoneyCheck(input({ bankTillCard: unknown('split not recorded.'), bank: known(0) }))
    expect(r.gaps).toEqual([])
    expect(r.lines.join('\n')).toContain('card takings for that day are unknown')
  })

  it('flags Xero differing from the till by more than $1, either way', () => {
    expect(runMoneyCheck(input({ xero: known(500.5) })).gaps).toEqual([])
    const g = runMoneyCheck(input({ xero: known(450) })).gaps[0]
    expect(g.kind).toBe('xero_mismatch')
    expect(g.headline).toContain('$50.00 less')
    expect(runMoneyCheck(input({ xero: known(560) })).gaps[0].headline).toContain('more')
  })

  it('card: urgent when the bank is short; lists every source line; no raw tokens', () => {
    const c = buildMoneyCheckCard('2026-12-18', runMoneyCheck(input({ bank: known(100), xero: unknown('not connected.') })))!
    expect(c.priority).toBe('urgent')
    expect(c.aria_reason).toContain('Xero: unknown — not connected')
    expect(c.aria_reason).not.toMatch(/undefined|NaN|null/)
    expect(c.payload.day).toBe('2026-12-18')
  })
})

type Tables = Record<string, unknown[]>
function fakeSb(tables: Tables): SupabaseClient {
  return {
    from(table: string) {
      const q: Record<string, unknown> = {}
      for (const m of ['select', 'eq', 'gte', 'lte', 'in', 'order', 'limit']) q[m] = () => q
      q.then = (res: (v: { data: unknown[]; error: null }) => unknown) => res({ data: tables[table] ?? [], error: null })
      return q
    },
  } as unknown as SupabaseClient
}

describe('runDailyMoneyCheck', () => {
  beforeEach(() => createDecision.mockClear())
  const NOW = new Date('2026-12-19T02:00:00Z')

  it('nothing connected → no card, and both sources reported unknown', async () => {
    const r = await runDailyMoneyCheck(fakeSb({ daily_reconciliations: [{ pos_sales_total: 500, pos_cash_total: 100, pos_card_total: 400, pos_other_total: 0, created_at: null }] }), 'biz', 'Australia/Melbourne', NOW)
    expect(r.skipped).toBe('nothing_to_raise')
    expect(r.result.lines.some(l => l.startsWith('Bank: unknown — not connected'))).toBe(true)
    expect(r.result.lines.some(l => l.startsWith('Xero: unknown — not connected'))).toBe(true)
    expect(createDecision).not.toHaveBeenCalled()
  })

  it('Xero connected and disagreeing → one money card; a second run the same day raises none', async () => {
    const t = { daily_reconciliations: [{ pos_sales_total: 500, pos_cash_total: 100, pos_card_total: 400, pos_other_total: 0, created_at: null }], pos_oauth_integrations: [{ id: 'x' }], xero_sync_history: [{ total_sales: 420, sent_at: null }] }
    const r = await runDailyMoneyCheck(fakeSb(t), 'biz', 'Australia/Melbourne', NOW)
    expect(r.proposed).toBe(true)
    expect(createDecision.mock.calls[0][0].domain).toBe('money')
    const r2 = await runDailyMoneyCheck(fakeSb({ ...t, aria_autopilot_actions: [{ id: 'old' }] }), 'biz', 'Australia/Melbourne', NOW)
    expect(r2.skipped).toBe('already_raised')
    expect(createDecision).toHaveBeenCalledTimes(1)
  })

  it('a stale bank feed is unknown, not a shortfall', async () => {
    const t = { daily_reconciliations: [{ pos_sales_total: 500, pos_cash_total: 100, pos_card_total: 400, pos_other_total: 0, created_at: null }], basiq_connections: [{ id: 'b' }], bank_transactions: [{ transaction_date: '2026-12-10', amount: 1, direction: 'credit' }] }
    const r = await runDailyMoneyCheck(fakeSb(t), 'biz', 'Australia/Melbourne', NOW)
    expect(r.result.gaps).toEqual([])
    expect(r.result.lines.join('\n')).toContain('cannot be checked yet')
  })
})
