import { beforeEach, describe, expect, it, vi } from 'vitest'
import { schemaDb, type SchemaDb } from '@/lib/testing/schema-db'

/** FEAT-186 (#38) — you vs shops like yours: real shares, the right size band, and "unknown" where a figure is missing. */
const h = vi.hoisted(() => ({ db: null as unknown as SchemaDb, costs: new Map<string, { cost: number | null }>(), pay: { total: 0, unknown_hours: 0 }, revenue: 0 }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => h.db.from(t) } }))
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Melbourne' }))
vi.mock('@/lib/inventory/resolve-cost', () => ({ resolveCostBatch: async () => h.costs }))
vi.mock('@/lib/aria/revenue-snapshot', () => ({ getRevenueForRange: async (_b: string, from: string, to: string) => ({ revenue: (Date.parse(to) - Date.parse(from)) / 86_400_000 < 28 ? 1100 : h.revenue }) }))
vi.mock('@/lib/staff/rates-on-file', () => ({ payForSheets: async () => h.pay }))
import { bandFor, GROUP_FOR_TYPE, GROUPS } from './ato'
import { compare, type Figures } from './compare'
import { loadComparison, rentFrom } from './load'
import { BUSINESS_TYPES } from '@/lib/industry/business-type'

const F: Figures = { sales: 30_000, days: 365, yearly: 360_000, goodsPct: 38, goodsCoverage: 0.95, wages: 12_000, wagesNote: null, rentMonthly: 3_000 }
const by = (c: ReturnType<typeof compare>, k: string) => c.lines.find(l => l.key === k)!

