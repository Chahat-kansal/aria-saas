import { describe, it, expect, vi } from 'vitest'

// SUBSTRATE move 1 — Ask Aria's product tools returned pos_products.cost_price verbatim, so the model
// read a price × 0.4 figure (73 of Sip's 95 products, live 19 Dec 2026) as a real cost.
const PRODUCTS = [
  { id: 'fw', name: 'Flat White', price: 4.5, cost_price: 1.8, stock_quantity: 3, reorder_point: 5, is_active: true },
  { id: 'aj', name: 'Apple Juice', price: 6, cost_price: 2.5, stock_quantity: 9, reorder_point: 5, is_active: true },
]
vi.mock('@/lib/clicksend', () => ({ sendSMS: async () => ({}) }))
const selects: string[] = []
vi.mock('@/lib/supabase-admin', () => {
  const from = () => {
    const chain: Record<string, unknown> = {}
    chain.select = (cols: string) => { selects.push(String(cols)); return chain }
    for (const m of [ 'order', 'limit', 'in', 'gt', 'gte', 'lte', 'eq', 'neq', 'not', 'ilike', 'or', 'insert']) chain[m] = () => chain
    chain.range = async () => ({ data: PRODUCTS.map(p => ({ ...p })), error: null })
    chain.then = (res: (v: unknown) => unknown) => Promise.resolve({ data: PRODUCTS.map(p => ({ ...p })), error: null }).then(res)
    return chain
  }
  return { supabaseAdmin: { from } }
})

import { executePOSTool } from '@/lib/aria-tools'

describe('Ask Aria product tools withhold a fabricated cost', () => {
  it('query_inventory', async () => {
    const r = await executePOSTool('query_inventory', {}, 'b1') as { products: Array<{ id: string; cost_price: number | null }> }
    expect(r.products.find(p => p.id === 'fw')?.cost_price).toBeNull()
    expect(r.products.find(p => p.id === 'aj')?.cost_price).toBe(2.5)
  })
  it('query_business_data entity=products', async () => {
    const r = await executePOSTool('query_business_data', { entity: 'products' }, 'b1') as { rows: Array<{ id: string; cost_price: number | null }> }
    expect(r.rows.find(p => p.id === 'fw')?.cost_price).toBeNull()
    expect(r.rows.find(p => p.id === 'aj')?.cost_price).toBe(2.5)
  })
  it('query_business_data entity=sales reads tax_amount (the GST column writers fill), not only tax_total', async () => {
    selects.length = 0
    await executePOSTool('query_business_data', { entity: 'sales' }, 'b1')
    expect(selects[0].split(',')).toContain('tax_amount')
  })
})
