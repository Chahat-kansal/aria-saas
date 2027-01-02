import { beforeEach, describe, expect, it, vi } from 'vitest'
import { caseSize, keepOnLine, lineCost, orderedWords, unitCostOf, unitsOrdered } from './case-lines'
import { resolveCostFor } from '@/lib/inventory/resolve-cost'

// M116 — an order typed in cases came into stock as that many single units, and a case's price became the price of one.
// Broken on purpose, each red: unitsOrdered returning cases + items; the receive route adding received_qty as it was sent;
// perUnit() handing back confirmed_price untouched.
const beer = { unit: 'case', quantity_cases: 2, quantity_items: 3, confirmed_price: 48 }

describe('a line in single units', () => {
  it('2 cases of 24 and 3 loose is 51, at $2 each, $102 in all', () => {
    expect(unitsOrdered(beer, 24)).toEqual({ ok: true, units: 51, size: 24 })
    expect(unitCostOf(beer, 24)).toBe(2)
    expect(lineCost(beer, 24)).toBe(102)
    expect(orderedWords(beer, 24)).toBe('2 cases of 24 and 3 = 51')
  })
  it('asks when nobody has recorded a case size; it never takes a case as one', () => {
    expect(unitsOrdered(beer, null)).toEqual({ ok: false, needs: 'case_size' })
    expect(unitCostOf(beer, null)).toBeNull()
    expect(lineCost(beer, null)).toBeNull()
    expect(keepOnLine(beer, null)).toEqual({})
    expect(caseSize({ unit: 'each', purchase_uom: null, purchase_uom_qty: null })).toBeNull()
  })
  it('the answer is kept on the line, so a new case size does not change an old order', () => {
    const line = { ...beer, ...keepOnLine(beer, 24) }
    expect(line).toMatchObject({ quantity: 51, unit_cost: 2, total_cost: 102 })
    expect(unitsOrdered(line, 12)).toMatchObject({ units: 51, size: 24 })
    expect(unitCostOf(line, 12)).toBe(2)
  })
  it('a line in single units is left alone', () => {
    const one = { unit: 'item', quantity_cases: 0, quantity_items: 7, quantity: 7, unit_cost: 3 }
    expect(unitsOrdered(one, 24)).toMatchObject({ units: 7 })
    expect(unitCostOf(one, 24)).toBe(3)
  })
})

// ── receiving it ──
const T: Record<string, Array<Record<string, any>>> = {}
const added: Array<{ table: string; id: string; by: number }> = []
function table(name: string) {
  const rows = () => (T[name] ??= [])
  const f: Array<(r: Record<string, any>) => boolean> = []
  let patch: Record<string, any> | null = null, made: Record<string, any>[] | null = null, one = false
  const q: any = {
    select: () => q, order: () => q, limit: () => q, range: () => q,
    eq: (k: string, v: unknown) => { f.push(r => r[k] === v); return q },
    in: (k: string, v: unknown[]) => { f.push(r => v.includes(r[k])); return q },
    update: (p: any) => { patch = p; return q },
    insert: (p: any) => { made = (Array.isArray(p) ? p : [p]).map((r, i) => ({ id: `${name}-${rows().length + i}`, ...r })); rows().push(...made); return q },
    maybeSingle: () => { one = true; return q }, single: () => { one = true; return q },
    then: (ok: any) => {
      const hit = made ?? rows().filter(r => f.every(x => x(r)))
      if (patch) hit.forEach(r => Object.assign(r, patch))
      const seen = hit.map(r => (name === 'pos_purchase_order_lines' ? { ...r, pos_products: (T.pos_products ?? []).find(p => p.id === r.product_id) ?? null } : r))
      return Promise.resolve({ data: one ? seen[0] ?? null : seen, error: null, count: hit.length }).then(ok)
    },
  }
  return q
}
const db: any = {
  from: table, auth: { getUser: async () => ({ data: { user: { id: 'owner' } }, error: null }) },
  rpc: async (_: string, a: any) => { added.push({ table: a.p_table, id: a.p_id, by: a.p_amount }); return { data: null, error: null } },
}
vi.mock('@/lib/supabase-server', () => ({ createServerSupabaseClient: () => db }))
vi.mock('@/lib/supabase-admin', () => ({ get supabaseAdmin() { return db } }))

