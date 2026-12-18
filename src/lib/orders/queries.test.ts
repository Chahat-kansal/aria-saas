import { describe, it, expect, beforeEach } from 'vitest'
import { state, reset, fakeDb, writesTo } from '@/app/api/pos/lr5-fake-db'
import { updatePurchaseOrder, addOrderLine, updateOrderLine, upsertReorderSchedule } from './queries'

// LIVE-REPAIR-5 A3 — these helpers spread a whole request body into the write. Every caller
// (orders/[id], orders/[id]/lines, orders/[id]/lines/[lineId], orders/schedule) goes through them.
// MUTATION CHECK: make pickWritable return `{ ...raw }` and every test here goes red; put
// `updated_at` back into updatePurchaseOrder and the first goes red (the column does not exist).

const sb = () => fakeDb() as unknown as Parameters<typeof updatePurchaseOrder>[0]
const ATTACK = { id: 'x', business_id: 'evil', created_at: '2000-01-01' }

beforeEach(() => reset())

describe('A3 orders query helpers', () => {
  it('updatePurchaseOrder writes only live allow-listed columns (no updated_at — not a column)', async () => {
    await updatePurchaseOrder(sb(), 'o1', 'biz-1', { status: 'received', received_at: 't', ...ATTACK, updated_at: 'z' } as never)
    const w = writesTo('pos_purchase_orders', 'update')[0]
    expect(w.payload).toEqual({ status: 'received', received_at: 't' })
    expect(w.filters).toEqual([['id', 'o1'], ['business_id', 'biz-1']])
  })

  it('addOrderLine: the real draft-line body reaches the insert; attack keys and non-columns do not', async () => {
    const draft = {
      product_id: 'p1', product_name: 'Milk', product_sku: null, supplier_name: 'Dairy Co',
      quantity_cases: 2, quantity_items: 12, last_purchase_price: 3.5, confirmed_price: null,
      open_market_low: null, open_market_high: null, open_market_source: null, sort_order: 0,
    }
    state.tables = {}
    await addOrderLine(sb(), 'o1', 'biz-1', { ...draft, ...ATTACK, order_id: 'o9', is_estimated_cost: true } as never)
    expect(writesTo('pos_purchase_order_lines', 'insert')[0].payload).toEqual({ unit: 'case', ...draft, order_id: 'o1', business_id: 'biz-1' })
  })

  it('updateOrderLine cannot move a line to another order or business', async () => {
    await updateOrderLine(sb(), 'l1', 'biz-1', { confirmed_price: 3, order_id: 'o9', ...ATTACK } as never)
    const p = writesTo('pos_purchase_order_lines', 'update')[0].payload as Record<string, unknown>
    expect(Object.keys(p).sort()).toEqual(['confirmed_price', 'updated_at'])
  })

  it('upsertReorderSchedule: the page re-sends the whole GET row; only schedule fields are written', async () => {
    const row = { enabled: true, day_of_week: 2, hour_utc: 1, lookback_days: 7, min_stock_threshold_days: 3, notify_email: true, last_run_at: null, last_order_id: null }
    await upsertReorderSchedule(sb(), 'biz-1', { ...row, ...ATTACK, updated_at: 'old' } as never)
    const w = writesTo('pos_reorder_schedules', 'upsert')[0]
    const p = w.payload as Record<string, unknown>
    expect(p).toMatchObject({ ...row, business_id: 'biz-1' })
    expect(p).not.toHaveProperty('id')
    expect(p).not.toHaveProperty('created_at')
    expect(p.updated_at).not.toBe('old')
  })
})
