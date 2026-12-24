import { describe, it, expect } from 'vitest'
import {
  classifyLifecycle, buildSetupSteps, deriveLifecycle, readLifecycleCounts,
  EARLY_MIN_SALES, EARLY_MIN_TRADING_DAYS, type LifecycleCounts,
} from './business-lifecycle'

// BRAIN-QUALITY-3 P1. The live business that exposed the bug ("My Business", 19 Dec 2026): created
// 13 Dec, 0 products, 0 staff, 0 completed sales ever, no target, no hours. These are its counts.
const MY_BUSINESS: LifecycleCounts = {
  completed_sales_total: 0, first_sale_at: null, trading_days: 0, trading_days_is_lower_bound: false,
  product_count: 0, staff_count: 0, hours_count: 0, weekly_target_set: false, pos_connected: false,
  sales_history_imported: false, google_connected: false, business_created_at: '2026-12-13T02:00:00Z',
}
const NOW = new Date('2026-12-19T07:45:00Z') // 18:45 AEDT Saturday

describe('classifyLifecycle', () => {
  it('a business that has never completed a sale is in setup', () => {
    expect(classifyLifecycle(MY_BUSINESS)).toBe('setup')
  })
  it('a few sales is early, not trading', () => {
    expect(classifyLifecycle({ completed_sales_total: 3, trading_days: 1, trading_days_is_lower_bound: false })).toBe('early')
    expect(classifyLifecycle({ completed_sales_total: EARLY_MIN_SALES - 1, trading_days: 40, trading_days_is_lower_bound: false })).toBe('early')
  })
  it('enough sales but too few trading days is early', () => {
    expect(classifyLifecycle({ completed_sales_total: 200, trading_days: EARLY_MIN_TRADING_DAYS - 1, trading_days_is_lower_bound: false })).toBe('early')
  })
  it('Sip-shaped history (1802 sales, 80 days) is trading', () => {
    expect(classifyLifecycle({ completed_sales_total: 1802, trading_days: 80, trading_days_is_lower_bound: true })).toBe('trading')
    expect(classifyLifecycle({ completed_sales_total: EARLY_MIN_SALES, trading_days: EARLY_MIN_TRADING_DAYS, trading_days_is_lower_bound: false })).toBe('trading')
  })
})

describe('deriveLifecycle — the fact the brain receives', () => {
  const lc = deriveLifecycle(MY_BUSINESS, 'Australia/Melbourne', NOW)
  it('states setup plainly and says $0 is expected', () => {
    expect(lc.stage).toBe('setup')
    expect(lc.stage_fact).toMatch(/no completed sale has ever been recorded/)
    expect(lc.stage_fact).toMatch(/\$0 day is expected/)
    expect(lc.days_since_created).toBe(6)
  })
  it('coaches concrete steps that link to real pages, products first', () => {
    // FIX-ROUND-4A P7 hid 'set_hours' (no owner surface could set hours). FIX-ROUND-5 P1 — the Settings
    // trading-hours editor shipped (TRADING_HOURS_EDITABLE = true), so the step is offered again, last.
    expect(lc.next_steps.map(s => s.key)).toEqual(['add_products', 'import_history', 'connect_pos', 'first_sale', 'add_staff', 'set_weekly_target', 'set_hours'])
    expect(lc.next_steps.find(s => s.key === 'set_hours')?.href).toBe('/dashboard/settings?guide=set_hours')
    for (const s of lc.next_steps) expect(s.href).toMatch(/^\/(pos|dashboard)\//)
  })
  it('a completed sale ticks first_sale, import and connect', () => {
    const steps = buildSetupSteps({ ...MY_BUSINESS, completed_sales_total: 1, product_count: 3 })
    const done = steps.filter(s => s.done).map(s => s.key)
    expect(done).toEqual(['add_products', 'import_history', 'connect_pos', 'first_sale'])
  })
  it('early stage says what more history will unlock, with code-computed counts', () => {
    const e = deriveLifecycle({ ...MY_BUSINESS, completed_sales_total: 3, trading_days: 1, product_count: 2 }, 'Australia/Melbourne', NOW)
    expect(e.stage).toBe('early')
    expect(e.history_note).toBe(`After ${EARLY_MIN_TRADING_DAYS - 1} more trading days and ${EARLY_MIN_SALES - 3} more sales, Aria can compare this week with last week and spot your busiest days and best sellers.`)
  })
})

// A minimal fake of the supabase query builder: every chain resolves to the configured result.
function fakeDb(results: Record<string, { data?: unknown; count?: number | null; error?: { message: string } | null }>) {
  return {
    from(table: string) {
      const r = results[table] ?? { data: null, count: 0, error: null }
      const q: Record<string, unknown> = {}
      for (const m of ['select', 'eq', 'neq', 'order', 'limit', 'range']) q[m] = () => q
      q.maybeSingle = () => Promise.resolve({ data: r.data ?? null, error: r.error ?? null })
      q.then = (res: (v: unknown) => unknown) => Promise.resolve({ data: r.data ?? [], count: r.count ?? 0, error: r.error ?? null }).then(res)
      return q
    },
  }
}

describe('readLifecycleCounts', () => {
  it('a failed read throws — it never becomes a false zero', async () => {
    const db = fakeDb({ staff_members: { error: { message: 'column staff_members.is_active does not exist' } } })
    await expect(readLifecycleCounts('b', 'Australia/Melbourne', db as never)).rejects.toThrow(/staff/)
  })
  it('counts distinct venue-local trading days (a 23:30 AEDT sale is not the next UTC day)', async () => {
    const db = fakeDb({
      pos_sales: { data: [{ created_at: '2026-12-18T12:30:00Z' }, { created_at: '2026-12-18T13:30:00Z' }], count: 2 },
      businesses: { data: { created_at: '2026-12-01T00:00:00Z', weekly_revenue_target: '0' } },
    })
    const c = await readLifecycleCounts('b', 'Australia/Melbourne', db as never)
    // 23:30 and 00:30 AEDT — two different local days. UTC would call them one day (18th).
    expect(c.trading_days).toBe(2)
    expect(c.weekly_target_set).toBe(false)
  })
})

// ASK-SETUP-FIX bug 2 — the setup coach's "$0" receipt uses this instant, so it must be the time the
// counts were READ, and a cache hit must not refresh it.
describe('getBusinessLifecycle — counts_read_at', () => {
  it('stamps the read time once; the cached value keeps the original stamp', async () => {
    const { vi } = await import('vitest')
    vi.resetModules()
    vi.doMock('@/lib/supabase-admin', () => ({ supabaseAdmin: fakeDb({ businesses: { data: { created_at: '2026-12-13T02:00:00Z' } } }) }))
    const mod = await import('./business-lifecycle')
    mod._clearLifecycleCache()
    vi.useFakeTimers(); vi.setSystemTime(new Date('2026-12-19T11:00:00Z'))
    try {
      const a = await mod.getBusinessLifecycle('b-read-at', 'Australia/Melbourne')
      expect(a.stage).toBe('setup')
      expect(a.counts_read_at).toBe('2026-12-19T11:00:00.000Z')
      vi.setSystemTime(new Date('2026-12-19T11:02:00Z'))
      const b = await mod.getBusinessLifecycle('b-read-at', 'Australia/Melbourne')
      expect(b.counts_read_at).toBe('2026-12-19T11:00:00.000Z')
    } finally { vi.useRealTimers(); vi.doUnmock('@/lib/supabase-admin') }
  })
})
