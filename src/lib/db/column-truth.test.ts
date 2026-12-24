/**
 * COLUMN-TRUTH — the repaired saves, run against a stand-in that refuses what the live database refuses
 * (lib/testing/schema-db.ts over scripts/db-shape/schema.json). Each of these saved nothing before 24 Dec 2026.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { schemaDb, type SchemaDb } from '@/lib/testing/schema-db'

type Rpc = (name: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>
const h = vi.hoisted(() => ({ db: null as unknown as SchemaDb, rpc: null as unknown as Rpc, rpcCalls: [] as Array<[string, Record<string, unknown>]> }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => h.db.from(t), rpc: (n: string, a: Record<string, unknown>) => { h.rpcCalls.push([n, a]); return h.rpc(n, a) } } }))
vi.mock('@/lib/supabase-server', () => ({ createServerSupabaseClient: () => ({ from: (t: string) => h.db.from(t), auth: { getUser: async () => ({ data: { user: { id: 'u1' } }, error: null }) } }) }))
vi.mock('@/lib/api/with-error-capture', () => {
  const guard = (f: (...a: unknown[]) => Promise<Response>) => async (...a: unknown[]) => { try { return await f(...a) } catch (e) { return new Response(JSON.stringify({ error: (e as Error).message }), { status: 500 }) } }
  return {
    withErrorCapture: (_n: string, f: never) => guard(f),
    withBusinessContext: (_n: string, f: (r: unknown, c: unknown, b: unknown) => Promise<Response>) => guard((r, c) => f(r, c, { supabase: { from: (t: string) => h.db.from(t) }, userId: 'u1', businessId: 'b1' })),
  }
})
vi.mock('@/lib/inventory/resolve-cost', () => ({ captureReceiptCost: async () => {} }))
vi.mock('@/lib/aria/brain', () => ({ ariaObserve: async () => {}, logActivity: async () => {} }))

import { must, noted, notSaved, NotSavedError } from './saved'
import { applyLabel } from '@/lib/team/labels'
import { negotiationPriority } from '@/lib/agents/negotiation-priority'
import { productIdsByName } from '@/lib/inventory/product-by-name'
import { POST as score } from '@/app/api/pos/customers/rfm-trigger/route'
import { POST as pay } from '@/app/api/pos/splits/[id]/pay/route'
import { POST as receive } from '@/app/api/pos/orders/receive/route'
import { POST as makeBom } from '@/app/api/warehouse/bom/route'

type Handler = (r: Request, c?: unknown) => Promise<Response>
const call = async (f: unknown, body: unknown, ctx?: unknown) => {
  const r = await (f as Handler)(new Request('http://x/y', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }), ctx)
  return { ...(await r.json() as Record<string, unknown>), status: r.status } as Record<string, unknown> & { status: number }
}
const P1 = '11111111-1111-4111-8111-111111111111'
const biz: Record<string, Record<string, unknown>[]> = { businesses: [{ id: 'b1', user_id: 'u1', name: 'Test', slug: 't', is_active: true, created_at: '2026-01-01' }] }

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  h.rpcCalls.length = 0
  h.rpc = async () => ({ data: 1, error: null })
  h.db = schemaDb({ ...biz })
})

describe('reading the answer', () => {
  const bad = { data: null, error: { message: 'refused', code: '23514' } }
  it('must() stops, noted() names it, and both hand the result back', () => {
    expect(() => must(bad, 'the order')).toThrow(NotSavedError)
    const said: string[] = []
    expect(noted(bad, 'stock for Milk', said)).toBe(bad)
    noted(bad, 'stock for Milk', said)
    expect(notSaved(said)).toEqual({ not_saved: ['stock for Milk'] })
    expect(notSaved([])).toEqual({})
    const ok = { data: 1, error: null }
    expect(must(ok, 'x')).toBe(ok)
  })
})

describe('customers', () => {
  it('"Calculate now" saves the scores, with a churn label the table allows', async () => {
    h.db = schemaDb({ ...biz, customers: [{ id: 'c1', business_id: 'b1', name: 'Jo' }, { id: 'c2', business_id: 'b1', name: 'Al' }], pos_sales: [{ business_id: 'b1', customer_id: 'c1', status: 'completed', total_amount: 40, created_at: new Date().toISOString() }] })
    expect(await call(score, {})).toMatchObject({ status: 200, processed: 2 })
    expect(h.db.tables.customers.map(c => [c.name, c.churn_risk])).toEqual([['Jo', 'low'], ['Al', 'high']])
  })
  it('a failed sales read relabels nobody', async () => {
    h.db = schemaDb({ ...biz, customers: [{ id: 'c1', business_id: 'b1', name: 'Jo', customer_segment: 'Champions' }] })
    h.db.fail['pos_sales:select'] = 'down'
    expect((await call(score, {})).status).toBe(500)
    expect(h.db.tables.customers[0].customer_segment).toBe('Champions')
  })
  it('a label can be put on twice: the second time updates it', async () => {
    const p = { business_id: 'b1', name: 'Wine club', subject_type: 'customer' as never, subject_id: 'c1' }
    expect(await applyLabel(p)).toMatchObject({ name: 'Wine club' })
    // The live index has COALESCE(subject_id, …) in it, which the stand-in does not enforce: answer as Postgres would.
    const from = h.db.from
    h.db.from = (t: string) => { const q = from(t); q.insert = () => ({ select: () => ({ maybeSingle: async () => ({ data: null, error: { code: '23505', message: 'duplicate key' } }) }) }); return q }
    expect(await applyLabel({ ...p, rule: { why: 'joined' } })).toMatchObject({ name: 'Wine club', rule: { why: 'joined' } })
    expect(h.db.tables.pos_tags).toHaveLength(1)
  })
})

describe('money', () => {
  const split = () => { h.db = schemaDb({ ...biz, pos_sale_splits: [{ id: 's1', business_id: 'b1', sale_id: 'x1', total_amount: 20, status: 'unpaid' }], pos_sales: [{ id: 'x1', business_id: 'b1', status: 'open' }] }) }
  it('a split payment with no tip is taken', async () => {
    split()
    expect(await call(pay, { method: 'card', amount: 20 }, { params: { id: 's1' } })).toMatchObject({ status: 200, total_paid: 20 })
    expect(h.db.tables.pos_split_payments[0]).toMatchObject({ amount: 20, tip_portion: 0 })
    expect(h.db.tables.pos_sales[0].status).toBe('completed')
  })
  it('a payment taken on a bill that then would not update says so, and warns against charging again', async () => {
    split(); h.db.fail['pos_sale_splits:update'] = 'down'
    const r = await call(pay, { method: 'card', amount: 20 }, { params: { id: 's1' } })
    expect(r.status).toBe(500); expect(String(r.error)).toMatch(/payment was taken/)
  })
})

describe('stock', () => {
  const order = (outlet = true) => {
    h.db = schemaDb({ ...biz, pos_purchase_orders: [{ id: 'o1', business_id: 'b1', status: 'sent' }], pos_products: [{ id: P1, business_id: 'b1', name: 'Milk', stock_quantity: 0 }], ...(outlet ? { pos_outlets: [{ id: 'out', business_id: 'b1', name: 'Main' }] } : {}) })
  }
  const soon = new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 10)
  const body = { order_id: 'o1', items: [{ product_id: P1, received_qty: 5, expiry_date: soon }] }

  it('receiving saves the stock, the batch and its alert, and has nothing to report', async () => {
    order()
    const r = await call(receive, body)
    expect(r).toMatchObject({ status: 200, ok: true }); expect(r.problems).toBeUndefined()
    expect(h.db.tables.pos_product_batches[0]).toMatchObject({ outlet_id: 'out', expiry_date: soon })
    expect(h.db.tables.pos_expiry_alerts[0].batch_id).toBe(h.db.tables.pos_product_batches[0].id)
  })
  it('with no location the expiry date cannot be kept, and it says which one', async () => {
    order(false)
    const r = await call(receive, body)
    expect(r.ok).toBe(true); expect(r.problems).toEqual([expect.stringMatching(/expiry date for Milk/)])
    expect(h.db.tables.pos_expiry_alerts ?? []).toEqual([])
  })
  it('stock the database refused is named', async () => {
    order(); h.rpc = async () => ({ data: null, error: { message: 'boom' } })
    expect((await call(receive, body)).problems).toContain('stock for Milk')
  })
  it('a bill of materials typed by name is linked to the products', async () => {
    h.db = schemaDb({ ...biz, pos_products: [{ id: P1, business_id: 'b1', name: 'Hamper', deleted_at: null }, { id: 'p2', business_id: 'b1', name: 'Box', deleted_at: null }] })
    // the stand-in has no .ilike(); this is the exact, case-blind match the query asks for
    const from = h.db.from
    h.db.from = (t: string) => { const q = from(t); q.ilike = (c: string, v: string) => q.in(c, [v, v[0].toUpperCase() + v.slice(1).toLowerCase()]); return q }
    const r = await call(makeBom, { business_id: 'b1', finished_item_name: 'hamper', components: [{ component_item_name: 'Box', quantity_required: 1, unit: 'each' }] })
    expect(r.status).toBe(201)
    expect(h.db.tables.warehouse_bom[0].finished_item_id).toBe(P1)
    expect(h.db.tables.warehouse_bom_components[0].component_item_id).toBe('p2')
    const none = await call(makeBom, { business_id: 'b1', finished_item_name: 'Ribbon', components: [] })
    expect(none.status).toBe(400); expect(String(none.error)).toContain('Ribbon')
    h.db.tables.pos_products.push({ id: 'p3', business_id: 'b1', name: 'Box', deleted_at: null })
    expect(await productIdsByName(h.db as never, 'b1', ['Box'])).toMatchObject({ missing: [expect.stringContaining('more than one')] })
  })
})

describe('suppliers', () => {
  it('one rule says how pressing a talk is', () => {
    const at = Date.parse('2026-12-24')
    expect(negotiationPriority({ price_creep_pct: 9 }, at)).toBe('urgent')
    expect(negotiationPriority({ contract_renewal_date: '2027-01-10' }, at)).toBe('urgent')
    expect(negotiationPriority({ contract_renewal_date: '2027-03-01' }, at)).toBe('high')
    expect(negotiationPriority({ vs_competitor_supplier_pct: 6 }, at)).toBe('medium')
    expect(negotiationPriority({}, at)).toBe('low')
  })
})
