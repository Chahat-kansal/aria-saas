/** MS-GROW 7 — M97e: one list across shops, and never somebody else's. MB3: the regular's usual in stock, and who served them. */
import { readFileSync } from 'fs'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { schemaDb, type SchemaDb } from '@/lib/testing/schema-db'
const h = vi.hoisted(() => ({ db: null as unknown as SchemaDb }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => h.db.from(t) } }))
import { findRegulars, renderRegulars, stockOfUsuals, type Regular } from '@/lib/aria/skills/runners-ledger'
import { myReceipts, PAGE } from './my-receipts'
const sale = (id: string, business_id: string, customer_id: string, o = {}) => ({ id, business_id, customer_id, total_amount: 12, status: 'completed', created_at: '2027-01-01T03:00:00Z', receipt_token: 'tok-' + id, ...o })
beforeEach(() => { h.db = schemaDb({
  businesses: [{ id: 'A', name: 'Sip', slug: 'sip', logo_url: null, timezone: 'Australia/Melbourne' }, { id: 'B', name: 'Loaf', slug: 'loaf', logo_url: null, timezone: 'Australia/Perth' }],
  pos_customers: [{ id: 'me-a', name: 'x', business_id: 'A', loyalty_identity_id: 'ME', deleted_at: null }, { id: 'me-b', name: 'x', business_id: 'B', loyalty_identity_id: 'ME', deleted_at: null }, { id: 'you-a', name: 'x', business_id: 'A', loyalty_identity_id: 'YOU', deleted_at: null }, { id: 'old', name: 'x', business_id: 'A', loyalty_identity_id: 'ME', deleted_at: '2026-01-01' }],
  pos_sales: [sale('1', 'A', 'me-a'), sale('2', 'B', 'me-b', { receipt_token: null }), sale('3', 'A', 'you-a'), sale('4', 'A', 'me-a', { status: 'voided' }), sale('5', 'A', 'me-a', { status: 'draft' }), sale('6', 'A', 'me-a', { status: 'refunded', total_amount: -12 }), sale('7', 'B', 'me-a'), sale('8', 'A', 'old')],
}) })
describe('receipts from every shop', () => {
  it('theirs at each shop, and no one else’s, no parked or voided bill, no removed record', async () => {
    const r = await myReceipts('ME'); expect(r.list.map(x => x.id)).toEqual(['1', '2', '6']); expect(r.shops).toBe(2); expect(r.list[0]).toMatchObject({ shop: 'Sip', day: '1 January 2027', href: '/receipt/1?t=tok-1' }); expect(r.list[1].href).toBeNull(); expect(r.list[2].refund).toBe(true)
    expect((await myReceipts('YOU')).list.map(x => x.id)).toEqual(['3']); expect(await myReceipts('NOBODY')).toEqual({ list: [], before: null, shops: 0 })
  })
  it('a long list goes on to another page, and a failed read is not an empty list', async () => {
    h.db.tables.pos_sales = Array.from({ length: PAGE + 5 }, (_, i) => sale('s' + i, 'A', 'me-a', { created_at: new Date(Date.UTC(2027, 0, 1) - i * 36e5).toISOString() })); const r = await myReceipts('ME'); expect(r.list).toHaveLength(PAGE); expect((await myReceipts('ME', r.before)).list).toHaveLength(5)
    h.db.fail['pos_sales:select'] = 'down'; await expect(myReceipts('ME')).rejects.toThrow('down')
  })
  it('who they are comes from the sign-in only', () => { const p = readFileSync('src/app/[slug]/receipts/page.tsx', 'utf8'); expect(p).toContain('myReceipts(session.identity_id'); expect(p).not.toMatch(/searchParams\??\.(?!before)/) })
})
describe('the walk-in brief', () => {
  const TZ = 'Australia/Melbourne', s = [{ id: 's1', customer_id: 'c', created_at: '2026-12-10T22:00:00Z', served_by: 'Ana' }, { id: 's2', customer_id: 'c', created_at: '2026-12-17T22:00:00Z', served_by: 'Ben ' }], items = [{ sale_id: 's1', product_name: 'Rye loaf', product_id: 'p1', quantity: 1 }]
  it('who served them last, and nothing when no name was on the sale', () => {
    const r = findRegulars(s, items, new Map([['c', 'Jess']]), 5, '2026-12-25', TZ); expect(r[0]).toMatchObject({ served_by: 'Ben', usual_id: 'p1' }); expect(renderRegulars(r, 5, 8, 2)).toContain('last in 7 days ago, served by Ben')
    expect(renderRegulars(findRegulars([s[0], { ...s[1], served_by: null }], items, new Map(), 5, '2026-12-25', TZ), 5, 8, 2)).not.toContain('served by')
  })
  it('whether their usual is in stock, in the shop’s one answer; silent for an item not counted', async () => {
    const reg = (): Regular[] => [{ customer_id: 'c', name: 'Jess', visits: 2, last_visit: '', days_since: 7, usual: 'Rye loaf', usual_id: 'p1' }]; const ask = async (p: object) => { h.db.tables.pos_products = [{ id: 'p1', business_id: 'A', name: 'Rye loaf', price: 1, status: 'active', track_stock: true, track_inventory: true, stock_quantity: 9, ...p }]; const l = reg(); await stockOfUsuals('A', l, TZ); return l[0].stock }
    h.db.tables.pos_sale_items = []; h.db.tables.pos_outlet_inventory = [{ business_id: 'A', product_id: 'p1', outlet_id: 'o', last_counted_at: new Date().toISOString() }]
    expect(await ask({})).toBe('in stock, counted today'); expect(await ask({ stock_quantity: 0 })).toBe('out of stock'); expect(await ask({ status: 'sold_out' })).toBe('sold out'); expect(await ask({ track_stock: false })).toBeUndefined()
    h.db.tables.pos_outlet_inventory = []; expect(await ask({})).toMatch(/so check the shelf/); h.db.fail['pos_products:select'] = 'down'; expect(await ask({})).toBe('stock not checked')
  })
})
