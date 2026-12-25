import { describe, it, expect } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { loadPriceHistory } from './invoice-dock-load'

// MB2 P2 — price history comes from RECEIVED POs only, and a zero/blank cost is not a price.

function fake(tables: Record<string, { data: unknown[] | null; error: { message: string } | null }>): SupabaseClient {
  return {
    from(t: string) {
      const q = {
        select() { return q }, eq() { return q }, gte() { return q }, in() { return q }, limit() { return q }, order() { return q }, range() { return q },
        then(res: (v: unknown) => unknown) { return Promise.resolve(tables[t]).then(res) },
      }
      return q
    },
  } as unknown as SupabaseClient
}

describe('loadPriceHistory — MB2 P2', () => {
  it('groups positive unit costs by product and drops blank/zero costs', async () => {
    const sb = fake({
      pos_purchase_orders: { data: [{ id: 'po1' }, { id: 'po2' }], error: null },
      pos_purchase_order_items: { data: [
        { product_id: 'p1', unit_cost: '20.00' }, { product_id: 'p1', unit_cost: 0 }, { product_id: 'p1', unit_cost: null },
        { product_id: 'p1', unit_cost: '21.00' }, { product_id: 'p2', unit_cost: '5' },
      ], error: null },
    })
    const h = await loadPriceHistory(sb, 'b', 's', ['p1', 'p2'])
    expect(h.get('p1')).toEqual([20, 21])
    expect(h.get('p2')).toEqual([5])
  })

  it('a read error throws instead of returning an empty history (RULE 7)', async () => {
    const sb = fake({ pos_purchase_orders: { data: null, error: { message: 'boom' } }, pos_purchase_order_items: { data: [], error: null } })
    await expect(loadPriceHistory(sb, 'b', 's', ['p1'])).rejects.toThrow(/boom/)
  })
})
