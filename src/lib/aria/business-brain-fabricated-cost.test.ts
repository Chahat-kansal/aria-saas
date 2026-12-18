import { describe, it, expect, vi } from 'vitest'

// SUBSTRATE move 1 — the business brain sent pos_products.cost_price to the model verbatim, so a
// price × 0.4 figure (73 of Sip's 95 products, live 19 Dec 2026) reached Aria as a real cost.
const prompts: string[] = []
vi.mock('@/lib/aria/model-router', () => ({
  runAriaModel: async (args: { userPrompt: string }) => { prompts.push(args.userPrompt); return { ok: false, error: 'stub' } },
}))
vi.mock('@/lib/aria/ai-telemetry', () => ({ trackAICall: async (_m: unknown, fn: () => unknown) => fn() }))
vi.mock('@/lib/aria/get-business-context', () => ({ getBusinessContext: async () => null }))
vi.mock('@/lib/aria/get-system-prompt', () => ({ getSystemPrompt: async () => '' }))
vi.mock('@/lib/supabase-lazy', () => ({ makeLazyServiceRoleClient: () => ({}) }))

import { analyseBusinessHealth } from '@/lib/aria/business-brain'

describe('business brain withholds a fabricated cost from the model', () => {
  it('Flat White loses its $1.80; Apple Juice keeps its real $2.50', async () => {
    const data = {
      business: null,
      data_status: { has_sales_data: true, has_product_data: true, missing_required_data: [] },
      sales: [], sale_items: [], inventory: [], suppliers: [], supplier_costs: [], customers: [], staff: [], imports: [], previous_actions: [],
      products: [
        { id: 'fw', name: 'Flat White', price: 4.5, cost_price: 1.8 },
        { id: 'aj', name: 'Apple Juice', price: 6, cost_price: 2.5 },
      ],
      raw_counts: {},
    }
    await analyseBusinessHealth(data as never, true)
    const sent = JSON.parse(prompts[0]).business_data.products
    expect(sent.find((p: { id: string }) => p.id === 'fw')).not.toHaveProperty('cost_price')
    expect(sent.find((p: { id: string }) => p.id === 'aj').cost_price).toBe(2.5)
  })
})
