/**
 * INV-STOCK-BASELINE and M127 — stock nobody has counted is a guess, and one count is shared by every screen. Real engine, a database that
 * remembers. MUTATION CHECKS: docs/aria/RUN-MS-STOCKBOOK.md.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { memoryDb, type MemoryDb } from '@/lib/aria/test-fakes/memory-db'
const h = vi.hoisted(() => ({ db: null as unknown as MemoryDb }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => h.db.client.from(t), rpc: (f: string, a: Record<string, unknown>) => h.db.client.rpc(f, a) } }))
import { countBaseline, countedOrNone } from './count-baseline'
import { countStocktakeLine, isShrinkage, openCount, openStocktake, submitStocktake } from './stocktake'
import { computeParReadonly, reorderSummary } from './par-levels'
import { reorderSuggestions } from './buying'
import { doneWords, mergeStocktakeItems } from './stocktake-page'

const sb = { from: (t: string) => h.db.client.from(t), rpc: (f: string, a: Record<string, unknown>) => h.db.client.rpc(f, a) } as never
type Row = Record<string, unknown>
const T = (t: string) => (h.db.tables[t] ??= []) as Row[], B = 'b1', OWNER = '99999999-9999-4999-8999-999999999999', SAM = '88888888-8888-4888-8888-888888888888'
const inv = (id: string) => T('pos_outlet_inventory').find(r => r.product_id === id)!, prod = (id: string) => T('pos_products').find(r => r.id === id)!
/** memory-db does not follow joins; the two readers that join get the joined columns on the row. */
const joined = () => T('pos_stock_take_items').forEach(l => { const s = T('pos_stock_takes').find(x => x.id === l.stock_take_id)!; l['pos_stock_takes.business_id'] = s.business_id; l['pos_stock_takes.outlet_id'] = s.outlet_id })
const count = async (who: 'owner' | 'staff', n: Record<string, number>, by = who === 'owner' ? OWNER : SAM) => {
  const s = (await openStocktake(sb, B, 'o1', 'full', by))!
  for (const [id, q] of Object.entries(n)) await countStocktakeLine(sb, B, s.id, id, q, by)
  joined(); return s.id
}

beforeEach(() => {
  const item = (id: string, o: Row = {}) => ({ id, business_id: B, name: id, is_active: true, deleted_at: null, track_stock: true, track_inventory: true, stock_quantity: 3, reorder_point: 6, target_stock: 20, reorder_qty: 10, reorder_notes: null, ...o })
  const row = (product_id: string, last_counted_at: string | null, items_on_hand = 3) => ({ id: 'i-' + product_id, business_id: B, outlet_id: 'o1', product_id, items_on_hand, last_counted_at })
  const sells = (product_id: string) => ({ id: 's' + product_id, business_id: B, product_id, scored_at: '2027-01-01', period_hours: 240, units_sold_this_period: 10, units_sold_baseline_same_period: 10, abc_tier: 'A' })
  h.db = memoryDb({
    pos_outlets: [{ id: 'o1', business_id: B, is_default: true, is_active: true }],
    pos_products: [item('gin'), item('rum'), item('tea', { track_stock: false })],
    pos_outlet_inventory: [row('gin', '2026-12-01T00:00:00Z'), row('rum', null)],
    product_performance_scores: [sells('gin'), sells('rum')],
    product_velocity: ['gin', 'rum'].map(p => ({ id: 'v' + p, business_id: B, product_id: p, computed_at: '2027-01-01', history_state: 'has_history', units_28d: 50, first_sale_movement_at: '2026-01-01T00:00:00Z' })),
    reorder_settings: [{ id: 'r', business_id: B, lead_time_days: 3, buffer_weeks: 1, review_cycle_days: 7, default_reorder_qty: 12, min_velocity_per_day: 0.05 }],
    pos_staff: [{ id: SAM, business_id: B, name: 'Sam' }], pos_stock_takes: [], pos_stock_take_items: [], inventory_review_queue: [], pos_stock_adjustments: [], pos_suppliers: [],
  })
  const add = (a: Row, t: Record<string, Row[]>, by: number) => { const r = t[String(a.p_table)].find(x => x.id === a.p_id)!, c = String(a.p_column); return (r[c] = Math.max(0, Number(r[c]) + by)) }
  h.db.rpc.decrement_numeric = (a, t) => add(a, t, -Number(a.p_amount)); h.db.rpc.increment_numeric = (a, t) => add(a, t, Number(a.p_amount))
  h.db.rpc.set_numeric = (a, t) => { const r = t[String(a.p_table)].find(x => x.id === a.p_id)!; return (r[String(a.p_column)] = a.p_value) }
})

