import { describe, it, expect, vi, beforeEach } from 'vitest'

// M20 EXECUTOR-FIX — every action names its targets or refuses.
//
// Two layers are tested here:
//   1. the pure rules in ./action-targets.ts, and
//   2. the real executeAction() against a fake database that returns, like PostgREST does, BOTH the
//      fetched rows (capped by .limit) AND the exact count of rows the filter matched.
//
// MUTATION CHECKS (each was run; see docs/aria/RUN-M20.md):
//   a. delete the `checkTargets` refusal in action-executor.ts  → "adjust_stock with no product named" goes red
//      (the executor adjusts ten products, exactly the measured defect).
//   b. make massBlock use the fetched length instead of matchedCount → "matches more than can be changed" goes red.
//   c. drop `a.unfiltered && !a.confirmed` from massDecision → the three "no filter" tests go red.

type Row = Record<string, unknown>
const h = vi.hoisted(() => ({
  db: { products: [] as Record<string, unknown>[], matched: null as number | null },
  writes: [] as { table: string; op: string; payload: unknown }[],
  stock: { adjust: vi.fn(), set: vi.fn() },
}))

function chain(table: string) {
  const st = { op: 'select', limit: Infinity }
  const respond = () => {
    if (st.op !== 'select') return { data: { id: 'row-1' }, error: null }
    if (table === 'pos_products') {
      const rows = h.db.products.slice(0, st.limit)
      return { data: rows, error: null, count: h.db.matched ?? h.db.products.length }
    }
    if (table === 'pos_outlet_inventory') return { data: { items_on_hand: 5 }, error: null }
    return { data: null, error: null }
  }
  const c: Record<string, unknown> = new Proxy({}, {
    get(_t, prop: string) {
      if (prop === 'then') return (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) => Promise.resolve(respond()).then(res, rej)
      return (...args: unknown[]) => {
        if (prop === 'update' || prop === 'insert' || prop === 'upsert' || prop === 'delete') {
          st.op = prop
          h.writes.push({ table, op: prop, payload: args[0] })
        }
        if (prop === 'limit') st.limit = Number(args[0])
        return c
      }
    },
  })
  return c
}

vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => chain(t) } }))
vi.mock('@/lib/inventory/outlet-stock', () => ({
  resolveOutletId: vi.fn(async () => 'outlet-1'),
  adjustOutletStock: (...a: unknown[]) => { h.stock.adjust(...a); return Promise.resolve(10) },
  setOutletStock: (...a: unknown[]) => { h.stock.set(...a); return Promise.resolve({ previous: 5, new: 10 }) },
}))
vi.mock('@/lib/aria/hypothesis/outcome-learning', () => ({ onActionExecuted: vi.fn(async () => undefined) }))

import { checkTargets, massDecision, validateActionPayload, TARGET_ROW_LIMIT, STOCK_MATCH_LIMIT } from './action-targets'
import { executeAction, runAction } from './action-executor'

const BIZ = '00000000-0000-4000-a000-000000000001'
const products = (n: number): Row[] => Array.from({ length: n }, (_, i) => ({
  id: 'p' + i, name: 'Product ' + i, price: 5, cost_price: 2, stock_quantity: 5,
}))
const act = (type: string, payload: Row) => ({
  type, payload, title: 't', description: 'd', preview: [], affected_count: 0,
  estimated_impact: '', reversible: true, risk: 'low', requires_confirmation: true,
}) as never
const productWrites = () => h.writes.filter(w => w.table === 'pos_products' && w.op === 'update')

beforeEach(() => {
  h.db.products = []; h.db.matched = null; h.writes.length = 0
  h.stock.adjust.mockClear(); h.stock.set.mockClear()
})

describe('checkTargets — does the payload say which rows?', () => {
  it('adjust_stock must name a product', () => {
    expect(checkTargets('adjust_stock', {}).ok).toBe(false)
    expect(checkTargets('adjust_stock', { product_name: '  ' }).ok).toBe(false)
    expect(checkTargets('adjust_stock', { product_name: 'Oat milk' })).toEqual({ ok: true, unfiltered: false })
    expect(checkTargets('adjust_stock', { product_id: 'abc' })).toEqual({ ok: true, unfiltered: false })
  })
  it('the bulk actions are flagged unfiltered when nothing narrows them', () => {
    for (const t of ['bulk_price_update', 'mark_products', 'set_low_stock_threshold']) {
      expect(checkTargets(t, {}), t).toEqual({ ok: true, unfiltered: true })
      expect(checkTargets(t, { category: 'Coffee' }), t).toEqual({ ok: true, unfiltered: false })
      expect(checkTargets(t, { brand: 'Acme' }), t).toEqual({ ok: true, unfiltered: false })
    }
    expect(checkTargets('bulk_price_update', { lines: [{ product_id: 'a', to: 4 }] })).toEqual({ ok: true, unfiltered: false })
    expect(checkTargets('mark_products', { product_ids: ['a'] })).toEqual({ ok: true, unfiltered: false })
  })
  it('leaves every other action type alone', () => {
    expect(checkTargets('create_promotion', {})).toEqual({ ok: true, unfiltered: false })
  })
})

