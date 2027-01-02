/** BEAT-THEM-2 — the order and roster on the rain card: only the rainy day's difference, drafts only, two people stay on, each can be put back. */
import { beforeEach, expect, it, vi } from 'vitest'
import { schemaDb, type SchemaDb } from '@/lib/testing/schema-db'
const h = vi.hoisted(() => ({ db: null as unknown as SchemaDb, week: null as never as { published: boolean; shifts: Array<Record<string, unknown>> } }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => h.db.from(t) } }))
vi.mock('@/lib/staff/roster-store', () => ({ readWeek: async () => ({ ...h.week, row: { outlet_id: 'o' } }), changeDraft: async (_d: unknown, _b: string, _w: string, _t: string, _o: string, edit: (s: unknown[]) => Promise<unknown[]>) => { if (h.week.published) return { ok: false, published: true, error: 'published' }; const n = await edit(h.week.shifts), changed = n !== h.week.shifts; h.week.shifts = n as never; return { ok: true, shifts: n, changed } } }))
vi.mock('@/lib/staff/shift-requests-store', () => ({ reprice: async (_b: string, s: unknown) => s, totalsFor: () => () => ({ total_hours: 0, total_cost_cents: 0 }) }))
import { changeOrder, changeShift, orderPlan, shiftPlan, undoRain } from './rain-changes'
import { hoursOnly, shorterShift, wetUnits, type RosterShift } from './rain-rules'

const B = '11111111-1111-4111-8111-111111111111', D = '2027-01-08', TZ = 'Australia/Melbourne', by = { user_id: null, name: 'x' }, L = '22222222-2222-4222-8222-222222222222'
const fridays = Array.from({ length: 10 }, (_, i) => new Date(Date.UTC(2026, 9, 30 + i * 7)).toISOString().slice(0, 10)).filter(d => d < D), rain = Object.fromEntries(fridays.map((d, i) => [d, i % 2 ? 0 : 8])), sell = Object.fromEntries(fridays.map((d, i) => [d, i % 2 ? 12 : 8]))
const sh = (id: string, who: string, a: string, z: string, o = {}): RosterShift => ({ id, staff_member_id: who, name: who, start: `${D}T${a}:00`, end: `${D}T${z}:00`, locked: false, absent: false, ...o }), three = [sh('1', 'Ann', '12:00', '21:00'), sh('2', 'Bo', '12:00', '21:00'), sh('3', 'Cy', '15:00', '20:00')]
beforeEach(() => {
  h.week = { published: false, shifts: three.map(s => ({ id: s.id, staff_member_id: s.staff_member_id, staff_name: s.name, start_time: s.start, end_time: s.end })) }
  h.db = schemaDb({ agent_settings: [], pos_purchase_orders: [{ id: 'o1', business_id: B, order_number: 'PO-1', status: 'draft', expected_date: D, subtotal: 90, tax_amount: 9, total: 99 }, { id: 'o2', business_id: B, order_number: 'PO-2', status: 'sent', expected_date: D }],
    pos_purchase_order_items: [{ id: L, order_id: 'o1', product_id: 'p', product_name: 'Iced tea', quantity_ordered: 30, unit_cost: 3, line_total: 90 }, { id: 'x', order_id: 'o2', product_id: 'p', product_name: 'Iced tea', quantity_ordered: 30, unit_cost: 3, line_total: 90 }],
    pos_purchase_order_lines: [],
    pos_sale_items: fridays.map(d => ({ product_id: 'p', product_name: 'Iced tea', quantity: sell[d], unit_price: 1, line_total: 1, pos_sales: { business_id: B, status: 'completed', created_at: d + 'T02:00:00Z' } })) })
})
it('only the rainy day’s four come off an order of thirty, and a sent order is not in it', async () => {
  const p = await orderPlan(B, D, fridays, rain, TZ); expect(p).toMatchObject([{ line_id: L, from: 30, to: 26, wet: 8, dry: 12, wet_days: 5 }]); const r = await changeOrder(B, D, p[0]); expect(r.ok).toBe(true); expect(h.db.tables.pos_purchase_order_items[0]).toMatchObject({ quantity_ordered: 26, line_total: 78 }); expect(h.db.tables.pos_purchase_orders[0]).toMatchObject({ subtotal: 78, total: 87, status: 'draft' })
  if (r.ok) expect(await undoRain(B, r.id, TZ, by)).toEqual({ ok: true }); expect(h.db.tables.pos_purchase_orders[0]).toMatchObject({ total: 99 }); if (r.ok) expect(await undoRain(B, r.id, TZ, by)).toMatchObject({ ok: false })
})
it('an order sent in between is left alone', async () => { const [c] = await orderPlan(B, D, fridays, rain, TZ); h.db.tables.pos_purchase_orders[0].status = 'sent'; expect(await changeOrder(B, D, c)).toMatchObject({ ok: false }); expect(h.db.tables.pos_purchase_order_items[0].quantity_ordered).toBe(30) })
it('too few wet days change nothing, and a day it sold none of counts', () => { expect(wetUnits(D, fridays.slice(2), sell, rain)).toBeNull(); expect(wetUnits(D, fridays, { ...sell, [fridays[0]]: 0, [fridays[2]]: 0, [fridays[4]]: 0 }, rain)).toMatchObject({ wet: 0, dry: 12 }) })
it('one shift ends sooner while two others stay, still three hours long, and only when it is really quiet', () => { expect(shorterShift(D, three, 1080, 1200, -30)).toEqual({ shift_id: '3', name: 'Cy', from: `${D}T20:00:00`, to: `${D}T18:00:00`, hours: 2 }); expect(shorterShift(D, three, 1080, 1200, -10)).toBeNull(); expect(shorterShift(D, three.slice(1), 1080, 1200, -30)).toBeNull(); expect(shorterShift(D, [three[0], three[1], sh('3', 'Cy', '17:30', '20:00')], 1080, 1200, -30)).toBeNull(); expect(shorterShift(D, [three[0], three[1], { ...three[2], locked: true }], 1080, 1200, -30)).toBeNull() })
it('a draft roster is changed and put back; a published one is a question to ask', async () => {
  const p = (await shiftPlan(B, D, 1080, 1200, -30, TZ, 'Sip'))!; expect(p.message).toBeNull(); const r = await changeShift(B, D, p, TZ, by); expect(r.ok).toBe(true); expect(h.week.shifts[2].end_time).toBe(`${D}T18:00:00`); if (r.ok) await undoRain(B, r.id, TZ, by); expect(h.week.shifts[2].end_time).toBe(`${D}T20:00:00`)
  h.week.published = true; const q = (await shiftPlan(B, D, 1080, 1200, -30, TZ, 'Sip'))!; expect(q.message).toContain('finish at 6:00 pm instead of 8:00 pm'); expect(await changeShift(B, D, q, TZ, by)).toMatchObject({ ok: false })
})
it('the rainy hours only', () => expect(hoursOnly([{ date: 'd', by_hour: { 17: 5, 18: 7, 19: 9, 20: 11 } }], 1080, 1200)).toEqual([{ date: 'd', revenue: 16 }]))

