/** TILL-FIX-1 P2 — a reward costs what its rule says, is taken once, and never when the points are short. */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { memoryDb, type MemoryDb } from '@/lib/aria/test-fakes/memory-db'
const h = vi.hoisted(() => ({ db: null as unknown as MemoryDb }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => h.db.client.from(t) } }))
import { affordable, pointRewards, rewardItems, rewardValue } from './point-rewards'
import { redeemRowId, takeReward } from './take-reward'

const rule = (id: string, name: string, need: number | null, rule_type = 'redemption', product_id?: string) => ({ id, business_id: 'b1', is_active: true, rule_type, points_value: 0, threshold_value: need, config: { name, product_id } })
const RULES = [rule('r500', 'Free Lunch', 500, 'redemption', 'p3'), rule('r200', 'Free Flat White', 200, 'redemption', 'p1'), rule('r150', 'Any Pastry', 150)]

describe('what is offered', () => {
  const offer = (n: number) => affordable(pointRewards(RULES), n).map(r => `${r.label} ${r.cost}`)
  it('only what the balance pays for, at the rule\'s own price', () => {
    expect(offer(0)).toEqual([]); expect(offer(149)).toEqual([]); expect(offer(200)).toEqual(['Any Pastry 150', 'Free Flat White 200'])
  })
  it('dollars spent and visit numbers are never a price', () => {
    expect(pointRewards(['spend_threshold', 'visit_count', 'category_purchase', 'fifth_visit', 'spending_milestone'].map(t => rule('x', 'Bonus', 5, t)))).toEqual([])
  })
  it('a reward with no price is not free', () => expect(pointRewards([rule('x', 'Oops', 0), rule('y', 'Oops', null)])).toEqual([]))
})

describe('what comes off the bill', () => {
  const lines = [{ product_id: 'p1', unit_price: 5, quantity: 2 }, { product_id: 'p1', unit_price: 6.2, quantity: 1, discount_percent: 10 }, { product_id: 'p2', unit_price: 40, quantity: 1 }]
  it('one of the item, the dearest on this bill, after its own discount', () => expect(rewardValue(rewardItems({ product_id: 'p1' }), lines)).toBe(5.58))
  it('nothing when the item is not on the bill, or the rule names none', () => { expect(rewardValue(rewardItems({ product_id: 'p9' }), lines)).toBe(0); expect(rewardValue(null, lines)).toBe(0) })
  // POS-1: "any size flat white, cappuccino or latte" named one item, so a cappuccino was full price.
  it('any of several items, or any item of a category, still one off', () => {
    expect(rewardValue(rewardItems({ product_id: 'p9', product_ids: ['p1', 'p2'] }), lines)).toBe(40)
    const withCat = [{ product_id: 'x', category_id: 'pastry', unit_price: 7, quantity: 3 }, ...lines]
    expect(rewardValue(rewardItems({ category_ids: ['pastry'] }), withCat)).toBe(7)
    expect(rewardValue(rewardItems({ category_ids: ['bread'] }), withCat)).toBe(0)
  })
})

describe('taking the points', () => {
  const S = '22222222-2222-4222-8222-222222222222'
  const take = (over: Partial<Parameters<typeof takeReward>[0]> = {}) => takeReward({ businessId: 'b1', customerId: 'c1', saleId: S, ruleId: 'r200', points: 1, stamps: 0, label: null, ...over })
  const balance = () => h.db.tables.pos_customers[0].points_balance
  beforeEach(() => { h.db = memoryDb({ loyalty_reward_rules: RULES, pos_customers: [{ id: 'c1', business_id: 'b1', points_balance: 210, stamps_count: 0 }] }) })
  it('takes the rule\'s price, whatever the till sent, with one ledger row', async () => {
    expect(await take()).toMatchObject({ ok: true, already: false, points: 10 })
    expect(balance()).toBe(10)
    expect(h.db.tables.pos_loyalty_transactions).toEqual([expect.objectContaining({ sale_id: S, type: 'redeem', points_delta: -200, reward_redeemed: 'Free Flat White' })])
  })
  it('asked twice for one sale: taken once, and the second answer is still yes', async () => {
    h.db.tables.pos_customers[0].points_balance = 500
    await take(); expect(await take()).toMatchObject({ ok: true, already: true }); expect(balance()).toBe(300)
  })
  it('two requests at the same moment: taken once', async () => {
    h.db.tables.pos_customers[0].points_balance = 500
    await Promise.all([take(), take()]); expect(balance()).toBe(300); expect(h.db.tables.pos_loyalty_transactions).toHaveLength(1)
  })
  it('short: refused, nothing taken, nothing in the ledger', async () => {
    h.db.tables.pos_customers[0].points_balance = 199
    expect(await take()).toMatchObject({ ok: false, status: 400, error: 'Customer only has 199 points; this needs 200.' })
    expect(balance()).toBe(199); expect(h.db.tables.pos_loyalty_transactions ?? []).toEqual([])
  })
  it('two sales racing for the last 200 points: one gets them', async () => {
    const r = await Promise.all([take(), take({ saleId: '33333333-3333-4333-8333-333333333333' })])
    expect(r.filter(x => x.ok)).toHaveLength(1); expect(balance()).toBe(10); expect(h.db.tables.pos_loyalty_transactions).toHaveLength(1)
  })
  it('a rule that gives points cannot be bought', async () => {
    h.db.tables.loyalty_reward_rules = [rule('r5', 'Fifth visit', 5, 'visit_count')]
    expect(await take({ ruleId: 'r5' })).toMatchObject({ ok: false, status: 400 }); expect(balance()).toBe(210)
  })
  it('the row id is a valid uuid and the same for the same sale', () => { expect(redeemRowId(S)).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}$/); expect(redeemRowId(S)).toBe(redeemRowId(S)) })
})
