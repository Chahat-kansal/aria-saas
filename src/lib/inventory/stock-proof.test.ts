// STOCK-PROOF (M115, M124, M125) — the sums behind sales speed, reorder levels, food cost and waste, against a pretend database.
import { beforeEach, describe, expect, it, vi } from 'vitest'

type Row = Record<string, any>
const db = { t: {} as Record<string, Row[]>, fail: null as string | null, agg: [] as Row[], n: 0 }
const at = (r: Row, k: string) => k.split('.').reduce<any>((o, x) => o?.[x], r)
function from(table: string) {
  const tests: Array<(r: Row) => boolean> = [], orders: Array<[string, boolean]> = []
  let op = 'select', payload: Row[] = [], lo = 0, hi = Infinity
  const run = () => {
    if (db.fail === table || db.fail === `${table}:${op}`) return { data: null, error: { message: 'boom' } }
    const rows = (db.t[table] ??= [])
    if (op === 'insert') { const added = payload.map(p => ({ id: 'n' + ++db.n, ...p })); rows.push(...added); return { data: added, error: null } }
    let hit = rows.filter(r => tests.every(t => t(r)))
    if (op === 'update') hit.forEach(r => Object.assign(r, payload[0]))
    for (const [k, asc] of [...orders].reverse()) hit = [...hit].sort((a, b) => (at(a, k) < at(b, k) ? -1 : at(a, k) > at(b, k) ? 1 : 0) * (asc ? 1 : -1))
    return { data: hit.slice(lo, hi), error: null, count: hit.length }
  }
  const q: Row = {
    select: () => q, order: (k: string, o?: Row) => { orders.push([k, o?.ascending !== false]); return q }, limit: (n: number) => { hi = n; return q }, range: (a: number, b: number) => { lo = a; hi = b + 1; return q },
    eq: (k: string, v: unknown) => { tests.push(r => at(r, k) === v); return q }, in: (k: string, v: unknown[]) => { tests.push(r => v.includes(at(r, k))); return q },
    is: (k: string, v: unknown) => { tests.push(r => (at(r, k) ?? null) === v); return q }, not: (k: string, _o: string, v: unknown) => { tests.push(r => (at(r, k) ?? null) !== v); return q },
    gte: (k: string, v: any) => { tests.push(r => at(r, k) >= v); return q }, lte: (k: string, v: any) => { tests.push(r => at(r, k) <= v); return q }, lt: (k: string, v: any) => { tests.push(r => at(r, k) < v); return q },
    ilike: (k: string, v: string) => { tests.push(r => String(at(r, k)).startsWith(v.replace('%', ''))); return q },
    insert: (p: Row | Row[]) => { op = 'insert'; payload = [p].flat(); return q }, update: (p: Row) => { op = 'update'; payload = [p]; return q },
    maybeSingle: async () => { const r = run(); return { ...r, data: (r.data as Row[] | null)?.[0] ?? null } }, then: (ok: any, no: any) => Promise.resolve(run()).then(ok, no),
  }
  return q
}
const sb = { from, rpc: async (fn: string, a: Row) => {
  if (db.fail === fn) return { data: null, error: { message: 'boom' } }
  if (fn === 'sales_speed') return { data: db.agg, error: null }
  const row = db.t[a.p_table].find(r => r.id === a.p_id)!; row[a.p_column] = Math.max(0, row[a.p_column] + (fn === 'decrement_numeric' ? -1 : 1) * a.p_amount); return { data: row[a.p_column], error: null }
} } as any
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => from(t), rpc: (f: string, a: Row) => sb.rpc(f, a) } }))
const cost: Record<string, number | null> = {}
vi.mock('@/lib/inventory/resolve-cost', () => ({ resolveCostBatch: async () => new Map(Object.entries(cost).map(([k, v]) => [k, { cost: v, source: 'x' }])), resolveCostFor: async (_s: unknown, _b: string, id: string) => ({ cost: cost[id] ?? null }) }))
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Melbourne' }))