describe('stock nobody has ever counted is a guess', () => {
  it('says how far the first count is, and leaves out things that are not stock', async () => {
    expect(await countBaseline(sb, B, 'o1')).toEqual({ outlet_id: 'o1', total: 2, counted: 1, never: [{ id: 'rum', name: 'rum' }] })
  })
  it('the same low figure is an order when it was counted, and "count this first" when it was not', async () => {
    const r = await computeParReadonly(sb, B), gin = r.rows.find(x => x.product_id === 'gin')!, rum = r.rows.find(x => x.product_id === 'rum')!
    expect(gin).toMatchObject({ counted: true, below_reorder: true, suggested_qty: 17, count_first: false })
    expect(rum).toMatchObject({ counted: false, below_reorder: false, suggested_qty: 0, count_first: true, cover_confidence: 'low' }); expect(rum.confidence_note).toContain('never counted')
    expect(r).toMatchObject({ below_count: 1, never_counted: 1, count_first: 1 })
  })
  it('a draft order never has it on, and Aria is told why', async () => {
    const s = await reorderSuggestions(sb, B, 'o1')
    expect(s.groups.flatMap(g => g.items.map(i => i.product_id))).toEqual(['gin']); expect(s.count_first).toEqual([{ product_id: 'rum', name: 'rum', on_hand: 3 }])
    const a = await reorderSummary(sb, B); expect(a.top.map(t => t.name)).toEqual(['gin']); expect(a.count_first).toEqual(['rum']); expect(a.note).toContain('never counted')
  })
  it('once counted it is ordinary stock, and the order list has it', async () => {
    await submitStocktake(sb, B, await count('owner', { rum: 2 }), OWNER, 'Owner', 'owner')
    expect((await reorderSuggestions(sb, B, 'o1')).groups.flatMap(g => g.items.map(i => i.product_id)).sort()).toEqual(['gin', 'rum'])
  })
  it('when it cannot look, nothing is taken as counted and no order is made up', async () => {
    h.db.failNext['pos_outlet_inventory.select'] = 'down'; expect((await countedOrNone(sb, B)).size).toBe(0)
    h.db.failNext['pos_outlet_inventory.select'] = 'down'; await expect(computeParReadonly(sb, B)).rejects.toThrow('stock could not be read')
  })
})

describe('the first count is a starting point, not a loss', () => {
  it('is marked so on the stock record and on what waits for the owner; the next count is not', async () => {
    inv('rum').items_on_hand = 50
    const r = await submitStocktake(sb, B, await count('owner', { rum: 48 }), OWNER, 'Owner', 'owner'); expect(r).toMatchObject({ committed: 1, first_counts: 1 })
    expect(isShrinkage(T('pos_stock_adjustments')[0].reason as string)).toBe(false)
    const again = await submitStocktake(sb, B, await count('staff', { rum: 47 }), SAM, 'Sam', 'staff'); expect(again).toMatchObject({ reviews_raised: 1, first_counts: 0 })
    expect((T('inventory_review_queue')[0].evidence as Row).first_count).toBe(false)
  })
  it('what is stock gone missing, and what is not', () => {
    expect(['waste', 'transfer_out', 'recall_disposal', 'recipe_depletion:sale', 'stocktake_commit:x:first_count'].map(isShrinkage)).toEqual([false, false, false, false, false])
    expect(['stocktake_commit:x', 'damaged', 'theft', null].map(isShrinkage)).toEqual([true, true, true, true])
  })
  it('the till can sell what was counted: its own figure follows', async () => {
    prod('rum').stock_quantity = 0; inv('rum').items_on_hand = 50; await submitStocktake(sb, B, await count('owner', { rum: 52 }), OWNER, 'Owner', 'owner')
    expect([inv('rum').items_on_hand, prod('rum').stock_quantity]).toEqual([52, 52])
  })
})

describe('one count, whichever screen', () => {
  it('begun on a phone, seen at the till with names, finished there: one count', async () => {
    const id = await count('staff', { gin: 3 })
    expect(await openCount(sb, B, 'o1', OWNER)).toMatchObject({ id, counted: 1, started_by: 'Sam', people: ['Sam'] })
    const same = await count('owner', { rum: 2 }); expect(same).toBe(id)
    expect((await openCount(sb, B, 'o1', OWNER))!.people).toEqual(['Sam', 'You'])
    expect(await submitStocktake(sb, B, id, OWNER, 'Owner', 'owner')).toMatchObject({ lines_counted: 2 })
    expect(T('pos_stock_takes')).toHaveLength(1); expect(await openCount(sb, B, 'o1', OWNER)).toBeNull()
    expect(await submitStocktake(sb, B, id, SAM, 'Sam', 'staff')).toBeNull() // the phone presses Finish a moment later: nothing twice
  })
  it('a difference the phone found still waits for the owner, even when the owner presses Finish', async () => {
    inv('gin').items_on_hand = inv('rum').items_on_hand = 50
    const id = await count('staff', { gin: 49 }); await count('owner', { rum: 49 })
    expect(await submitStocktake(sb, B, id, OWNER, 'Owner', 'owner')).toMatchObject({ committed: 1, reviews_raised: 1 })
    expect([inv('gin').items_on_hand, inv('rum').items_on_hand]).toEqual([50, 49])
  })
  it('the list says who counted what, and what was never counted', () => {
    const line = { product_id: 'gin', product_name: 'gin', expected_qty: 3, counted_qty: 3, variance_qty: 0, variance_cents: 0, counted_by: SAM, counted_at: 'x' }
    const l = mergeStocktakeItems([line], [{ id: 'gin', name: 'gin' }, { id: 'rum', name: 'rum' }], new Map([['rum', 4]]), { names: new Map([[SAM, 'Sam']]), counted: new Set(['gin']) })
    expect(l.map(i => [i.id, i.counted_by, i.never_counted])).toEqual([['gin', 'Sam', false], ['rum', null, true]])
    expect(mergeStocktakeItems([line], [], new Map(), { names: new Map(), counted: new Set(['gin']), before: new Set() })[0].first_count).toBe(true)
  })
  it('says what finishing did', () => {
    expect(doneWords({ counted: 1, variances: 0 })).toBe('The count is finished. 1 product counted. Everything matched the record.')
    expect(doneWords({ counted: 9, variances: 3, applied: 1, reviews_raised: 2, first_counts: 2 })).toContain('2 differences waiting for you to approve')
  })
})