describe('massDecision — decided on the true match count', () => {
  const base = { limit: TARGET_ROW_LIMIT, threshold: 20, unfiltered: false, confirmed: false }
  it('proceeds for a small, filtered change', () => {
    expect(massDecision({ ...base, matched: 5 })).toEqual({ action: 'proceed' })
    expect(massDecision({ ...base, matched: 20 })).toEqual({ action: 'proceed' })
  })
  it('asks to confirm above the threshold, and proceeds once confirmed', () => {
    expect(massDecision({ ...base, matched: 21 }).action).toBe('confirm')
    expect(massDecision({ ...base, matched: 21, confirmed: true })).toEqual({ action: 'proceed' })
  })
  it('asks to confirm ANY unfiltered change, even a small one', () => {
    const d = massDecision({ ...base, matched: 3, unfiltered: true })
    expect(d.action).toBe('confirm')
    expect(d.action === 'confirm' && d.error).toContain('ALL 3 products')
    expect(massDecision({ ...base, matched: 3, unfiltered: true, confirmed: true })).toEqual({ action: 'proceed' })
  })
  it('refuses a match larger than one action can change — even when confirmed', () => {
    const d = massDecision({ ...base, matched: 800, confirmed: true })
    expect(d.action).toBe('refuse')
    expect(d.action === 'refuse' && d.error).toContain('800')
  })
})

describe('validateActionPayload — a payload that cannot mean anything is refused', () => {
  it('accepts what the planner is told to send', () => {
    expect(validateActionPayload('adjust_stock', { product_name: 'x', adjust_type: 'add', quantity: 5 })).toBeNull()
    expect(validateActionPayload('adjust_stock', { product_name: 'x', adjust_type: 'set', quantity: '12' })).toBeNull()
    expect(validateActionPayload('set_low_stock_threshold', { category: 'c', threshold: 3 })).toBeNull()
    expect(validateActionPayload('mark_products', { category: 'c', field: 'is_active', value: false })).toBeNull()
    expect(validateActionPayload('bulk_price_update', { category: 'c', price_change_type: 'increase_pct', price_change_value: 5 })).toBeNull()
    expect(validateActionPayload('bulk_price_update', { lines: [{ product_id: 'a', to: 4.6 }] })).toBeNull()
  })
  it('refuses an unknown stock mode (it used to subtract)', () => {
    expect(validateActionPayload('adjust_stock', { product_name: 'x', adjust_type: 'increase', quantity: 5 })).toContain('adjust_type')
  })
  it('refuses an absent or non-numeric quantity / threshold (it used to write 0 or NaN)', () => {
    expect(validateActionPayload('adjust_stock', { product_name: 'x', adjust_type: 'add' })).toContain('quantity')
    expect(validateActionPayload('set_low_stock_threshold', { category: 'c' })).toContain('threshold')
    expect(validateActionPayload('set_low_stock_threshold', { category: 'c', threshold: null })).toContain('threshold')
    expect(validateActionPayload('set_low_stock_threshold', { category: 'c', threshold: 'lots' })).toContain('threshold')
  })
  it('refuses a price change with no change in it (it used to report success)', () => {
    expect(validateActionPayload('bulk_price_update', { category: 'c' })).not.toBeNull()
    expect(validateActionPayload('bulk_price_update', { category: 'c', price_change_type: 'double', price_change_value: 2 })).not.toBeNull()
  })
  it('does not touch other action types', () => {
    expect(validateActionPayload('create_promotion', {})).toBeNull()
  })
})

