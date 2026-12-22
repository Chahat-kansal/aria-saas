import { describe, it, expect, vi, beforeEach } from 'vitest'
import { makeFakeDb, type FakeDb } from './snapshot-fake-db'

// BRAIN-1 P1 — the business snapshot. The revenue helpers read `supabaseAdmin` directly, so it is the
// same fake the builder is handed: one database, two doors, no network.
const holder = vi.hoisted(() => ({ db: null as unknown }))
vi.mock('@/lib/supabase-admin', () => ({ get supabaseAdmin() { return holder.db } }))

const mod = await import('./business-snapshot')
const { startOfWeekAEST } = await import('@/lib/date-au')

const BID = 'biz-snap'
const TZ = 'Australia/Melbourne'
// 2026-12-20T03:00Z = Sunday 20 Dec 2026, 2:00 pm AEDT (UTC+11).
const NOW = new Date('2026-12-20T03:00:00Z')

function sale(id: string, created_at: string, total_amount: number, status = 'completed') {
  return { id, business_id: BID, created_at, total_amount, status }
}

function fixture(extra: Partial<Record<string, Array<Record<string, unknown>>>> = {}, opts: { fail?: string[]; rowCap?: number } = {}): FakeDb {
  const db = makeFakeDb({
    businesses: [{ id: BID, name: 'Sip Café', industry: 'cafe', suburb: 'Fitzroy', city: 'Melbourne', business_state: 'VIC', postcode: '3065', country: 'AU', plan: 'starter', loyalty_enabled: true, loyalty_program_name: 'Sip Club', created_at: '2026-06-01T00:00:00Z', weekly_revenue_target: 2000 }],
    pos_sales: [
      sale('s1', '2026-12-20T01:00:00Z', 10.5),            // today 12:00
      sale('s2', '2026-12-19T12:30:00Z', 20),              // 19 Dec 23:30 local — yesterday
      sale('s3', '2026-12-19T13:30:00Z', 5),               // 20 Dec 00:30 local — today
      sale('s4', '2026-12-20T02:00:00Z', 100, 'draft'),    // held cart — never revenue
      sale('s5', '2026-12-20T02:10:00Z', 50, 'voided'),
      sale('s6', '2026-12-20T02:20:00Z', -5, 'refunded'),
      sale('s7', '2026-12-10T02:00:00Z', 30),              // in 28d + MTD, not 7d
      sale('s8', '2026-11-25T02:00:00Z', 40),              // in 28d only
      sale('s9', '2026-11-20T02:00:00Z', 7),               // outside every window
    ],
    pos_products: [
      { id: 'p1', business_id: BID, is_active: true, price: 5, cost_price: 2 },     // back-calculated (×0.4)
      { id: 'p2', business_id: BID, is_active: true, price: 4.5, cost_price: 1.1 }, // recorded
      { id: 'p3', business_id: BID, is_active: true, price: 6, cost_price: null },  // no cost
      { id: 'p4', business_id: BID, is_active: true, price: 3, cost_price: 0.9 },   // recorded
    ],
    staff_members: [{ id: 'm1', business_id: BID, status: 'active' }, { id: 'm2', business_id: BID, status: 'terminated' }],
    business_hours: [{ id: 'h1', business_id: BID, day_of_week: 1, open_time: '07:00', close_time: '15:00', is_closed: false }],
    pos_outlet_inventory: [
      { business_id: BID, product_id: 'p1', items_on_hand: 2, items_reorder_level: 5 },
      { business_id: BID, product_id: 'p2', items_on_hand: 9, items_reorder_level: 5 },
      { business_id: BID, product_id: 'p3', items_on_hand: 1, items_reorder_level: null },
    ],
    pos_timesheets: [
      { business_id: BID, clock_in: '2026-12-18T20:00:00Z', clock_out: '2026-12-19T04:00:00Z', hours_worked: 7.5, total_pay_cents: 22500 },
      { business_id: BID, clock_in: '2026-12-19T20:00:00Z', clock_out: null, hours_worked: null, total_pay_cents: null }, // open shift
      { business_id: BID, clock_in: '2026-12-01T20:00:00Z', clock_out: '2026-12-02T04:00:00Z', hours_worked: 8, total_pay_cents: 24000 }, // outside 7d
    ],
    pos_customers: [
      { id: 'c1', business_id: BID, loyalty_identity_id: 'i1', deleted_at: null },
      { id: 'c2', business_id: BID, loyalty_identity_id: null, deleted_at: null },
      { id: 'c3', business_id: BID, loyalty_identity_id: 'i3', deleted_at: '2026-10-01T00:00:00Z' },
    ],
    business_subscriptions: [{ business_id: BID, tier: 'pro', status: 'active' }],
    pos_purchase_order_lines: [{ business_id: BID, product_id: 'p4', confirmed_price: 0.95, last_purchase_price: null, created_at: '2026-12-01T00:00:00Z' }],
    ...extra,
  } as Record<string, Array<Record<string, unknown>>>, opts)
  holder.db = db
  return db
}

