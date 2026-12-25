import { describe, it, expect, vi } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'

// SUBSTRATE move 1 — pos_sale_items.cost_price is a snapshot the till copies from the product.
// Live (read-only, 19 Dec 2026): 3,401 of 3,515 sale lines carry exactly unit_price × 0.4, and
// 0 lines carry any other positive cost. Every realised-margin / COGS surface read them as real.
// Product A below is the fabricated shape (Flat White $4.50 / $1.80); B is a real recorded cost.

const LINES = [
  ...Array.from({ length: 5 }, (_, i) => ({ sale_id: 's' + i, product_id: 'A', product_name: 'Flat White', quantity: 1, returned_quantity: 0, unit_price: 4.5, line_total: 4.5, cost_price: 1.8 })),
  ...Array.from({ length: 5 }, (_, i) => ({ sale_id: 's' + i, product_id: 'B', product_name: 'Toastie', quantity: 1, returned_quantity: 0, unit_price: 5, line_total: 5, cost_price: 4 })),
]
const TABLES: Record<string, Array<Record<string, unknown>>> = {
  pos_sale_items: LINES,
  pos_sales: Array.from({ length: 5 }, (_, i) => ({ id: 's' + i, business_id: 'b1', total_amount: 9.5, payment_method: 'card', served_by: 'Sam', created_at: '2026-12-18T01:00:00Z', discount_amount: 0, tax_total: 0, tax_amount: 0.80, status: 'completed' })),
  pos_cash_sessions: [{ id: 'cs1', business_id: 'b1', opened_at: '2026-12-18T00:00:00Z', closed_at: '2026-12-18T10:00:00Z' }],
  businesses: [{ id: 'b1', name: 'Sip', user_id: 'u1' }],
}
function fake(): SupabaseClient {
  const from = (t: string) => {
    const rows = TABLES[t] ?? []
    const chain: Record<string, unknown> = {}
    for (const m of ['select', 'order', 'limit', 'range', 'in', 'gt', 'gte', 'lte', 'lt', 'eq', 'neq', 'not', 'is']) chain[m] = () => chain
    chain.maybeSingle = () => Promise.resolve({ data: rows[0] ?? null, error: null })
    chain.single = chain.maybeSingle
    chain.then = (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => Promise.resolve({ data: rows, error: null, count: rows.length }).then(res, rej)
    return chain
  }
  return { from, auth: { getUser: async () => ({ data: { user: { id: 'u1' } } }) } } as unknown as SupabaseClient
}
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: fake() }))
vi.mock('@/lib/supabase-server', () => ({ createServerSupabaseClient: () => fake() }))
vi.mock('@/lib/aria/slow-day', () => ({ computeSlowDay: async () => null }))

import { fetchRankedData } from '@/lib/aria/deliverables'
import { generateReport } from '@/lib/inventory/reports'
import { detectLosses } from '@/lib/aria/radar/loss-detector'
import { GET as closureGET } from '@/app/api/pos/reports/closure/[id]/route'

describe('sale-line snapshot readers treat price × 0.4 as unknown', () => {
  it('Ask Aria margin ranking: only the product with a real cost is ranked', async () => {
    const r = await fetchRankedData('b1', 'products', 'margin_pct', 'top', 30)
    expect(r.rows.map(x => x.label)).toEqual(['Toastie'])
    expect(Math.round(r.rows[0].value)).toBe(20)
  })

  it('inventory Margin report: Flat White shows no realised margin, Toastie shows 20%', async () => {
    const rep = await generateReport(fake(), 'b1', 'margin', 'weekly', null)
    const rows = rep.sections.flatMap(s => s.rows) as Array<Array<string | number>>
    const fw = rows.find(r => r[0] === 'Flat White')
    const ts = rows.find(r => r[0] === 'Toastie')
    expect(fw?.[4]).toBe('—')
    expect(ts?.[4]).toBe('20%')
  })

  it('loss radar: no "margin leak" invented by comparing a real cost to a fabricated 60%', async () => {
    const signals = await detectLosses('b1')
    expect(signals.find(s => s.type === 'margin_leak')).toBeUndefined()
  })

  it('shift closure: COGS counts only the real cost; fabricated lines are counted as uncosted', async () => {
    const res = await closureGET(new Request('http://x/api/pos/reports/closure/cs1'), { params: { id: 'cs1' } })
    const body = await res.json()
    expect(body.cogs).toBe(20)
    expect(body.uncosted_line_count).toBe(5)
    // GST: the recorded tax_amount (5 × $0.80), not the 1/11 estimate (5 × $0.8636) tax_total=0 forced
    expect(Math.round(body.tax * 100) / 100).toBe(4)
  })
})
