/** MS-GROW 3 — M282, MB8: one answer for stock and tables, never a count to the public, unknown says ask the shop. */
import { readFileSync } from 'fs'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { schemaDb, type SchemaDb } from '@/lib/testing/schema-db'
const h = vi.hoisted(() => ({ db: null as unknown as SchemaDb, day: null as unknown }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => h.db.from(t) } }))
vi.mock('@/lib/booking/availability', () => ({ dayAvailability: async () => h.day }))
import { guardPublicReply, renderFacts, type PublicCatalogueItem } from '@/lib/aria/public-chat-guard'
import { stockAnswer, tableAnswer } from './answers'
import { askTable, freeToday, proveStock } from './answers-store'

const NOW = new Date('2027-01-08T02:00:00Z'), tz = 'Australia/Melbourne', at = (d: number) => new Date(NOW.getTime() - d * 864e5).toISOString()
describe('is it in stock', () => {
  it('in, with how lately it was checked: the newer of counted and sold', () => {
    expect(stockAnswer({ stock: 40, proof: { counted: at(1), sold: at(3) } }, NOW, tz)).toEqual({ state: 'in', short: 'in stock, counted yesterday', says: 'In stock, counted yesterday.' })
    expect(stockAnswer({ stock: 40, proof: { counted: at(9), sold: at(0) } }, NOW, tz).says).toBe('In stock, last sold today.'); expect(stockAnswer({ stock: 2, proof: { counted: at(9), sold: null } }, NOW, tz).says).toBe('In stock but nearly gone, counted on 30 December. Ask the shop before you come in for it.')
  })
  it('a record nobody has checked lately, one that could not be read, and an item not counted here all say ask', () => {
    for (const i of [{ stock: 40, proof: { counted: at(15), sold: null } }, { stock: 40, proof: null }, { stock: null }, { stock: undefined, proof: { counted: at(0), sold: at(0) } }]) { const a = stockAnswer(i, NOW, tz); expect(a.state).toBe('ask'); expect(a.says).toMatch(/ask the shop/i) }
  })
  it('out', () => { expect(stockAnswer({ soldOut: true, stock: 40 }).state).toBe('out'); expect(stockAnswer({ stock: 0 }).state).toBe('out'); expect(stockAnswer({ stock: -3 }).state).toBe('out') })
  it('no count ever reaches the public, whatever the owner chose', () => {
    const item: PublicCatalogueItem = { name: 'Oat milk', kind: 'product', priceCents: 450, stock: 737, proof: { counted: new Date().toISOString(), sold: null } }
    for (const stockVisibility of ['exact', 'levels', 'in_out', 'hide', 'odd']) { const t = renderFacts([item], { showPrices: false, stockVisibility, showOutOfStock: true }, { wantPrice: false, wantStock: true }); expect(t).not.toContain('737') }
    expect(guardPublicReply({ message: 'oat milk in stock?', modelReply: 'Yes, 700 left in stock.', catalogue: [item], policy: { showPrices: true, stockVisibility: 'in_out', showOutOfStock: true } }).reply).toBe('From our live list:\n• Oat milk — A$4.50 · in stock, counted today')
  })
  it('the item page, the home page and the kiosk keep the count on the server', () => {
    expect(readFileSync('src/app/[slug]/item/[id]/page.tsx', 'utf8')).toMatch(/const \{ stock_quantity, track_stock, track_inventory, \.\.\.bare \}/); expect(readFileSync('src/app/[slug]/page.tsx', 'utf8')).toMatch(/\.map\(\(\{ track_stock, track_inventory, stock_quantity, \.\.\.p \}\)/)
    expect(readFileSync('src/app/api/public/instore/chat/route.ts', 'utf8')).not.toMatch(/^\s+stock: (qty|Number\(p\.stock_quantity \?\? 0\)),/m)
  })
})
describe('the reads', () => {
  const cat = (): PublicCatalogueItem[] => [{ id: 'p1', name: 'Oat milk', kind: 'product', priceCents: 1, stock: 9 }, { id: 'p2', name: 'Rye loaf', kind: 'product', priceCents: 1, stock: 9 }]
  beforeEach(() => { h.db = schemaDb({ pos_outlet_inventory: [{ business_id: 'b', product_id: 'p1', outlet_id: 'o1', last_counted_at: '2026-12-01T00:00:00Z' }, { business_id: 'b', product_id: 'p1', outlet_id: 'o2', last_counted_at: '2027-01-02T00:00:00Z' }], pos_sale_items: [] }) })
  it('only for the items asked about', async () => { const c = cat(); await proveStock('b', 'do you have oat milk', c, tz); expect(c[0].proof).toEqual({ counted: '2027-01-02T00:00:00Z', sold: null }); expect(c[1].proof).toBeUndefined() })
  it('a failed read is not a yes', async () => { h.db.fail['pos_sale_items:select'] = 'down'; const c = cat(); await proveStock('b', 'oat milk', c, tz); expect(c[0].proof).toBeNull(); expect(stockAnswer(c[0]).state).toBe('ask') })
})
describe('is a table free', () => {
  const T = (...free: string[]) => ({ open: true, times: ['17:00', '17:30', '18:00', '18:30', '19:00'].map(time => ({ time, available: free.includes(time) })) }), ask = { date: '2027-01-08', time: '18:00', party: 4 }
  it('yes, no with the nearest times, none left, shut, and could not check', () => {
    expect(tableAnswer(T('18:00'), ask)).toEqual({ state: 'free', near: [], says: 'There is a table for 4 on Friday 8 January at 6:00 pm.' })
    expect(tableAnswer(T('17:00', '19:00', '18:30'), ask)).toMatchObject({ state: 'taken', near: ['17:00', '18:30', '19:00'], says: expect.stringContaining('5:00 pm, 6:30 pm or 7:00 pm') })
    expect(tableAnswer(T(), ask)).toMatchObject({ state: 'taken', near: [] }); expect(tableAnswer({ open: false, times: [] }, ask).state).toBe('shut'); expect(tableAnswer(null, ask)).toMatchObject({ state: 'ask', says: expect.stringContaining('ask the shop') })
  })
  it('a day that cannot be read is never "free"', async () => { h.day = { ok: false, error: 'x', status: 500 }; expect((await askTable('b', ask)).state).toBe('ask'); expect(await freeToday('b', tz)).toEqual([]) })
})
