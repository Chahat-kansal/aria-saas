/** TILL-FIX-1 P1 — sold out, and "we do not count this", mean the same thing everywhere. */
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { memoryDb, type MemoryDb } from '@/lib/aria/test-fakes/memory-db'
const h = vi.hoisted(() => ({ db: null as unknown as MemoryDb, sale: vi.fn() }))
vi.mock('@supabase/supabase-js', () => ({ createClient: () => ({ from: (t: string) => h.db.client.from(t) }) }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => h.db.client.from(t) } }))
vi.mock('@/lib/aria/resolve-business', () => ({ resolveBusinessId: async () => 'b1' }))
vi.mock('@/lib/cx/get-cx-session', () => ({ getCxSessionServer: async () => ({ identity_id: 'i1', phone: '0400', email: null }), getCxSession: async () => ({ identity_id: 'i1', phone: '0400', email: null }) }))
vi.mock('stripe', () => ({ default: class {} }))
vi.mock('@/lib/loyalty/membership', () => ({ linkOrCreateMembership: async () => {} }))
vi.mock('@/lib/aria/customer-pii', () => ({ encryptCustomerPII: () => ({}) }))
vi.mock('@/lib/pos/create-sale', () => ({ createSale: h.sale }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, f: unknown) => f, withBusinessContext: (_n: string, f: (r: Request, c: unknown, x: unknown) => unknown) => (r: Request) => f(r, {}, { supabase: h.db.client, businessId: 'b1' }) }))
import { bothStockFlags, isStockTracked, isUnavailable } from './availability'
import { PATCH } from '@/app/api/pos/products/availability/route'
import { GET as menu } from '@/app/api/public/menu/[business_id]/route'

const P1 = '11111111-1111-4111-8111-111111111111'
const row = (o: Record<string, unknown> = {}) => ({ id: P1, business_id: 'b1', name: 'Flat White', price: 5, is_active: true, deleted_at: null, status: 'active', track_stock: false, track_inventory: false, ...o })
const tap = (sold_out: boolean, id = P1) => PATCH(new Request('http://t', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ product_id: id, sold_out }) }) as never, {} as never) as Promise<Response>
beforeEach(() => { h.db = memoryDb({ businesses: [{ id: 'b1', is_active: true }], pos_categories: [], pos_products: [row()], pos_online_settings: [{ business_id: 'b1', enabled: true, accept_orders: true }] }); h.sale.mockReset() })

describe('counted or not', () => {
  it.each([[{}, true], [{ track_stock: null }, true], [{ track_stock: false }, false], [{ track_inventory: false }, false], [{ track_stock: true, track_inventory: false }, false]])('%j → %s', (p, want) => expect(isStockTracked(p)).toBe(want))
  it('an editor that sends one flag writes both', () => {
    expect(bothStockFlags({ track_stock: false })).toEqual({ track_stock: false, track_inventory: false })
    expect(bothStockFlags({ track_inventory: true })).toEqual({ track_stock: true, track_inventory: true })
    expect(bothStockFlags({ name: 'x' })).toBeNull()
  })
  it('unavailable = marked sold out, or counted and gone; an uncounted item at 0 is available', () => {
    expect(isUnavailable({ status: 'sold_out', track_stock: false })).toBe(true)
    expect(isUnavailable({ track_stock: false, stock_quantity: 0 })).toBe(false)
    expect(isUnavailable({ track_stock: true, stock_quantity: 0 })).toBe(true)
  })
})

describe('the button', () => {
  it('sold out and back', async () => {
    expect((await tap(true)).status).toBe(200); expect(h.db.tables.pos_products[0].status).toBe('sold_out')
    expect((await tap(false)).status).toBe(200); expect(h.db.tables.pos_products[0].status).toBe('active')
  })
  it('not for a counted item, not for a draft, not for another business', async () => {
    h.db.tables.pos_products = [row({ track_stock: true, track_inventory: true })]; expect((await tap(true)).status).toBe(409)
    h.db.tables.pos_products = [row({ status: 'draft' })]; expect((await tap(true)).status).toBe(409); expect(h.db.tables.pos_products[0].status).toBe('draft')
    h.db.tables.pos_products = [row({ business_id: 'b2' })]; expect((await tap(true)).status).toBe(404)
  })
  it('an item that became counted while sold out can still be made available', async () => {
    h.db.tables.pos_products = [row({ status: 'sold_out', track_stock: true, track_inventory: true })]
    expect((await tap(false)).status).toBe(200)
  })
})

