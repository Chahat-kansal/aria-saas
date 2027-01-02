/** M123 — 18 g of beans and 180 ml of milk. MUTATION CHECKS: docs/aria/RUN-MS-FOOD.md. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { memoryDb, type MemoryDb } from '@/lib/aria/test-fakes/memory-db'
import { ingredientsFor, toStockUnits } from './recipe-units'

const h = vi.hoisted(() => ({ db: null as unknown as MemoryDb, later: [] as Promise<unknown>[], took: [] as Array<[string, number]>, rpc: [] as Array<[string, unknown]> }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => h.db.client.from(t), rpc: async (f: string, a: Record<string, unknown>) => { h.rpc.push([f, a]); return { data: 1, error: null } } } }))
vi.mock('@vercel/functions', () => ({ waitUntil: (p: Promise<unknown>) => { h.later.push(p) } }))
vi.mock('@/lib/aria/brain', () => ({ logActivity: async () => {}, ariaObserve: async () => {} }))
vi.mock('@/lib/inventory/outlet-stock', () => ({ resolveOutletId: async () => 'o1', adjustOutletStock: async (_s: unknown, p: { productId: string; delta: number }) => { h.took.push([p.productId, p.delta]); return 3 } }))
vi.mock('@/lib/inventory/record-sale-movement', () => ({ recordSaleMovements: async () => {} }))
vi.mock('@/lib/pos/kds-fire', () => ({ fireKdsTickets: async () => ({ fired_count: 0, errors: [] }) }))
import { createSale } from '@/lib/pos/create-sale'
import { replaceIngredients } from './recipe-lines'

const amount = (q: number, u: string, p: object) => { const t = toStockUnits(q, u, p); return t.ok ? t.amount : t.why }
describe('recipe unit to stock unit', () => {
  it('weight, volume, each and carton', () => {
    expect(amount(18, 'g', { unit: 'kg' })).toBe(0.018); expect(amount(180, 'ml', { unit: 'L' })).toBe(0.18); expect(amount(1.5, 'kg', { unit: 'g' })).toBe(1500)
    expect(amount(2, 'each', { unit: 'each' })).toBe(2); expect(amount(1, 'carton', { unit: 'each', purchase_uom: 'case', purchase_uom_qty: 24 })).toBe(24); expect(amount(1, 'tbsp', { unit: 'ml' })).toBe(20)
  })
  it('a bag or a bottle counted one by one uses the size on the product', () => {
    expect(amount(18, 'g', { unit: 'each', weight: 1, weight_unit: 'kg' })).toBe(0.018); expect(amount(180, 'ml', { unit: 'each', volume: '2', volume_unit: 'L' })).toBe(0.09); expect(amount(2, 'each', { unit: 'g', weight: 50, weight_unit: 'g' })).toBe(100)
  })
  it('never guesses: it says what is missing', () => {
    for (const [q, u, p, why] of [[18, 'g', { name: 'Beans', unit: 'each' }, 'weight of one'], [18, 'g', { unit: 'L' }, 'without guessing'], [1, 'carton', { unit: 'each' }, 'in a carton'], [1, 'carton', { unit: 'each', purchase_uom: 'keg', purchase_uom_qty: 50 }, 'in a carton'],
      [1, 'slice', { unit: 'each' }, 'cannot be measured'], [1, 'g', {}, 'no stock unit'], [0.1, 'g', { unit: 'kg' }, 'too little'], [1, 'each', { unit: 'carton' }, 'whole cartons'], [0, 'g', { unit: 'g' }, 'missing']] as const) expect(String(amount(q, u, p))).toContain(why)
  })
  it('adds up the whole sale, shares a batch between its serves, and one bad line leaves the others', () => {
    const r = (id: string, serves: number, l: object[]) => ({ product_id: id, linked_product_id: null, serves, recipe_ingredients: l as never })
    const { take, problems } = ingredientsFor([{ product_id: 'flat', quantity: 2 }, { product_id: 'cake', quantity: 1 }, { product_id: 'none', quantity: 9 }], [r('flat', 1, [{ product_id: 'beans', quantity: 18, unit: 'g' }, { product_id: 'milk', quantity: 180, unit: 'ml', wastage_pct: 10 }]), r('cake', 10, [{ product_id: 'milk', quantity: 1, unit: 'L' }, { product_id: 'salt', quantity: 1, unit: 'slice' }])],
      new Map([['beans', { unit: 'kg' }], ['milk', { unit: 'L' }], ['salt', { unit: 'g' }]]))
    expect(Object.fromEntries(take)).toEqual({ beans: 0.036, milk: 0.496 }); expect(problems).toHaveLength(1)
  })
})

describe('a coffee is sold', () => {
  const sell = async () => { const r = await createSale({ from: (t: string) => h.db.client.from(t), rpc: async (f: string, a: unknown) => { h.rpc.push(['session:' + f, a]); return { data: null, error: null } } } as never, { businessId: 'b1', userId: 'u1', paymentMethod: 'card', subtotal: 5, taxAmount: 0, totalAmount: 5, items: [{ product_id: FLAT, product_name: 'Flat White', quantity: 1, unit_price: 5, line_total: 5 }] } as never); await Promise.all(h.later); return r }
  const FLAT = '11111111-1111-4111-8111-111111111111', BEANS = '22222222-2222-4222-8222-222222222222'
  beforeEach(() => {
    h.later.length = 0; h.took.length = 0; h.rpc.length = 0
    h.db = memoryDb({ businesses: [{ id: 'b1', industry: 'cafe', industry_subtype: null, enterprise_policies: null }],
      pos_products: [{ id: FLAT, business_id: 'b1', name: 'Flat White', is_active: true, track_stock: false }, { id: BEANS, business_id: 'b1', name: 'Beans', unit: 'kg', track_stock: true }],
      recipes: [{ id: 'r1', business_id: 'b1', product_id: FLAT, linked_product_id: FLAT, is_active: true, deleted_at: null, serves: 1, recipe_ingredients: [{ product_id: BEANS, quantity: 18, unit: 'g' }] }] })
  })
  afterEach(() => { vi.unstubAllEnvs() })
  it('setting off: exactly the old step, with the old number, and no stock moved by this', async () => {
    expect((await sell()).error).toBeNull()
    expect(h.rpc).toEqual([['session:decrement_stock_quantity', { p_product_id: BEANS, p_amount: 18 }]]); expect(h.took).toEqual([])
  })
  it('setting on: 18 g off a kilo item, once', async () => {
    vi.stubEnv('ARIA_FRACTIONAL_STOCK', 'on')
    expect((await sell()).error).toBeNull()
    expect(h.rpc).toEqual([['decrement_stock_quantity', { p_product_id: BEANS, p_amount: 0.018 }]]); expect(h.took).toEqual([[BEANS, -0.018]])
    expect(h.db.tables.pos_stock_adjustments[0]).toMatchObject({ product_id: BEANS, adjustment_qty: -0.018 })
  })
  it('a recipe that cannot be read does not touch the sale', async () => {
    vi.stubEnv('ARIA_FRACTIONAL_STOCK', 'on'); h.db.failNext['recipes.select'] = 'boom'; vi.spyOn(console, 'error').mockImplementation(() => {})
    const r = await sell(); expect(r.error).toBeNull(); expect(r.sale?.status).toBe('completed'); expect(h.took).toEqual([])
  })
  it('editing ingredients really changes them, keeps the old ones when that fails, and never links another shop\'s item', async () => {
    h.db.tables.recipe_ingredients = [{ id: 'old', recipe_id: 'r1', business_id: 'b1', ingredient_name: 'Beans', quantity: 18 }]; vi.spyOn(console, 'error').mockImplementation(() => {})
    h.db.failNext['recipe_ingredients.insert'] = 'boom'
    expect(await replaceIngredients('r1', 'b1', [{ ingredient_name: 'Beans', quantity: 20, unit: 'g', product_id: BEANS }])).toContain('not changed'); expect(h.db.tables.recipe_ingredients.map(r => r.id)).toEqual(['old'])
    expect(await replaceIngredients('r1', 'b1', [{ ingredient_name: 'Beans', quantity: 20, unit: 'g', product_id: BEANS }, { ingredient_name: 'Milk', quantity: 180, unit: 'ml', product_id: '33333333-3333-4333-8333-333333333333' }])).toBeNull()
    expect(h.db.tables.recipe_ingredients.map(r => [r.ingredient_name, r.quantity, r.product_id])).toEqual([['Beans', 20, BEANS], ['Milk', 180, null]])
  })
})