// FIX-SWEEP-A P5 — bulk_price_update is propose-only and executeAction now refuses it outright, so the
// bulk-price backstop cases below call the runner behind the chokepoint (`runAction`) directly. They
// still prove the same thing about the bulk-price mass/target logic, which no live path reaches today.
describe('executeAction — the executor refuses to act on rows nobody named', () => {
  it('adjust_stock with no product named changes nothing (it used to adjust the first ten)', async () => {
    h.db.products = products(40)
    const r = await executeAction(act('adjust_stock', { adjust_type: 'add', quantity: 5 }), BIZ, 'user-1')
    expect(r.ok).toBe(false)
    expect(r.error).toContain('No product was named')
    expect(h.stock.adjust).not.toHaveBeenCalled()
    expect(productWrites()).toEqual([])
  })

  it('adjust_stock on one named product still works', async () => {
    h.db.products = products(1)
    const r = await executeAction(act('adjust_stock', { product_name: 'Product 0', adjust_type: 'add', quantity: 5 }), BIZ, 'user-1')
    expect(r.ok).toBe(true)
    expect(r.affected_count).toBe(1)
    expect(h.stock.adjust).toHaveBeenCalledTimes(1)
  })

  it('adjust_stock refuses a name matching more products than it fetches', async () => {
    h.db.products = products(STOCK_MATCH_LIMIT); h.db.matched = 14
    const r = await executeAction(act('adjust_stock', { product_name: 'milk', adjust_type: 'add', quantity: 5 }), BIZ, 'user-1')
    expect(r.ok).toBe(false)
    expect(r.error).toContain('matches 14 products')
    expect(h.stock.adjust).not.toHaveBeenCalled()
  })

  it('a bulk price change with no filter asks to confirm, even for 5 products', async () => {
    h.db.products = products(5)
    const r = await runAction(act('bulk_price_update', { price_change_type: 'increase_pct', price_change_value: 5 }), BIZ, 'user-1')
    expect(r.ok).toBe(false)
    expect(r.requires_mass_confirm).toBe(true)
    expect(r.affected_preview).toBe(5)
    expect(r.error).toContain('ALL 5 products')
    expect(productWrites()).toEqual([])
  })

  it('…and runs once the owner has confirmed', async () => {
    h.db.products = products(5)
    const r = await runAction(act('bulk_price_update', { price_change_type: 'increase_pct', price_change_value: 5, confirm_mass: true }), BIZ, 'user-1')
    expect(r.ok).toBe(true)
    expect(r.affected_count).toBe(5)
    expect(productWrites().length).toBe(5)
  })

  it('a small FILTERED bulk change runs without a confirm, as before', async () => {
    h.db.products = products(5)
    const r = await runAction(act('bulk_price_update', { category: 'Coffee', price_change_type: 'increase_pct', price_change_value: 5 }), BIZ, 'user-1')
    expect(r.ok).toBe(true)
    expect(productWrites().length).toBe(5)
  })

  it('a filtered change above the threshold still asks to confirm, with the true count', async () => {
    h.db.products = products(30)
    const r = await runAction(act('bulk_price_update', { category: 'Coffee', price_change_type: 'increase_pct', price_change_value: 5 }), BIZ, 'user-1')
    expect(r.requires_mass_confirm).toBe(true)
    expect(r.affected_preview).toBe(30)
    expect(productWrites()).toEqual([])
  })

  it('a filter that matches more than can be changed is refused, not half-applied', async () => {
    h.db.products = products(TARGET_ROW_LIMIT); h.db.matched = 800
    const r = await runAction(act('bulk_price_update', { category: 'Coffee', price_change_type: 'increase_pct', price_change_value: 5, confirm_mass: true }), BIZ, 'user-1')
    expect(r.ok).toBe(false)
    expect(r.requires_mass_confirm).toBeUndefined()
    expect(r.error).toContain('800')
    expect(productWrites()).toEqual([])
  })

  it('mark_products and set_low_stock_threshold with no filter ask to confirm', async () => {
    h.db.products = products(3)
    const a = await executeAction(act('mark_products', { field: 'is_active', value: false }), BIZ, 'user-1')
    expect(a.requires_mass_confirm).toBe(true)
    const b = await executeAction(act('set_low_stock_threshold', { threshold: 4 }), BIZ, 'user-1')
    expect(b.requires_mass_confirm).toBe(true)
    expect(productWrites()).toEqual([])
  })

  it('set_low_stock_threshold with no threshold changes nothing (it used to write NaN)', async () => {
    h.db.products = products(3)
    const r = await executeAction(act('set_low_stock_threshold', { category: 'Coffee' }), BIZ, 'user-1')
    expect(r.ok).toBe(false)
    expect(r.error).toContain('threshold')
    expect(productWrites()).toEqual([])
  })
})

// FIX-ROSTER-TZ P4 — a promotion staged "from today" starts on the VENUE's date. At 07:00 AEDT Monday
// 21 Dec 2026 the UTC date is still Sunday 20 Dec; the row used to say starts_at 2026-12-20 ("yesterday").
// (resolveBusinessTimezone reads businesses.timezone through this fake → null → its Melbourne fallback.)
describe('create_promotion — default start date is the venue\'s today', () => {
  it('07:00 Melbourne Monday → starts_at 2026-12-21, not the UTC date 2026-12-20', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-20T20:00:00Z'), toFake: ['Date'] })
    try {
      await executeAction(act('create_promotion', { name: 'Morning 10% off', promotion_type: 'percentage', discount_amount: 10 }), BIZ, 'user-1')
    } finally { vi.useRealTimers() }
    const ins = h.writes.find(w => w.table === 'pos_promotions' && w.op === 'insert')
    expect(ins, 'a promotion insert was attempted').toBeTruthy()
    expect((ins!.payload as Row).starts_at).toBe('2026-12-21')
  })
})
