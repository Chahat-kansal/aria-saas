import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { checkPromo, draftFrom, draftFromText, type PromoProduct } from './promo-check'

const latte: PromoProduct = { id: 'p', name: 'Latte', price: 5.5, gst_free: false, cost: 2, stock: 100, per_day: 10, offers: [] }
describe('promotion check', () => {
  it('works out what is left after the discount, GST and cost', () => {
    const c = checkPromo({ product_ids: ['p'], percent_off: 20, starts: '2026-12-20', ends: '2026-12-26' }, [latte])
    expect(c.ok).toBe(true); expect(c.says.join(' ')).toContain('you keep 50% of the price'); expect(c.says.join(' ')).toContain('stock covers 7 days')
    expect(checkPromo({ product_ids: ['p'], percent_off: 70 }, [latte]).problems[0]).toContain('less than it costs')
    expect(checkPromo({ product_ids: ['p'], buy: 1, get: 1 }, [{ ...latte, cost: 3 }]).ok).toBe(false)
  })
  it('stops sold out, too little stock and a second offer', () => {
    const d = { product_ids: ['p'], percent_off: 10, starts: '2026-12-20', ends: '2026-12-26' }
    expect(checkPromo(d, [{ ...latte, stock: 0 }]).problems.join()).toContain('sold out')
    expect(checkPromo(d, [{ ...latte, stock: 30 }]).problems.join()).toContain('not enough stock for 7 days')
    expect(checkPromo(d, [{ ...latte, offers: ['Happy hour'] }]).problems.join()).toContain('already on another offer: Latte (Happy hour)')
  })
  it('says what it could not check, and never counts a missing cost as free', () => {
    const c = checkPromo({ product_ids: ['p'], percent_off: 90 }, [{ ...latte, cost: null, stock: null }])
    expect(c.not_checked.join(' ')).toMatch(/no cost recorded.*do not count it/); expect(c.says.join(' ')).not.toContain('you keep')
    expect(checkPromo({ product_ids: null, percent_off: 10 }, []).not_checked).toHaveLength(1)
  })
  it('a whole-shop offer is stopped by a second one or a loss, not by one empty shelf', () => {
    const d = { product_ids: null, percent_off: 10 }, tea = { ...latte, id: 'q', name: 'Tea' }
    expect(checkPromo(d, [{ ...latte, stock: 0 }, tea]).ok).toBe(true)
    expect(checkPromo(d, [{ ...latte, offers: ['All 5% off'] }, { ...tea, offers: ['All 5% off'] }]).problems.join()).toContain('every item is already')
    expect(checkPromo({ ...d, percent_off: 70 }, [latte, tea]).problems.join()).toContain('less than they cost')
    expect(readFileSync('src/lib/agents/flash-revenue-agent.ts', 'utf8').match(/wholeShopOfferBlocked\(business_id/g)).toHaveLength(3)
  })
  it('reads every shape a draft comes in', () => {
    expect(draftFrom({ promotion_type: 'percentage_discount', discount_amount: 15, product_ids: ['a'] })).toMatchObject({ percent_off: 15, dollars_off: null, product_ids: ['a'] })
    expect(draftFrom({ type: 'fixed_off', discount_amount: 2, target_product_id: 'a' })).toMatchObject({ percent_off: null, dollars_off: 2, product_ids: ['a'] })
    expect(draftFrom({ type: 'bundle', bundle_price: 9, product_ids: ['a', 'b'] })).toMatchObject({ bundle_price: 9, percent_off: null })
    expect(draftFrom({ action_type: 'run_promotion', discount_pct: 20, product_id: 'a', expires_at: '2026-12-20T10:00:00Z' })).toMatchObject({ percent_off: 20, ends: '2026-12-20' })
    expect(draftFromText('20% off lattes until 3pm', [latte, { ...latte, id: 'q', name: 'Tea' }])).toMatchObject({ percent_off: 20, product_ids: ['p'] })
  })
  it('every place that drafts a promotion asks it', () => {
    for (const f of ['lib/aria/ask/action-planner.ts', 'lib/aria-tools.ts', 'lib/decisions/createDecision.ts', 'lib/agents/base-agent.ts', 'app/api/aria/promo-suggest/route.ts', 'app/api/aria/generate-promotion/route.ts', 'app/api/pos/quick-promo-suggest/route.ts'])
      expect(readFileSync('src/' + f, 'utf8'), f).toMatch(/checkPromoDraft\(/)
  })
})
