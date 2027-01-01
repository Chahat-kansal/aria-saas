import { beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'fs'
import { makeTestDb, type TestDb } from '@/lib/aria/proactive/test-db'

const h = vi.hoisted(() => ({ db: null as unknown as TestDb }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => h.db.from(t) } }))
import { bulkCostLines, changedPrice, costWords } from './cost-words'
import { resolveCost } from '@/lib/inventory/resolve-cost'
import { runAction } from '@/lib/aria/ask/action-executor'

const act = (payload: Record<string, unknown>) => ({ type: 'bulk_price_update', title: 't', description: '', preview: [], affected_count: 1, payload, estimated_impact: '', reversible: true, risk: 'low', requires_confirmation: true }) as never
const price = (id: string) => h.db.tables.pos_products.find(p => p.id === id)!.price
beforeEach(() => { h.db = makeTestDb({ pos_products: [
  { id: 'a', business_id: 'b1', is_active: true, category: 'Coffee', name: 'Beans', price: 5, cost_price: 4.2 },
  { id: 'b', business_id: 'b1', is_active: true, category: 'Coffee', name: 'Flat white', price: 5, cost_price: 2 }, // exactly 40%: made up
], pos_purchase_order_lines: [], pos_purchase_order_items: [] }) })

describe('an approved price below cost', () => {
  it('is said before the press: by how much, and what will be set', () => {
    expect(costWords(3.5, resolveCost({ cost_price: 4.2 }))).toBe('Below cost: $3.50 is $0.70 less than it costs you ($4.20, estimated from your catalogue). $3.50 is what will be set.')
    expect(costWords(4.2, resolveCost({ cost_price: 4.2 }))).toBeNull()
    for (const c of [resolveCost({}), resolveCost({ cost_price: 2, price: 5 })]) expect(costWords(3.5, c)).toMatch(/^There is no real cost on file/)
  })
  it('the card for many prices names each one, and counts the unknown', async () => {
    const said = await bulkCostLines(h.db as never, 'b1', { category: 'Coffee', price_change_type: 'set', price_change_value: 3.5 })
    expect(said).toEqual([expect.stringMatching(/^Beans\. Below cost: \$3\.50 is \$0\.70 less/), '1 item has no real cost on file, so Aria cannot say if it is below cost.'])
  })
  it('what is pressed is what is set, never lifted', async () => {
    expect((await runAction(act({ lines: [{ product_id: 'a', to: 3.5 }] }), 'b1', 'u1')).ok).toBe(true)
    expect(price('a')).toBe(3.5)
    await runAction(act({ category: 'Coffee', price_change_type: 'set', price_change_value: 1.25 }), 'b1', 'u1')
    expect([price('a'), price('b')]).toEqual([1.25, 1.25])
  })
  it('nothing is set to zero or less', async () => {
    expect([changedPrice(5, 'decrease_abs', 9), changedPrice(5, 'set', 0), changedPrice(5, 'decrease_pct', 10)]).toEqual([null, null, 4.5])
    await runAction(act({ category: 'Coffee', price_change_type: 'decrease_abs', price_change_value: 9 }), 'b1', 'u1')
    expect(price('a')).toBe(5)
  })
  it('every place with a price to press says it', () => {
    for (const f of ['src/app/api/aria/dynamic-pricing/route.ts', 'src/app/api/pos/agents/[type]/route.ts', 'src/app/api/pos/expiry-alerts/route.ts', 'src/app/api/aria/competitor-prices/auto-adjust/route.ts']) expect(readFileSync(f, 'utf8'), f).toContain('costWords(')
    for (const f of ['src/app/dashboard/dynamic-pricing/page.tsx', 'src/app/pos/agents/pricing/page.tsx', 'src/app/dashboard/warehouse/page.tsx']) expect(readFileSync(f, 'utf8'), f).toMatch(/cost_words && <p/)
  })
})