beforeEach(() => mod._clearSnapshotInflight())

describe('buildBusinessSnapshot — facts match a hand count of the rows', () => {
  it('takings are completed-only, in the venue day, for every window', async () => {
    const db = fixture()
    const s = await mod.buildBusinessSnapshot(BID, { db: db as never, now: NOW, tz: TZ })
    const t = s.facts.takings
    expect(t.today).toMatchObject({ revenue: 15.5, transaction_count: 2, start_date: '2026-12-20' })
    expect(t.week_to_date).toMatchObject({ revenue: 35.5, transaction_count: 3, start_date: '2026-12-14' })
    expect(t.last_7d).toMatchObject({ revenue: 35.5, transaction_count: 3, start_date: '2026-12-14' })
    expect(t.last_28d).toMatchObject({ revenue: 105.5, transaction_count: 5, start_date: '2026-11-23' })
    expect(t.month_to_date).toMatchObject({ revenue: 65.5, transaction_count: 4, start_date: '2026-12-01' })
    expect(s.last_completed_sale_at).toBe('2026-12-20T01:00:00Z')
    // The watermark is the newest sale of ANY status (the refund row), so a refund invalidates too.
    expect(s.sales_watermark_at).toBe('2026-12-20T02:20:00Z')
  })

  it('catalogue, staff, labour, costs, loyalty, hours, plan and location', async () => {
    const db = fixture()
    const s = await mod.buildBusinessSnapshot(BID, { db: db as never, now: NOW, tz: TZ })
    const f = s.facts
    expect(f.catalogue).toMatchObject({ active_products: 4, stock_lines_with_reorder_level: 2, low_stock_lines: 1 })
    expect(f.catalogue.low_stock_sample).toEqual([{ product_id: 'p1', on_hand: 2, reorder_level: 5 }])
    expect(f.staff.count).toBe(1)
    expect(f.labour_7d).toMatchObject({ closed_shifts: 1, open_shifts: 1, hours: 7.5, cost: 225 })
    // The canonical resolver (resolveCostBatch): p4 has a purchase-order price → RECORDED; p2 only a
    // catalogue cost → estimate; p1's catalogue cost is the price × 0.4 residue, which the resolver
    // refuses → no cost; p3 has none.
    expect(f.costs).toMatchObject({ active_products: 4, recorded: 1, catalogue_estimate: 1, no_cost: 2, known_share_pct: 25 })
    expect(f.loyalty).toEqual({ enabled: true, program_name: 'Sip Club', enrolled_members: 1 })
    expect(f.trading_hours.days_set).toBe(1)
    expect(f.plan).toEqual({ tier: 'pro', source: 'subscription' })
    expect(f.business).toMatchObject({ name: 'Sip Café', timezone: TZ, venue_date: '2026-12-20', location: { suburb: 'Fitzroy', state: 'VIC' } })
    expect(f.lifecycle?.stage).toBe('early') // 6 completed sales < 30
    expect(s.unknown_fields).toEqual([])
  })
})

