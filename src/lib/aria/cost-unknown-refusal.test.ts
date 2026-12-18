import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { validatePromoSuggestion, isCostKnown, COST_NOT_RECORDED, type ProductRiskContext } from './business-rules'
import { validatePricing } from './validators'
import type { BusinessContext, Recommendation } from './types'

// SUBSTRATE-1 FIX B (19 Dec 2026, founder-approved) — an unknown cost is not free.
//
// Every promo/pricing guard used to receive `Number(cost_price) || 0`, so an unrecorded cost became
// a 100% margin: BOGO passed the profit floor, percent-off caps were computed against 100%, and
// validatePricing skipped its below-cost check entirely (`cost_price > 0 &&`).
//
// MUTATION CHECK: delete the `isCostKnown` refusal in validatePromoSuggestion → the promo tests go
// red; restore `p.cost_price > 0 &&` / drop the refusal in validatePricing → the pricing test goes
// red; restore `Number(v.product.cost_price) || 0` in promo-suggest → the wiring test goes red.

const product = (cost: number | null): ProductRiskContext => ({
  product_id: 'p1', name: 'Flat White', price: 5, cost_price: cost, stock_quantity: 40,
  category: 'coffee', age_restricted: false, alcohol_percentage: null,
})

describe('isCostKnown', () => {
  it('null, 0, negative and NaN are unknown; a positive cost is known', () => {
    expect(isCostKnown(null)).toBe(false)
    expect(isCostKnown(0)).toBe(false)
    expect(isCostKnown(-1)).toBe(false)
    expect(isCostKnown(Number.NaN)).toBe(false)
    expect(isCostKnown(undefined)).toBe(false)
    expect(isCostKnown(1.2)).toBe(true)
  })
})

describe('validatePromoSuggestion refuses when cost is unknown', () => {
  for (const type of ['bogo', 'percent_off', 'fixed_off', 'bundle', 'tiered', 'happy_hour', 'free_item'] as const) {
    for (const cost of [null, 0]) {
      it(`${type} with cost ${cost} → refused, no rewrite`, () => {
        const r = validatePromoSuggestion({ type, discount_percent: 10, discount_amount: 0.5, rationale: 'x' }, product(cost))
        expect(r.ok).toBe(false)
        expect(r.rejected_reason).toContain(COST_NOT_RECORDED)
        expect(r.rewritten).toBeUndefined()
      })
    }
  }
  it('a known cost still gets the normal economics (10% off a 60% margin passes)', () => {
    const r = validatePromoSuggestion({ type: 'percent_off', discount_percent: 10, rationale: 'x' }, product(2))
    expect(r.ok).toBe(true)
  })
  it('a known cost still blocks a money-losing BOGO', () => {
    const r = validatePromoSuggestion({ type: 'bogo', rationale: 'x' }, product(4))
    expect(r.ok).toBe(false)
    expect(r.rejected_reason).not.toContain(COST_NOT_RECORDED)
  })
})

const ctx = (cost: number | null): BusinessContext => ({
  business_id: 'b1', business_name: 'Sip', industry: 'cafe', industry_subtype: null,
  total_sales_last_28d: 0, total_revenue_last_28d: 0, avg_ticket_last_28d: 0,
  product: {
    id: 'p1', name: 'Flat White', price: 5, cost_price: cost, margin_dollars: null, margin_pct: null,
    stock_quantity: 40, units_per_week: 10, weeks_of_stock: 4, category: 'coffee', brand: null,
    age_restricted: false, alcohol_percentage: null, shelf_life_days: null, barcode: null, additional_tax_code_ids: [],
  },
  external_signals: { weather: null }, recent_observations: [], past_dismissals: [],
}) as unknown as BusinessContext
const priceRec = (suggested: number) => ({ agent: 'pricing', type: 'price_change', title: 't', description: 'd', rationale: 'r', payload: { current_price: 5, suggested_price: suggested } }) as unknown as Recommendation

describe('validatePricing refuses when cost is unknown', () => {
  it('unknown cost → hard refusal "cost not recorded"', () => {
    for (const cost of [null, 0]) {
      const r = validatePricing(priceRec(5.2), ctx(cost))
      expect(r.ok).toBe(false)
      expect(r.rejected_reason).toContain(COST_NOT_RECORDED)
    }
  })
  it('known cost: in-range price passes, below-cost price is refused', () => {
    expect(validatePricing(priceRec(5.2), ctx(2)).ok).toBe(true)
    const below = validatePricing(priceRec(4.6), ctx(4.8))
    expect(below.ok).toBe(false)
    expect(below.rejected_reason).toMatch(/below cost/)
  })
})

describe('wiring — pricing/promo surfaces resolve cost and refuse on unknown', () => {
  const read = (f: string) => readFileSync(join(process.cwd(), f), 'utf8')
  it('router refuses promo/pricing before the model call', () => {
    const src = read('src/lib/aria/router.ts')
    const refuse = src.indexOf('!isCostKnown(context.product.cost_price)')
    expect(refuse).toBeGreaterThan(-1)
    expect(refuse).toBeLessThan(src.indexOf('await runAgent('))
  })
  it('context resolves cost through resolve-cost.ts, no `|| 0`', () => {
    const src = read('src/lib/aria/context.ts')
    expect(src).toMatch(/resolveCostFor\(/)
    expect(src).not.toMatch(/Number\(p\.cost_price\)\s*\|\|\s*0/)
  })
  for (const f of ['src/app/api/aria/promo-suggest/route.ts', 'src/app/api/aria/dynamic-pricing/route.ts', 'src/lib/agents/pricing-agent.ts']) {
    it(`${f} uses resolveCostBatch and never coerces cost_price to 0`, () => {
      const src = read(f)
      expect(src).toMatch(/resolveCostBatch\(/)
      expect(src).not.toMatch(/Number\([\w.]*cost_price[^)]*\)\s*\|\|\s*0/)
      expect(src).not.toMatch(/Number\([\w.]*cost_price\s*\?\?\s*0\)/)
      expect(src).not.toMatch(/productCost === 0/)
    })
  }
})
