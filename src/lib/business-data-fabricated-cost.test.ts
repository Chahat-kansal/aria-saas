import { describe, it, expect, vi } from 'vitest'

// SUBSTRATE move 1 — getBusinessItems() (every AI feature's item read) fell back to the RAW
// cost_price whenever the resolver said unknown, so a price × 0.4 figure the resolver refuses
// came straight back in underneath it.
const tables: Record<string, Array<Record<string, unknown>>> = {
  pos_products: [
    { id: 'flat-white', business_id: 'b1', name: 'Flat White', price: 4.5, cost_price: 1.8, is_active: true },
    { id: 'apple-juice', business_id: 'b1', name: 'Apple Juice', price: 6, cost_price: 2.5, is_active: true },
  ],
  pos_outlet_inventory: [], pos_purchase_order_lines: [], pos_purchase_order_items: [],
}
vi.mock('@/lib/supabase-admin', () => {
  const from = (t: string) => {
    const rows = tables[t] ?? []
    const chain: Record<string, unknown> = {}
    for (const m of ['select', 'order', 'limit', 'in', 'gt', 'eq', 'range']) chain[m] = () => chain
    chain.maybeSingle = () => Promise.resolve({ data: rows[0] ?? null, error: null })
    chain.then = (res: (v: unknown) => unknown) => Promise.resolve({ data: rows, error: null }).then(res)
    return chain
  }
  return { supabaseAdmin: { from } }
})

import { getBusinessItems } from '@/lib/business-data'

describe('getBusinessItems — fabricated cost stays unknown', () => {
  it('Flat White ($1.80 on $4.50) carries no cost; Apple Juice keeps its real $2.50', async () => {
    const items = await getBusinessItems('b1', 'aria_pos')
    expect(items.find(i => i.id === 'flat-white')?.costCents).toBe(0)
    expect(items.find(i => i.id === 'apple-juice')?.costCents).toBe(250)
  })
})
