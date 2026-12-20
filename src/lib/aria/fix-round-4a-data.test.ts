process.env.TZ = 'UTC'
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { brainMissingWithoutModel, sentimentLabel, NO_INTERACTIONS_HEADLINE, dailyLeakSeries, revenueAxisTick, labourCardHasData } from './fix-round-4a-data'
import { buildSetupSteps } from './business-lifecycle'

const read = (p: string) => readFileSync(p, 'utf8')

describe('Smart reorder short-circuit (T8)', () => {
  it('reorder / inventory with 0 products → answered with missing products, no model', () => {
    expect(brainMissingWithoutModel('reorder', { products: 0 })).toEqual(['products'])
    expect(brainMissingWithoutModel('inventory', {})).toEqual(['products'])
  })
  it('products present, or another mode → the model runs', () => {
    expect(brainMissingWithoutModel('reorder', { products: 3 })).toBeNull()
    expect(brainMissingWithoutModel('daily', { products: 0 })).toBeNull()
  })
  it('the route checks it before runMode', () => {
    const s = read('src/app/api/aria/business-brain/route.ts')
    expect(s.indexOf('brainMissingWithoutModel(mode')).toBeGreaterThan(0)
    expect(s.indexOf('brainMissingWithoutModel(mode')).toBeLessThan(s.indexOf('runMode(mode, businessData'))
  })
})

describe('Inbox sentiment (T11)', () => {
  it('zero interactions → "—", including an old cached "stable"', () => {
    expect(sentimentLabel({ sentiment: 'unknown', headline: NO_INTERACTIONS_HEADLINE })).toBe('—')
    expect(sentimentLabel({ sentiment: 'stable', headline: NO_INTERACTIONS_HEADLINE })).toBe('—')
    expect(sentimentLabel({ sentiment: 'improving', headline: 'Customers are asking for oat milk.' })).toBe('improving')
  })
  it('the summary route no longer writes "stable" when there is no data', () => {
    expect(read('src/app/api/dashboard/inbox/summary/route.ts')).toContain("sentiment: hasData ? 'stable' : 'unknown'")
  })
})

describe('Profit-leaks axis (N10)', () => {
  it('four runs over two Melbourne days → two points, one label each', () => {
    const s = dailyLeakSeries([
      { run_at: '2026-12-20T01:00:00Z', total_leak_cents: 0 },
      { run_at: '2026-12-19T10:00:00Z', total_leak_cents: 0 },
      { run_at: '2026-12-19T05:00:00Z', total_leak_cents: 0 },
      { run_at: '2026-12-19T01:00:00Z', total_leak_cents: 0 },
    ])
    expect(s.map(p => p.date)).toEqual(['19 Dec', '20 Dec'])
  })
  it('a day is the venue day: 19 Dec 14:00 UTC is 20 Dec in Melbourne', () => {
    expect(dailyLeakSeries([{ run_at: '2026-12-19T14:00:00Z', total_leak_cents: 500 }]).map(p => p.date)).toEqual(['20 Dec'])
  })
  it('the profit-leaks page plots the daily series (mutation check found this unpinned)', () => {
    expect(read('src/app/dashboard/profit-leaks/page.tsx')).toContain('const chartData = dailyLeakSeries(history,')
  })
  it('keeps the latest run of the day', () => {
    expect(dailyLeakSeries([{ run_at: '2026-12-19T05:00:00Z', total_leak_cents: 900 }, { run_at: '2026-12-19T01:00:00Z', total_leak_cents: 100 }])[0].leaks).toBe(9)
  })
})

describe('Dashboard revenue axis (T4)', () => {
  it('a $0 week has no scale to label', () => {
    expect(revenueAxisTick(0, 0)).toBeNull()
  })
  it('no duplicate ticks at small scales', () => {
    const ticks = [0, 20, 40, 60, 80, 100].map(v => revenueAxisTick(v, 95))
    expect(new Set(ticks).size).toBe(ticks.length)
    const k = [0, 500, 1000, 1500].map(v => revenueAxisTick(v, 1600))
    expect(new Set(k).size).toBe(k.length)
    expect(revenueAxisTick(1500, 1600)).toBe('A$1.5k')
  })
  it('the dashboard uses it', () => {
    expect(read('src/components/dashboard/RetailDashboard.tsx')).toContain('callback: (v: number) => revenueAxisTick(Number(v), dataMax)')
  })
})

describe('Shift reports labour card (T12)', () => {
  it('no timesheets and no sales → no figure', () => {
    expect(labourCardHasData({ total_labour_dollars: 0, total_revenue: 0, by_staff: [] })).toBe(false)
    expect(labourCardHasData({ total_labour_dollars: 0, total_revenue: 120, by_staff: [] })).toBe(true)
  })
  it('the shift-reports card and the inbox page use their helpers', () => {
    expect((read('src/app/dashboard/shift-reports/page.tsx').match(/labourCardHasData\(labourWeek\)/g) ?? []).length).toBe(2)
    expect(read('src/app/dashboard/inbox/page.tsx')).toContain('sentiment: {sentimentLabel(summary)}')
  })
})

describe('Weekly target, SEO hint, trading hours, reorder time (rows 19, N12, T5, 11)', () => {
  it('weekly-reports shows an unset (0) target blank, like Settings', () => {
    expect(read('src/app/dashboard/weekly-reports/page.tsx')).toContain("value={target > 0 ? target : ''}")
  })
  it('the SEO empty state names the real controls', () => {
    const s = read('src/components/dashboard/AriaSays.tsx')
    expect(s).toContain('“Preview & confirm”')
    expect(s).not.toContain("seo: 'Tap “Run audit” on this page")
  })
  // FIX-ROUND-4A asserted the step was ABSENT (there was no hours field). FIX-ROUND-5 P1 built the
  // editor, so the assertion is now the stronger one: the step is offered AND lands on a page that has it.
  it('the trading-hours step points at a trading-hours field that exists', () => {
    const steps = buildSetupSteps({ completed_sales_total: 0, first_sale_at: null, trading_days: 0, trading_days_is_lower_bound: false, product_count: 0, staff_count: 0, hours_count: 0, weekly_target_set: false, pos_connected: false, sales_history_imported: false, google_connected: false, business_created_at: null })
    const step = steps.find(s => s.key === 'set_hours')
    expect(step?.href).toBe('/dashboard/settings?guide=set_hours')
    const page = read('src/app/dashboard/settings/page.tsx')
    expect(page).toContain('<TradingHoursEditor />')
    expect(page).toContain("get('guide') === 'set_hours'")
    expect(read('src/components/settings/TradingHoursEditor.tsx')).toContain('data-tour="set_hours"')
  })
  it('reorder "Last updated" is Australian, in the venue zone', () => {
    expect(read('src/app/dashboard/reorder/page.tsx')).toContain("toLocaleString('en-AU', { timeZone:")
  })
})