import { abcClass, computeVelocity, readPersistedVelocity, velocitySummary } from './velocity'
import { OWNER_PAR, computePar, computeParReadonly } from './par-levels'
import { computeAvT } from './avt'
import { logWaste, wasteGroundTruth, wasteTodaySummary } from './waste'

const B = 'b1', DAY = '2027-01-01T00:00:00+00:00', LATER = '2027-01-01T20:00:12+00:00'
beforeEach(() => { db.t = { pos_outlets: [{ id: 'o1', business_id: B, is_default: true, is_active: true, created_at: '1' }] }; db.fail = null; db.agg = []; for (const k of Object.keys(cost)) delete cost[k]; vi.stubEnv('ARIA_FRACTIONAL_STOCK', ''); vi.spyOn(console, 'error').mockImplementation(() => {}) })

const nightly = { id: 's1', business_id: B, product_id: 'juice', scored_at: DAY, period_hours: 240, units_sold_this_period: 5, units_sold_baseline_same_period: 15, abc_tier: 'A', margin_pct: 60 }
const fourHours = { ...nightly, id: 's2', scored_at: LATER, period_hours: 4, units_sold_this_period: 0, units_sold_baseline_same_period: 0, abc_tier: null }
const selling = () => {
  db.t.product_performance_scores = [nightly, fourHours]
  db.t.pos_products = [{ id: 'juice', business_id: B, name: 'Apple Juice', price: 5, track_stock: true, track_inventory: true, reorder_notes: null }]
  db.t.reorder_settings = [{ id: 'r', business_id: B, lead_time_days: 3, buffer_weeks: 1, review_cycle_days: 7, default_reorder_qty: 12, min_velocity_per_day: 0.05 }]
  db.t.product_velocity = [{ id: 'v', business_id: B, product_id: 'juice', computed_at: DAY, history_state: 'has_history', units_28d: 20, first_sale_movement_at: '2026-01-01T00:00:00Z' }]
  db.t.pos_outlet_inventory = [{ id: 'i', business_id: B, outlet_id: 'o1', product_id: 'juice', items_on_hand: 4, last_counted_at: '2026-12-20T00:00:00Z' }]
}