describe('the published figures', () => {
  it('every group: bands join up, ranges are the right way round, the average is inside its range', () => {
    for (const [k, g] of Object.entries(GROUPS)) {
      g.bands.forEach((b, i) => {
        for (const r of [b.goods, b.labour, b.rent, b.total]) if (r) expect(r[0], k).toBeLessThan(r[1])
        expect(b.goodsAverage, k).toBeGreaterThanOrEqual(b.goods[0]); expect(b.goodsAverage, k).toBeLessThanOrEqual(b.goods[1])
        expect(b.to, k).toBe(i === g.bands.length - 1 ? null : g.bands[i + 1].from)
      })
      expect(g.page).toMatch(/^https:\/\/www\.ato\.gov\.au\//)
    }
    expect(Object.keys(GROUP_FOR_TYPE).sort()).toEqual([...BUSINESS_TYPES].sort())
  })
  it('a shop is put in the band for its own size', () => {
    expect(bandFor('coffee', 60_000)).toBeNull(); expect(bandFor('coffee', 250_000)!.rent).toEqual([10, 17])
    expect(bandFor('coffee', 250_001)!.rent).toEqual([8, 14]); expect(bandFor('coffee', 5e6)!.labour).toEqual([27, 35])
  })
})

describe('the comparison', () => {
  it('inside, above and below, with the gap in dollars a month from the nearest edge', () => {
    const c = compare('coffee', F)
    expect(by(c, 'goods')).toMatchObject({ yours: 38, verdict: 'in', gapMonthly: null })
    expect(by(c, 'labour')).toMatchObject({ yours: 40, verdict: 'above', gapMonthly: 2400 }) // 8 points over 32% of $30,000
    expect(by(compare('coffee', { ...F, rentMonthly: 1_500 }), 'rent')).toMatchObject({ yours: 5, verdict: 'below', gapMonthly: 900 })
    expect(c.band).toBe('$250,000 to $600,000 a year')
  })
  it('a missing figure is unknown and says what is missing, never 0', () => {
    const c = compare('coffee', { ...F, goodsPct: null, goodsCoverage: 0.4, wages: null, wagesNote: null, rentMonthly: null })
    for (const l of c.lines) { expect(l.yours, l.key).toBeNull(); expect(l.verdict).toBe('unknown'); expect(l.fix, l.key).not.toBeNull() }
    expect(by(c, 'goods').says).toContain('Only 40%')
  })
  it('a line the tax office does not publish says that, and offers nothing to fix', () => {
    expect(by(compare('grocery', F), 'labour')).toMatchObject({ range: null, verdict: 'unknown', fix: null })
  })
  it('too little trading, too small, or no matching kind of shop: a reason and no lines', () => {
    expect(compare('coffee', { ...F, yearly: null, days: 5 })).toMatchObject({ lines: [], reason: expect.stringContaining('5 days') })
    expect(compare('coffee', { ...F, yearly: 40_000 }).reason).toContain('$65,000')
    expect(compare(null, F).reason).toContain('Choose the kind of shop')
  })
})

describe('rent', () => {
  const r = (o: object) => ({ label: 'Rent', category: 'general', amount: 3000, expense_date: null, date: null, ...o })
  it('a monthly amount wins; dated rent is averaged; parent, current and $0 are not rent', () => {
    expect(rentFrom([r({}), r({ expense_date: '2026-12-01', amount: 9 })], '2026-12-24')).toBe(3000)
    expect(rentFrom([r({ expense_date: '2026-12-01' }), r({ expense_date: '2026-11-01' }), r({ expense_date: '2026-10-01' }), r({ expense_date: '2026-01-01' })], '2026-12-24')).toBe(3000)
    expect(rentFrom([r({ amount: 0 }), r({ label: 'Current account' }), r({ label: 'Parents' })], '2026-12-24')).toBeNull()
  })
})

describe('reading a business', () => {
  const ago = (d: number) => new Date(Date.now() - d * 86_400_000).toISOString()
  beforeEach(() => {
    h.costs = new Map([['p1', { cost: 2 }], ['p2', { cost: null }]]); h.pay = { total: 300_00, unknown_hours: 0 }; h.revenue = 110_000
    h.db = schemaDb({
      businesses: [{ id: 'b', user_id: 'u', name: 'Sip', slug: 's', industry: 'cafe', industry_subtype: null }],
      pos_sales: [{ business_id: 'b', status: 'completed', total_amount: 11, tax_amount: 1, created_at: ago(200) }, { business_id: 'b', status: 'completed', total_amount: 1100, tax_amount: 100, created_at: ago(3) }, { business_id: 'b', status: 'completed', total_amount: 9999, tax_amount: 0, created_at: ago(0) }],
      pos_sale_items: [{ sale_id: 's', product_id: 'p1', product_name: 'Latte', quantity: 180, unit_price: 5.5, line_total: 990 }, { sale_id: 's', product_id: 'p2', product_name: 'X', quantity: 1, unit_price: 110, line_total: 110 }],
      pos_timesheets: [{ business_id: 'b', staff_id: 'm', clock_in: ago(3), hours_worked: 10 }],
    })
  })
  it('works out each share without GST, over whole days, and scales sales to a year', async () => {
    const c = await loadComparison('b')
    expect(c.group).toBe('coffee')
    expect(by(c, 'goods').yours).toBe(40)   // 180 × $2 over $900 of lattes without GST
    expect(by(c, 'labour').yours).toBe(30)  // $300 over $1,000, today left out
    // 200 days ago can be the 201st calendar day: Melbourne's clocks changed in between, so for an hour after midnight the first sale is a day further back.
    expect([200, 201].map(d => Math.round((100_000 * 365) / d))).toContain(Math.round(c.yearly!))
    expect(by(c, 'rent').verdict).toBe('unknown')
  })
  it('a cost typed for a whole carton is not shown as a result: it names the item to check', async () => {
    h.costs = new Map([['p1', { cost: 48 }], ['p2', { cost: null }]])
    expect(by(await loadComparison('b'), 'goods')).toMatchObject({ yours: null, verdict: 'unknown', gapMonthly: null, says: expect.stringContaining('Start with Latte') })
  })
  it('hours nobody can price make wages unknown, with how many', async () => {
    h.pay = { total: 200_00, unknown_hours: 4 }
    expect(by(await loadComparison('b'), 'labour')).toMatchObject({ yours: null, says: expect.stringContaining('4 of 10 hours') })
  })
  it('a failed read throws rather than comparing half the figures', async () => {
    h.db.fail['pos_timesheets:select'] = 'down'
    await expect(loadComparison('b')).rejects.toThrow('timesheets')
  })
})