beforeEach(() => {
  for (const k of Object.keys(T)) delete T[k]
  added.length = 0
  T.businesses = [{ id: 'b1', user_id: 'owner', is_active: true }]
  T.user_active_business = [{ user_id: 'owner', business_id: 'b1' }]
  T.pos_purchase_orders = [{ id: 'o1', business_id: 'b1', status: 'sent' }]
  T.pos_outlets = [{ id: 'out1', business_id: 'b1' }]
  T.pos_products = [{ id: 'p1', business_id: 'b1', name: 'Pale Ale', unit: 'each', purchase_uom: 'case', purchase_uom_qty: '24', price: 6 }]
  T.pos_outlet_inventory = [{ id: 'inv1', business_id: 'b1', outlet_id: 'out1', product_id: 'p1', items_on_hand: 5 }]
  T.pos_purchase_order_lines = [{ id: 'l1', order_id: 'o1', business_id: 'b1', product_id: 'p1', product_name: 'Pale Ale', unit: 'case', quantity_cases: 2, quantity_items: 0, confirmed_price: 48 }]
})
const receive = async (items: unknown[]) => {
  const { POST } = await import('@/app/api/pos/orders/receive/route')
  const r = await POST(new Request('http://x/api/pos/orders/receive', { method: 'POST', body: JSON.stringify({ order_id: 'o1', items }) }), {} as never)
  return { status: r.status, body: await r.json() }
}

describe('receiving an order typed in cases', () => {
  it('2 cases of 24 add 48 to stock, and one costs $2', async () => {
    const r = await receive([{ line_id: 'l1', product_id: 'p1', received_qty: 48, in_units: true }])
    expect(r.status).toBe(200)
    expect(added).toEqual([{ table: 'pos_products', id: 'p1', by: 48 }, { table: 'pos_outlet_inventory', id: 'inv1', by: 48 }])
    expect(T.pos_outlet_inventory[0]).toMatchObject({ item_cost: 2, last_item_cost: 2 })
    expect(T.pos_purchase_orders[0].status).toBe('received')
  })
  it('a page opened before the change still sends 2 (cases): 48 are added, not 2', async () => {
    await receive([{ line_id: 'l1', product_id: 'p1', received_qty: 2, quantity_ordered: 2 }])
    expect(added.map(a => a.by)).toEqual([48, 48])
  })
  it('with no case size on file it asks and adds nothing; told 24, it adds 48 and remembers', async () => {
    Object.assign(T.pos_products[0], { purchase_uom: null, purchase_uom_qty: null })
    const asked = await receive([{ line_id: 'l1', product_id: 'p1', received_qty: 2 }])
    expect(asked.status).toBe(409)
    expect(asked.body.needs_case_size).toEqual([{ product_id: 'p1', name: 'Pale Ale' }])
    expect(added).toEqual([])
    expect(T.pos_purchase_orders[0].status).toBe('sent')
    await receive([{ line_id: 'l1', product_id: 'p1', received_qty: 48, in_units: true, case_size: 24 }])
    expect(added.map(a => a.by)).toEqual([48, 48])
    expect(T.pos_products[0]).toMatchObject({ purchase_uom: 'case', purchase_uom_qty: 24 })
    expect(T.pos_outlet_inventory[0].item_cost).toBe(2)
  })
  it('what came short is written on the order, and a second press adds nothing', async () => {
    await receive([{ line_id: 'l1', product_id: 'p1', received_qty: 40, in_units: true }])
    expect(T.pos_purchase_orders[0].receive_notes).toBe('Came short: Pale Ale 40 of 48')
    expect((await receive([{ line_id: 'l1', product_id: 'p1', received_qty: 40, in_units: true }])).status).toBe(409)
    expect(added).toHaveLength(2)
  })
})

describe('the cost taken from an order', () => {
  it('a case at $48 is $2 each, not $48', async () => {
    T.pos_outlet_inventory = []
    expect((await resolveCostFor(db, 'b1', 'p1', 'out1')).cost).toBe(2)
  })
  it('is unknown while the case size is', async () => {
    T.pos_outlet_inventory = []
    Object.assign(T.pos_products[0], { purchase_uom: null, purchase_uom_qty: null })
    expect((await resolveCostFor(db, 'b1', 'p1', 'out1')).cost).toBeNull()
  })
})