describe('unknowns stay unknown — never zero', () => {
  it('a failed read makes ITS facts null and lists them; the rest still compute', async () => {
    const db = fixture({}, { fail: ['pos_timesheets', 'pos_customers'] })
    const s = await mod.buildBusinessSnapshot(BID, { db: db as never, now: NOW, tz: TZ })
    expect(s.facts.labour_7d.hours).toBeNull()
    expect(s.facts.labour_7d.cost).toBeNull()
    expect(s.facts.loyalty.enrolled_members).toBeNull()
    expect(s.unknown_fields).toEqual(expect.arrayContaining(['labour_7d', 'loyalty.enrolled_members']))
    expect(s.facts.takings.today?.revenue).toBe(15.5)
  })

  it('a closed shift with no recorded pay makes labour cost unknown (no default rate)', async () => {
    const db = fixture({ pos_timesheets: [
      { business_id: BID, clock_in: '2026-12-18T20:00:00Z', clock_out: '2026-12-19T04:00:00Z', hours_worked: 7.5, total_pay_cents: null },
    ] })
    const s = await mod.buildBusinessSnapshot(BID, { db: db as never, now: NOW, tz: TZ })
    expect(s.facts.labour_7d.hours).toBe(7.5)
    expect(s.facts.labour_7d.cost).toBeNull()
    expect(s.unknown_fields).toContain('labour_7d.cost')
  })

  // REPAIR-6 P8 — this test USED to assert that a takings window holding ≥ the row cap of sales was
  // unknown. That guard was right while the revenue helpers summed one request; since FIX-ROSTER-TZ P2
  // they page through the whole window and throw rather than return a partial sum, so the guard only
  // hid exact figures. Rewritten (not deleted) to assert the new behaviour: an exact sum is SHOWN, and
  // "unknown" is reserved for a failed read.
  it('a takings window with more sales than one page is summed exactly and shown', async () => {
    const many = Array.from({ length: 1500 }, (_, i) => sale(`m${String(i).padStart(5, '0')}`, '2026-12-20T00:30:00Z', 2))
    const db = fixture({ pos_sales: many }, { rowCap: 1000 })
    const s = await mod.buildBusinessSnapshot(BID, { db: db as never, now: NOW, tz: TZ })
    expect(s.facts.takings.today).not.toBeNull()
    expect(s.facts.takings.today?.transaction_count).toBe(1500)
    expect(s.facts.takings.today?.revenue).toBe(3000)
    expect(s.unknown_fields).not.toContain('takings.today')
  })

  it('a takings window whose read fails is still unknown, never zero', async () => {
    const db = fixture({}, { fail: ['pos_sales'] })
    const s = await mod.buildBusinessSnapshot(BID, { db: db as never, now: NOW, tz: TZ })
    expect(s.facts.takings.today).toBeNull()
    expect(s.unknown_fields).toEqual(expect.arrayContaining(['takings.today', 'takings.last_28d']))
  })

  it('no active products → cost share unknown, not 0%', () => {
    expect(mod.costKnownShare(0, 0)).toBeNull()
    expect(mod.costKnownShare(4, 1)).toBe(25)
  })
})

