/** BEAT-THEM-1 — two items with different histories get different suggestions, none goes under the floor, and what is not known changes nothing. */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { schemaDb, type SchemaDb } from '@/lib/testing/schema-db'
const h = vi.hoisted(() => ({ db: null as unknown as SchemaDb }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => h.db.from(t) } }))
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Melbourne' }))
vi.mock('@/lib/inventory/outlet-stock', () => ({ resolveOutletId: async () => null, adjustOutletStock: async () => ({}) }))
vi.mock('@/lib/inventory/resolve-cost', () => ({ resolveCostBatch: async () => new Map([['pie', { cost: 2 }], ['bun', { cost: 1 }]]), resolveCostFor: async () => ({ cost: null }) }))
import { supabaseAdmin } from '@/lib/supabase-admin'
import { proposeMarkdowns } from './fresh'
import { lastNight, loadLearning, markDown, saveFloor, stepsNow } from './markdown-learning'
import { markdownDays, mostOff, suggestDiscount, type MarkdownDay } from './markdown-learning-rules'

const B = '11111111-1111-4111-8111-111111111111'
const days = (pct: number, wasted: number[]): MarkdownDay[] => wasted.map((w, i) => ({ product_id: 'x', date: '2026-12-' + String(10 + i), pct, sold: 3, wasted: w }))
const item = { rulePct: 50, price: 10, cost: 2, gstFree: false, minPrice: null }, on = { floorPct: 10, wasteDays: 9 }
describe('the suggestion', () => {
  it('the smallest that cleared, three times or more', () => { expect(suggestDiscount(item, [...days(20, [0, 0, 0]), ...days(50, [0, 0, 0])], on)).toMatchObject({ pct: 20, basis: 'learned' }); expect(suggestDiscount(item, days(20, [0, 0]), on)).toMatchObject({ pct: 50, basis: 'rule' }); expect(suggestDiscount(item, days(20, [0, 1, 0]), on)).toMatchObject({ pct: 50, basis: 'rule' }) })
  it('more than the rule only when the rule was tried and did not do it', () => { const i = { ...item, rulePct: 20 }; expect(suggestDiscount(i, days(50, [0, 0, 0]), on).pct).toBe(20); expect(suggestDiscount(i, [...days(20, [2, 1, 2]), ...days(50, [0, 0, 0])], on)).toMatchObject({ pct: 50, basis: 'learned' }) })
  it('never under the floor, nor under the lowest price on the item', () => { expect(mostOff({ ...item, cost: 6 }, 10)).toBe(26); expect(suggestDiscount({ ...item, cost: 6 }, [], on)).toMatchObject({ pct: 26, basis: 'floor' }); expect(suggestDiscount({ ...item, cost: 9.5 }, [], on)).toMatchObject({ pct: 0, basis: 'floor' }); expect(mostOff({ ...item, minPrice: 9 }, 10)).toBe(10); expect(10 * (1 - 0.26) / 1.1 * 0.9).toBeGreaterThanOrEqual(6 * 0.9) })
  it('no floor, no cost or little waste recorded: the rule stands and says why', () => { const d = days(20, [0, 0, 0]); for (const s of [suggestDiscount(item, d, { ...on, floorPct: null }), suggestDiscount({ ...item, cost: null }, d, on), suggestDiscount(item, d, { ...on, wasteDays: 2 })]) { expect(s).toMatchObject({ pct: 50, basis: 'rule' }); expect(s.why).toMatch(/Your own rule/) } })
  it('a sale before the rule begins is not a markdown; waste the next day counts', () => { const l = { product_id: 'x', quantity: 2, unit_price: 5, original_unit_price: 10, discount_percent: 0, line_total: 10, date: '2026-12-10' }; expect(markdownDays([{ ...l, minute: 600 }, { ...l, minute: 1000 }], [{ product_id: 'x', quantity: 1, date: '2026-12-11' }], () => 960, () => '2026-12-11')).toEqual([{ product_id: 'x', date: '2026-12-10', pct: 50, sold: 2, wasted: 1 }]) })
})
describe('from the till and the waste record', () => {
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Australia/Melbourne' }), back = (n: number) => { const d = new Date(today + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() - n); return d.toISOString().slice(0, 10) }, evening = (n: number) => back(n) + 'T07:30:00Z' /* 5:30 or 6:30 pm there */
  const sale = (pid: string, n: number, off: number, q = 2) => ({ product_id: pid, product_name: pid, quantity: q, unit_price: 10, original_unit_price: null, discount_percent: off, line_total: 10 * q * (1 - off / 100), 'pos_sales.business_id': B, 'pos_sales.status': 'completed', 'pos_sales.created_at': evening(n), pos_sales: { business_id: B, status: 'completed', created_at: evening(n) } })
  beforeEach(() => { h.db = schemaDb({
    agent_settings: [], pos_eod_markdown_rules: [{ business_id: B, name: 'Close', trigger_time: '16:00', discount_pct: 50, category_id: null, days_of_week: [0, 1, 2, 3, 4, 5, 6], is_active: true }],
    pos_products: [{ id: 'pie', business_id: B, name: 'Pie', price: 10, category_id: null, gst_exempt: false, min_price: null }, { id: 'bun', business_id: B, name: 'Bun', price: 10, category_id: null, gst_exempt: false, min_price: null }],
    pos_product_batches: ['pie', 'bun'].map(product_id => ({ business_id: B, product_id, outlet_id: 'o', quantity_received: 9, quantity_remaining: 4, expiry_tracked: true, expiry_date: today })),
    pos_sale_items: [3, 6, 9].flatMap(n => [sale('pie', n, 20), sale('bun', n, 20)]).concat([sale('pie', 1, 20)]),
    pos_waste_log: [3, 6, 9, 12, 15].map(n => ({ business_id: B, product_id: 'bun', product_name: 'Bun', quantity: 1, recorded_at: evening(n) })),
  }) })
  it('until the owner chooses a margin nothing changes; then the pie drops to 20% and the bun does not', async () => {
    const before = (await proposeMarkdowns(supabaseAdmin as never, B, null)).proposals; expect(before.map(p => [p.name, p.discount_pct, p.basis])).toEqual([['Pie', 50, 'rule'], ['Bun', 50, 'rule']])
    await saveFloor(B, 10); expect(await loadLearning(B)).toEqual({ floor_pct: 10, marks: [] }); const after = (await proposeMarkdowns(supabaseAdmin as never, B, null)).proposals; expect(after.map(p => [p.name, p.discount_pct, p.marked_price, p.basis])).toEqual([['Pie', 20, 8, 'learned'], ['Bun', 50, 5, 'rule']])
  })
  it('waste that cannot be read is not read as none', async () => { await saveFloor(B, 10); h.db.fail['pos_waste_log:select'] = 'down'; const p = (await proposeMarkdowns(supabaseAdmin as never, B, null)).proposals; expect(p.map(x => x.discount_pct)).toEqual([50, 50]); expect(p[0].why).toContain('could not be read') })
  it('this minute: the same weekday decides, a day it sold none of counts, and what staff marked is watched', async () => {
    const TZ = 'Australia/Melbourne', NOW = new Date('2027-01-08T03:00:00Z') /* Friday 2 pm */, at = (d: string, h: string) => `${d}T${h}:00Z`, line = (d: string, h: string, q: number, off = 0) => ({ product_id: 'pie', product_name: 'Pie', quantity: q, unit_price: 10, discount_percent: off, line_total: 0, pos_sales: { business_id: B, status: 'completed', created_at: at(d, h) } })
    h.db.tables.business_hours = [{ business_id: B, day_of_week: 5, open_time: '08:00', close_time: '18:00', is_closed: false }]; h.db.tables.pos_outlet_inventory = [{ business_id: B, product_id: 'pie', outlet_id: 'o', items_on_hand: 9 }]
    h.db.tables.pos_sales = ['2027-01-01', '2026-12-25', '2026-12-18', '2026-12-11'].map(d => ({ business_id: B, status: 'completed', created_at: at(d, '04:00'), total_amount: 1 })); h.db.tables.pos_sale_items = [line('2027-01-01', '04:00', 4), line('2027-01-01', '00:00', 9), line('2026-12-25', '05:00', 4), line('2026-12-11', '04:00', 4)]
    const ask = async (now: Date) => (await stepsNow(B, [{ product_id: 'pie', left: 12, most: 50, rule: '16:00' }], (await loadLearning(B)).marks, TZ, now)).get('pie'); expect(await ask(NOW)).toMatchObject({ do: 'start', pct: 15, why: expect.stringContaining('About 3 usually sell between now and 6:00 pm, and 9 are left') })
    await markDown(B, 'pie', 15, NOW); h.db.tables.pos_sale_items.push(line('2027-01-08', '03:30', 1, 15)); expect(await ask(new Date('2027-01-08T03:20:00Z'))).toMatchObject({ do: 'keep' }); expect(await ask(new Date('2027-01-08T04:00:00Z'))).toMatchObject({ do: 'deepen', pct: 35 })
  })
  it('last night: sold, taken and what was left', async () => expect((await lastNight(B)).items).toEqual([{ product_id: 'pie', name: 'Pie', pct: 20, sold: 2, wasted: 0, taken: 16, kept: 10.55 }]))
})