describe('how fast things sell', () => {
  it('the four-hour reading that came later does not make everything dead', async () => {
    selling(); const s = await velocitySummary(sb, B)
    expect(s.dead_stock).toEqual([]); expect(s.top_movers[0]).toMatchObject({ name: 'Apple Juice', units_per_day: 2, abc_tier: 'A' })
    expect((await readPersistedVelocity(sb, B))!.window.days).toBe(10)
  })
  it('reorder levels come from the nightly reading, not from four quiet hours', async () => {
    selling(); const r = await computePar(sb, B)
    expect(r.rows[0].below_reorder).toBe(true); expect(db.t.pos_products[0].reorder_point).toBeGreaterThan(0)
  })
  it('a level the owner typed is still there in the morning', async () => {
    selling(); Object.assign(db.t.pos_products[0], { reorder_notes: OWNER_PAR, reorder_point: 6, target_stock: 30, reorder_qty: 10 })
    const r = await computePar(sb, B)
    expect(db.t.pos_products[0]).toMatchObject({ reorder_point: 6, target_stock: 30, reorder_qty: 10, reorder_notes: OWNER_PAR }); expect(r.rows[0]).toMatchObject({ reorder_point: 6, below_reorder: true, suggested_qty: 26 })
  })
  it('not being able to look is an error, and no level is written', async () => {
    selling(); db.fail = 'product_performance_scores'; db.t.pos_products[0].reorder_point = 9
    await expect(computePar(sb, B)).rejects.toThrow('could not be read'); await expect(velocitySummary(sb, B)).rejects.toThrow(); expect(db.t.pos_products[0].reorder_point).toBe(9)
    db.fail = 'sales_speed'; await expect(computeVelocity(sb, B)).rejects.toThrow('could not be added up')
  })
  it('the one best seller is an A, however much of the sales it is', async () => {
    const line = (product_id: string, revenue: number) => ({ product_id, product_name: product_id, units: 10, this_half: 5, base_half: 5, revenue, first_sale: '2026-12-01T00:00:00Z', added: null, win_start: '2026-12-01T00:00:00Z', win_end: '2026-12-10T00:00:00Z' })
    db.agg = [line('coffee', 970), line('tea', 20), line('gum', 10)]; db.t.pos_products = [{ id: 'coffee', name: 'Coffee', price: 5 }]; cost.coffee = 2
    const v = await computeVelocity(sb, B), tier = (id: string) => v.rows.find(r => r.product_id === id)!
    expect(['coffee', 'tea', 'gum'].map(i => tier(i).abc_tier)).toEqual(['A', 'C', 'C']); expect(tier('coffee')).toMatchObject({ units_per_day: 1, margin_pct: 60 }); expect(tier('tea').margin_pct).toBeNull()
    expect([0, 0.79, 0.8, 0.949, 0.95].map(abcClass)).toEqual(['A', 'A', 'B', 'B', 'C'])
  })
  // SALES-SPEED
  const WS = '2026-11-01T00:00:00Z', WE = '2026-12-27T00:00:00Z'
  const sold = (product_id: string, units: number, this_half: number, first_sale: string | null, added = '2026-01-01T00:00:00Z') => ({ product_id, product_name: product_id, units, this_half, base_half: units - this_half, revenue: units * 5, first_sale, added, win_start: WS, win_end: WE })
  it('measured over eight weeks: what stopped is dead, what never sold is listed, what is new is neither', async () => {
    db.agg = [sold('steady', 56, 28, '2026-02-01T00:00:00Z'), sold('stopped', 0, 0, '2026-02-01T00:00:00Z'), sold('never', 0, 0, null), sold('fresh', 0, 0, null, '2026-12-20T00:00:00Z'), sold('launched', 14, 14, '2026-12-14T00:00:00Z'), sold('today', 10, 10, '2026-12-27T00:00:00Z')]
    const v = await computeVelocity(sb, B), row = (id: string) => v.rows.find(r => r.product_id === id)
    expect(v.window).toEqual({ start: '2026-11-01', end: '2026-12-27', days: 56 })
    expect(row('steady')).toMatchObject({ units_per_day: 1, velocity_vs_avg: 1, days: 56 }); expect(row('stopped')!.abc_tier).toBe('dead'); expect(row('never')!.abc_tier).toBe('dead'); expect(row('fresh')).toBeUndefined()
    expect(row('launched')).toMatchObject({ units_per_day: 1, days: 14, velocity_vs_avg: null }); expect(row('today')).toMatchObject({ units_per_day: 1.43, days: 7 })
  })
  it('two against one is not a trend', async () => {
    db.agg = [sold('slow', 3, 2, '2026-02-01T00:00:00Z')]; expect((await computeVelocity(sb, B)).rows[0].velocity_vs_avg).toBeNull()
  })
  const stopped = (items_on_hand: number) => { selling(); db.t.product_performance_scores = [{ ...nightly, period_hours: 1344, units_sold_this_period: 0, units_sold_baseline_same_period: 0, abc_tier: 'dead' }]; Object.assign(db.t.pos_products[0], { reorder_point: 8, target_stock: 20, reorder_qty: 12 }); db.t.pos_outlet_inventory[0].items_on_hand = items_on_hand }
  it('what ran out keeps its level and stays on the reorder list; Aria does not call it dead', async () => {
    stopped(0); const r = await computePar(sb, B)
    expect(r.rows[0]).toMatchObject({ below_reorder: true, suggested_qty: 20, review: false }); expect(db.t.pos_products[0].reorder_point).toBe(8)
    expect((await computeParReadonly(sb, B)).rows[0]).toMatchObject({ below_reorder: true, suggested_qty: 20 })
    const s = await velocitySummary(sb, B); expect([s.dead_stock, s.ran_out, s.top_movers]).toEqual([[], [{ name: 'Apple Juice' }], []])
  })
  it('what sits on the shelf unsold is dead and is not reordered', async () => {
    stopped(5); expect((await computePar(sb, B)).rows[0]).toMatchObject({ below_reorder: false, review: true }); expect(db.t.pos_products[0].reorder_point).toBe(0)
    expect((await velocitySummary(sb, B)).dead_stock).toEqual([{ name: 'Apple Juice' }])
  })
})