describe('freshness', () => {
  const row = { computed_at: '2026-12-20T02:58:00Z', sales_watermark_at: '2026-12-20T02:20:00Z', schema_version: 1 }
  it('names every reason a stored row cannot be served', () => {
    expect(mod.snapshotStaleReason(null, null, TZ, NOW)).toBe('missing')
    expect(mod.snapshotStaleReason(row, '2026-12-20T02:20:00Z', TZ, NOW)).toBeNull()
    expect(mod.snapshotStaleReason(row, '2026-12-20T02:59:00Z', TZ, NOW)).toBe('newer sale')
    expect(mod.snapshotStaleReason({ ...row, computed_at: '2026-12-20T02:50:00Z' }, null, TZ, NOW)).toBe('age')
    expect(mod.snapshotStaleReason({ ...row, schema_version: 0 }, null, TZ, NOW)).toBe('schema')
    // 23:58 on the 19th vs 00:01 on the 20th, venue clock — two minutes apart, different days.
    expect(mod.snapshotStaleReason({ ...row, computed_at: '2026-12-19T12:58:00Z' }, null, TZ, new Date('2026-12-19T13:01:00Z'))).toBe('venue day changed')
  })

  it('serves the stored row when fresh, rebuilds and stores it when a newer sale exists', async () => {
    const db = fixture()
    const first = await mod.getBusinessSnapshot(BID, { db: db as never, now: NOW, tz: TZ })
    expect(first.served).toBe('missing')
    expect(db.writes.filter(w => w.table === 'aria_business_snapshots')).toHaveLength(1)

    const second = await mod.getBusinessSnapshot(BID, { db: db as never, now: new Date(NOW.getTime() + 60_000), tz: TZ })
    expect(second.served).toBe('stored')
    expect(db.writes.filter(w => w.table === 'aria_business_snapshots')).toHaveLength(1)

    db.tables.pos_sales.push(sale('s10', '2026-12-20T03:00:30Z', 4))
    const third = await mod.getBusinessSnapshot(BID, { db: db as never, now: new Date(NOW.getTime() + 90_000), tz: TZ })
    expect(third.served).toBe('newer sale')
    expect(third.snapshot.facts.takings.today?.revenue).toBe(19.5)
  })

  it('after-sale refresh is debounced and never throws', async () => {
    const db = fixture()
    expect(await mod.refreshBusinessSnapshotAfterSale(BID, { db: db as never, now: NOW, tz: TZ })).toBe('refreshed')
    expect(await mod.refreshBusinessSnapshotAfterSale(BID, { db: db as never, now: new Date(NOW.getTime() + 5_000), tz: TZ })).toBe('debounced')
    const broken = fixture({}, { fail: ['aria_business_snapshots'] })
    expect(await mod.refreshBusinessSnapshotAfterSale(BID, { db: broken as never, now: NOW, tz: TZ })).toBe('failed')
  })
})

describe('readers', () => {
  it('takingsFromSnapshot refuses a snapshot from another zone or venue day', async () => {
    const db = fixture()
    const s = await mod.buildBusinessSnapshot(BID, { db: db as never, now: NOW, tz: TZ })
    expect(mod.takingsFromSnapshot(s, 'today', TZ, '2026-12-20')?.revenue).toBe(15.5)
    expect(mod.takingsFromSnapshot(s, 'today', TZ, '2026-12-21')).toBeNull()
    expect(mod.takingsFromSnapshot(s, 'today', 'Australia/Perth', '2026-12-20')).toBeNull()
    expect(mod.takingsFromSnapshot(null, 'today', TZ, '2026-12-20')).toBeNull()
  })

  it('lifecycleFromSnapshot stamps counts_read_at with the compute time, not now', async () => {
    const db = fixture()
    const s = await mod.buildBusinessSnapshot(BID, { db: db as never, now: NOW, tz: TZ })
    const lc = mod.lifecycleFromSnapshot(s, TZ, new Date(NOW.getTime() + 120_000))
    expect(lc?.counts_read_at).toBe(NOW.toISOString())
    expect(lc?.completed_sales_total).toBe(6)
  })

  it('the week starts on the same Monday startOfWeekAEST gives (real clock)', () => {
    const today = mod.takingsWindows(TZ).today.start
    expect(mod.takingsWindows(TZ).week_to_date.start).toBe(startOfWeekAEST(TZ).toISOString().slice(0, 10))
    expect(today >= mod.takingsWindows(TZ).week_to_date.start).toBe(true)
  })
})

describe('cost share through the canonical resolver', () => {
  it('a cost read that fails inside resolveCostBatch (it swallows errors) is unknown, not 0% known', async () => {
    // resolveCostBatch reads pos_products itself and discards the error; the active-id read succeeds.
    const db = fixture()
    const realFrom = db.from.bind(db)
    let productReads = 0
    const flaky = { ...db, from: (t: string) => {
      if (t === 'pos_products' && ++productReads > 2) return makeFakeDb({}, { fail: ['pos_products'] }).from(t)
      return realFrom(t)
    } }
    // Reads 1–2 are the lifecycle count and the active-id list; the resolver's read is the one that fails.
    const s = await mod.buildBusinessSnapshot(BID, { db: flaky as never, now: NOW, tz: TZ })
    expect(s.facts.costs.known_share_pct).toBeNull()
    expect(s.unknown_fields).toContain('costs')
  })
})