// Orders made on the order page keep their lines elsewhere, by the case or by the item.
const page = (o: Record<string, unknown>) => { h.db.tables.pos_purchase_order_items = []; h.db.tables.pos_purchase_order_lines = [{ id: L, business_id: B, order_id: 'o1', product_id: 'p', product_name: 'Iced tea', unit: 'item', quantity_cases: null, quantity_items: 30, quantity: 30, unit_cost: 3, confirmed_price: 3, last_purchase_price: null, total_cost: 90, line_total: 90, ...o }]; return h.db.tables.pos_purchase_order_lines[0] }
it('an order-page line by the item: four come off, its cost and the order follow, and it goes back', async () => {
  const l = page({}), [c] = await orderPlan(B, D, fridays, rain, TZ); expect(c).toMatchObject({ from: 30, to: 26 }); const r = await changeOrder(B, D, c); expect(l).toMatchObject({ quantity_items: 26, quantity: 26, total_cost: 78, line_total: 78, unit_cost: 3 }); expect(h.db.tables.pos_purchase_orders[0]).toMatchObject({ subtotal: 78, total: 87 })
  if (r.ok) expect(await undoRain(B, r.id, TZ, by)).toEqual({ ok: true }); expect(l).toMatchObject({ quantity: 30, line_total: 90 }); expect(h.db.tables.pos_purchase_orders[0]).toMatchObject({ subtotal: 90, total: 99 })
})
it('by the case: only a whole case comes off, loose ones stay, and one case is always left', async () => {
  const l = page({ unit: 'case', quantity_cases: 9, quantity_items: 1, quantity: 28, confirmed_price: 9, line_total: 84, total_cost: 84 }); h.db.tables.pos_purchase_orders[0].subtotal = 84
  const [c] = await orderPlan(B, D, fridays, rain, TZ); expect(c).toMatchObject({ from: 28, to: 25 }); const r = await changeOrder(B, D, c); expect(l).toMatchObject({ quantity_cases: 8, quantity_items: 1, quantity: 25, line_total: 75 }); if (r.ok) await undoRain(B, r.id, TZ, by); expect(l).toMatchObject({ quantity_cases: 9, quantity: 28, line_total: 84 })
  page({ unit: 'case', quantity_cases: 1, quantity_items: 0, quantity: 3 }); expect(await orderPlan(B, D, fridays, rain, TZ)).toEqual([])
  page({ unit: 'case', quantity_cases: 2, quantity_items: 0, quantity: 48 }); expect(await orderPlan(B, D, fridays, rain, TZ)).toEqual([])
})
it('a case of unknown size, a changed line and another shop are left alone', async () => {
  page({ unit: 'case', quantity_cases: 2, quantity_items: 0, quantity: null }); expect(await orderPlan(B, D, fridays, rain, TZ)).toEqual([])
  const l = page({}), [c] = await orderPlan(B, D, fridays, rain, TZ); l.quantity = 12; expect(await changeOrder(B, D, c)).toMatchObject({ ok: false }); l.quantity = 30; l.business_id = 'other'; expect(await changeOrder(B, D, c)).toMatchObject({ ok: false }); expect(l.quantity_items).toBe(30)
})