describe('food cost: what should have been used against what was', () => {
  const sale = (product_id: string, quantity: number, line_total: number, o: Row = {}) => ({ id: 'l' + ++db.n, product_id, quantity, returned_quantity: 0, line_total, ...o, pos_sales: { business_id: B, status: 'completed', created_at: '2027-01-01', outlet_id: null, ...o.pos_sales } })
  const used = (adjustment_qty: number, outlet_id: string | null = 'o1') => ({ id: 'u' + ++db.n, business_id: B, product_id: 'milk', reason: 'recipe_depletion:sale', created_at: '2027-01-01', adjustment_qty, outlet_id })
  const line = (recipe_id: string, quantity: number, o: Row = {}) => ({ id: 'g' + ++db.n, recipe_id, product_id: 'milk', ingredient_name: 'Milk', quantity, unit: 'ml', cost_cents: null, cost_per_unit: 0.002, wastage_pct: 0, ...o })
  const recipe = (id: string, o: Row = {}) => ({ id, name: id, business_id: B, product_id: id + '-p', linked_product_id: null, serves: 1, is_active: true, deleted_at: null, ...o })
  const run = () => computeAvT(sb, B, 'o1', '2026-12-31', '2027-01-02', 'today')
  const two = () => { db.t.recipes = [recipe('latte'), recipe('mocha')]; db.t.recipe_ingredients = [line('latte', 200), line('mocha', 100)]; db.t.pos_sale_items = [sale('latte-p', 10, 50), sale('mocha-p', 10, 60)]; db.t.pos_products = [] }

  it('milk used by two drinks exactly to the recipe is not over-poured by either', async () => {
    two(); db.t.pos_stock_adjustments = [used(-2000), used(-1000)]
    const r = await run()
    expect(r.product_results.map(p => p.gap_dollars)).toEqual([0, 0]); expect(r.total_gap_dollars).toBe(0)
    expect(r.product_results.map(p => p.ingredients[0].actual_qty)).toEqual([2000, 1000]); expect(r.product_results[0]).toMatchObject({ theoretical_cost_dollars: 4, food_cost_pct: 8 })
  })
  it('real over-use is counted once: $1.20 of extra milk is $1.20 in total', async () => {
    two(); db.t.pos_stock_adjustments = [used(-3600)]; expect((await run()).total_gap_dollars).toBe(-1.2)
  })
  it('a recipe that makes four is divided by four, and a return takes its money with it', async () => {
    db.t.recipes = [recipe('cake', { serves: 4 })]; db.t.recipe_ingredients = [line('cake', 1000)]; db.t.pos_sale_items = [sale('cake-p', 4, 40, { returned_quantity: 2 })]; db.t.pos_stock_adjustments = [used(-500)]
    expect((await run()).product_results[0]).toMatchObject({ units_sold: 2, revenue_dollars: 20, gap_dollars: 0 })
  })
  it('another shop\'s sales are not set against this shop\'s milk', async () => {
    db.t.recipes = [recipe('latte')]; db.t.recipe_ingredients = [line('latte', 200)]; db.t.pos_stock_adjustments = [used(-200), used(-900, 'o2')]
    db.t.pos_sale_items = [sale('latte-p', 1, 5), sale('latte-p', 9, 45, { pos_sales: { outlet_id: 'o2' } })]
    expect((await run()).product_results[0]).toMatchObject({ units_sold: 1, gap_dollars: 0 })
  })
  it('with fractional stock on, 200 ml of the recipe is 0.2 L of the shelf, and a cost per ml is a cost per litre', async () => {
    vi.stubEnv('ARIA_FRACTIONAL_STOCK', 'on'); db.t.recipes = [recipe('latte')]; db.t.recipe_ingredients = [line('latte', 200)]; db.t.pos_sale_items = [sale('latte-p', 10, 50)]; db.t.pos_products = [{ id: 'milk', business_id: B, name: 'Milk', unit: 'L' }]; db.t.pos_stock_adjustments = [used(-2.5)]
    const i = (await run()).product_results[0].ingredients[0]; expect(i).toMatchObject({ unit: 'L', theoretical_qty: 2, actual_qty: 2.5, gap_dollars: -1 }); expect(i.unit_cost_dollars).toBeCloseTo(2)
    db.t.pos_products[0].unit = 'kg'; const p = (await run()).product_results[0]
    expect(p).toMatchObject({ gap_dollars: null, thin_data: true }); expect(p.ingredients[0].not_comparable).toContain('without guessing')
  })
  it.each(['recipes', 'pos_sale_items', 'recipe_ingredients', 'pos_stock_adjustments', 'pos_waste_log'])('%s that cannot be read is an error, not a finding', async t => {
    two(); db.t.pos_stock_adjustments = [used(-3000)]; db.fail = t; await expect(run()).rejects.toThrow('could not be read')
  })
})