describe('customers', () => {
  it('the menu still lists it, marked', async () => {
    h.db.tables.pos_products[0].status = 'sold_out'
    const d = await (await menu(new Request('http://t'), { params: { business_id: 'b1' } })).json()
    expect(d.products).toEqual([expect.objectContaining({ name: 'Flat White', sold_out: true })])
  })
  const order = async () => {
    const { POST } = await import('@/app/api/public/place-order/[business_id]/route')
    return POST(new Request('http://t', { method: 'POST', body: JSON.stringify({ items: [{ product_id: P1, product_name: 'Flat White', quantity: 1 }] }) }), { params: { business_id: 'b1' } })
  }
  it('an order for it is refused by the server, by name, and nothing is written', async () => {
    h.db.tables.pos_products[0].status = 'sold_out'
    const r = await order()
    expect(r.status).toBe(409)
    expect(await r.json()).toMatchObject({ error: 'Sold out: Flat White. Please take it out of your order and try again.', sold_out: [P1] })
    expect(h.db.tables.pos_online_orders ?? []).toEqual([]); expect(h.sale).not.toHaveBeenCalled()
  })
  it('available again: the same order goes through', async () => {
    h.sale.mockResolvedValue({ sale: { id: 's1' }, error: null })
    expect((await order()).status).toBe(200); expect(h.db.tables.pos_online_orders).toHaveLength(1)
  })
})

/**
 * THE RAIL. A file that reads products and speaks about low / out / dead stock or reordering has to ask
 * whether the item is counted. New readers fail here until they do. The exceptions say why.
 */
describe('every stock alert honours it', () => {
  const NOT_AN_ALERT: Record<string, string> = {
    'src/lib/aria/evals/': 'test data',
    'src/app/api/pos/products/quick-create/route.ts': 'creates a product',
    'src/lib/aria/feature-schema.ts': 'column documentation', 'src/lib/aria/schema-registry.ts': 'column documentation',
    'src/lib/aria/ask/strategies/main.ts': 'prompt text over an already filtered list', 'src/lib/aria/ask/action-planner.ts': 'names an action', 'src/lib/aria/ledger/after-yes-load.ts': 'names an action that was done', 'src/lib/aria/ask/action-executor.ts': 'writes a threshold the owner asked for',
    'src/lib/aria/ask/files.ts': 'full stock export', 'src/lib/aria/business-data.ts': 'loads raw rows, decides nothing', 'src/lib/artifacts/mini-app/decision-facts.ts': 'figures for a tool the owner opened',
    'src/app/api/aria/grn-assist/route.ts': 'a delivery being received', 'src/app/api/pos/inventory/reorder/route.ts': 'writes a par the owner typed', 'src/app/api/pos/inventory/route.ts': 'lists outlet stock',
    'src/lib/inventory/uom.ts': 'unit conversion', 'src/lib/products/': 'types', 'src/lib/inventory/buying.ts': 'reads par rows, already filtered', 'src/lib/inventory/reports.ts': 'reads par rows, already filtered',
    'src/app/api/pos/orders/receive/route.ts': 'a delivery being received', 'src/app/inventory/[slug]/page.tsx': 'shows par rows, already filtered', 'src/lib/artifacts/data-ledger.ts': 'reads the snapshot count', 'src/lib/artifacts/live/live.ts': 'names a snapshot figure',
    'src/lib/inventory/owner-agent.ts': 'reads the velocity summary, already filtered', 'src/lib/inventory/tile-manifest.ts': 'tile names',
    'src/lib/aria/data-quality.ts': 'counts rows with a value',
  }
  it('no reader forgot', () => {
    const files = execFileSync('git', ['ls-files', '-co', '--exclude-standard', 'src'], { encoding: 'utf8' }).split('\n').filter(f => /\.tsx?$/.test(f) && !/\.test\.|testkit|test-fakes|database\.types/.test(f))
    const missing = files.filter(f => {
      if (Object.keys(NOT_AN_ALERT).some(k => f.startsWith(k))) return false
      let s = ''; try { s = readFileSync(f, 'utf8') } catch { return false }
      return /pos_products|pos_outlet_inventory/.test(s) && /low_stock_threshold|reorder_point|items_reorder_level|low_stock|lowStock|dead_stock|\.lte?\('(items_on_hand|stock_quantity)'/.test(s) && !/track_stock|track_inventory|isStockTracked/.test(s)
    })
    expect(missing).toEqual([])
  })
  it('nobody filters on one flag alone', () => {
    const hits = execFileSync('git', ['grep', '-nE', "eq\\('track_(stock|inventory)', *(true|false)\\)", '--', 'src'], { encoding: 'utf8' }).split('\n').filter(l => l && !/\.test\.ts/.test(l) && !/not\('track_inventory', 'is', false\)/.test(l))
    expect(hits).toEqual([])
  })
})