describe('waste', () => {
  const stock = () => { db.t.pos_outlet_inventory = [{ id: 'i', business_id: B, outlet_id: 'o1', product_id: 'milk', items_on_hand: 10 }] }
  const bin = (o: Row = {}) => logWaste(sb, { businessId: B, productId: 'milk', productName: 'Milk', quantity: 2, reason: 'spoilage', staffId: null, staffName: 'Maya', ...o })
  it('takes stock down once, with its cost; the same tap twice is one loss', async () => {
    stock(); cost.milk = 1.5; expect(await bin()).toMatchObject({ cost_cents: 300, on_hand_before: 10, new_on_hand: 8 })
    expect((await bin()).idempotent).toBe(true); expect(db.t.pos_outlet_inventory[0].items_on_hand).toBe(8); expect(db.t.pos_waste_log).toHaveLength(1)
  })
  it('a loss that was not written down does not take stock down', async () => {
    stock(); db.fail = 'pos_waste_log:insert'; await expect(bin()).rejects.toThrow('not saved'); expect(db.t.pos_outlet_inventory[0].items_on_hand).toBe(10)
  })
  it('today adds up every loss, lists 100, and says how many have no cost', async () => {
    const now = new Date().toISOString(); db.t.pos_waste_log = Array.from({ length: 130 }, (_, i) => ({ id: String(i).padStart(3, '0'), business_id: B, product_name: 'Milk', quantity: 1, recorded_at: now, cost_cents: i < 120 ? 100 : null, reason: 'expired' }))
    const t = await wasteTodaySummary(sb, B, null); expect(t).toMatchObject({ total_cost_cents: 12000, count: 130, uncosted: 10 }); expect(t.items).toHaveLength(100)
    expect(await wasteGroundTruth(sb, B)).toMatchObject({ waste_7d_dollars: 120, waste_7d_uncosted: 10, top_waste_item: 'Milk', dominant_reason: 'expired' })
  })
  it('waste that cannot be read is not $0 of waste', async () => {
    db.fail = 'pos_waste_log'; await expect(wasteGroundTruth(sb, B)).rejects.toThrow(); await expect(wasteTodaySummary(sb, B, null)).rejects.toThrow()
  })
})

