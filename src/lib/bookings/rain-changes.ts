/**
 * BEAT-THEM-2 — the roster and order side of the rain plan. It changes an order only while it is a draft, and a roster only before it is published: a sent order and
 * hours somebody was promised are theirs to talk about, so those come with words to say instead. Each change is pressed on its own and can be put back. Server only.
 */
import { randomUUID } from 'node:crypto'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { allRows, allRowsFor, readAllFor } from '@/lib/pos/read-all'
import { keepOnLine, type OrderLineFigures } from '@/lib/orders/case-lines'
import { addDaysYmd, toAESTStart, wallClockReader } from '@/lib/date-au'
import { changeDraft, readWeek } from '@/lib/staff/roster-store'
import { mondayOf } from '@/lib/staff/schedule-week'
import { reprice, totalsFor } from '@/lib/staff/shift-requests-store'
import type { RainChange } from './make-room-rules'
import { orderChanges, shorterShift, wetUnits, type OrderChange, type OrderLine, type ShiftChange } from './rain-rules'
import { changeMoves, loadMoves } from './table-moves'
import { clock } from './waitlist-rules'

/** How many are in one case on this line: what is left after its loose items, shared over its cases. NaN when it does not say. */
const packOf = (l: { quantity_cases?: unknown; quantity_items?: unknown; quantity?: unknown }) => (Number(l.quantity) - (Number(l.quantity_items) || 0)) / Number(l.quantity_cases)
/** Draft orders that arrive on the day, or the day before. */
async function draftLines(bid: string, date: string): Promise<OrderLine[]> {
  const o = await allRows(supabaseAdmin.from('pos_purchase_orders').select('id, order_number, expected_date').eq('business_id', bid).eq('status', 'draft').gte('expected_date', addDaysYmd(date, -1)).lte('expected_date', date).order('id')); if (o.error) throw new Error('orders read failed: ' + o.error.message)
  const orders = new Map(((o.data ?? []) as Array<{ id: string; order_number: string | null }>).map(x => [x.id, x.order_number ?? 'Draft order'])); if (!orders.size) return []
  const ids = [...orders.keys()], [l, p] = await Promise.all([
    allRowsFor(ids, some => supabaseAdmin.from('pos_purchase_order_items').select('id, order_id, product_id, product_name, quantity_ordered').in('order_id', some).order('id')),
    // The order page keeps its lines here, by the case or by the item.
    allRowsFor(ids, some => supabaseAdmin.from('pos_purchase_order_lines').select('id, order_id, product_id, product_name, unit, quantity_cases, quantity_items, quantity').eq('business_id', bid).in('order_id', some).order('id')),
  ]); if (l.error || p.error) throw new Error('order lines read failed: ' + (l.error ?? p.error)!.message)
  const line = (x: { id: string; order_id: string; product_id: string | null; product_name: string }, qty: number, pack?: number): OrderLine[] => (x.product_id && qty > 0 ? [{ id: x.id, order_id: x.order_id, order: orders.get(x.order_id)!, product_id: x.product_id, name: x.product_name, qty, ...(pack ? { pack } : {}) }] : [])
  return [
    ...((l.data ?? []) as Array<{ id: string; order_id: string; product_id: string | null; product_name: string; quantity_ordered: number | null }>).flatMap(x => line(x, Number(x.quantity_ordered))),
    // A case with an unknown size says nothing about units, so it is left out.
    ...((p.data ?? []) as Array<{ id: string; order_id: string; product_id: string | null; product_name: string; unit: string | null; quantity_cases: number | null; quantity_items: number | null; quantity: number | null }>).flatMap(x => { const qty = Number(x.quantity); if (x.unit === 'item') return line(x, qty); const pack = packOf(x); return Number.isInteger(pack) && pack > 0 ? line(x, qty, pack) : [] }),
  ]
}
export async function orderPlan(bid: string, date: string, traded: string[], rain: Record<string, number | null>, tz: string): Promise<OrderChange[]> {
  const lines = await draftLines(bid, date), ids = [...new Set(lines.map(l => l.product_id))]; if (!ids.length || !traded.length) return []
  const sold = await readAllFor<{ product_id: string; quantity: number | null; pos_sales: { created_at: string } | Array<{ created_at: string }> }>(ids, (some, a, z) => supabaseAdmin.from('pos_sale_items').select('product_id, quantity, pos_sales!inner(business_id, status, created_at)').eq('pos_sales.business_id', bid).eq('pos_sales.status', 'completed').gte('pos_sales.created_at', toAESTStart(traded[0], tz)).in('product_id', some).order('id').range(a, z))
  const wall = wallClockReader(tz), by = new Map<string, Record<string, number>>(); for (const s of sold) { const d = wall((Array.isArray(s.pos_sales) ? s.pos_sales[0] : s.pos_sales).created_at).toISOString().slice(0, 10), m = by.get(s.product_id) ?? {}; m[d] = (m[d] ?? 0) + (Number(s.quantity) || 0); by.set(s.product_id, m) }
  return orderChanges(lines, new Map(ids.map(id => { const m = by.get(id) ?? {}, first = Object.keys(m).sort()[0]; return [id, first ? wetUnits(date, traded.filter(d => d >= first), m, rain) : null] })))
}
export interface ShiftPlan extends ShiftChange { published: boolean; message: string | null }
export async function shiftPlan(bid: string, date: string, from: number, to: number, pct: number | null, tz: string, shop: string): Promise<ShiftPlan | null> {
  if (pct === null) return null
  const w = await readWeek(supabaseAdmin, bid, mondayOf(date), tz), c = shorterShift(date, w.shifts.filter(s => s.start_time.slice(0, 10) === date).map(s => ({ id: s.id, staff_member_id: s.staff_member_id, name: s.staff_name, start: s.start_time, end: s.end_time, locked: !!s.locked, absent: !!s.absent })), from, to, pct); if (!c) return null
  return { ...c, published: w.published, message: w.published ? `Hi ${c.name.split(' ')[0]}, it's ${shop}. Rain is forecast on ${new Date(date + 'T12:00:00Z').toLocaleDateString('en-AU', { weekday: 'long', timeZone: 'UTC' })} and it may be quiet. Would you be happy to finish at ${clock(c.to.slice(11, 16))} instead of ${clock(c.from.slice(11, 16))}? It is fine to say no.` : null }
}

type Done = { ok: true; id: string } | { ok: false; error: string }
const CHANGED = 'This changed just now, so nothing was done. Look again.'
const keep = async (bid: string, c: Omit<RainChange, 'id' | 'undone_at'>): Promise<Done> => { const e: RainChange = { ...c, id: randomUUID(), undone_at: null }; await changeMoves(bid, d => ({ doc: { ...d, rain: [...d.rain, e].slice(-40) } })); return { ok: true, id: e.id } }

/** The same for a line made on the order page. Cases stay whole, and its cost is worked out the way that page does it. */
async function setPageLine(bid: string, lineId: string, from: number, to: number): Promise<boolean> {
  const l = await supabaseAdmin.from('pos_purchase_order_lines').select('id, order_id, unit, quantity_cases, quantity_items, quantity, unit_cost, total_cost, confirmed_price, last_purchase_price, line_total').eq('id', lineId).eq('business_id', bid).maybeSingle(); if (l.error) throw new Error(l.error.message)
  const line = l.data as (OrderLineFigures & { order_id: string; unit: string | null; quantity_cases: number | null; quantity: number | null; line_total: number | null }) | null; if (!line || Number(line.quantity) !== from) return false
  const o = await supabaseAdmin.from('pos_purchase_orders').select('id, subtotal, tax_amount').eq('id', line.order_id).eq('business_id', bid).eq('status', 'draft').maybeSingle(); if (o.error) throw new Error(o.error.message)
  if (!o.data) return false
  const byItem = line.unit === 'item', loose = Number(line.quantity_items) || 0, size = byItem ? 1 : packOf(line); if (!Number.isInteger(size) || size < 1 || (!byItem && (to <= loose || (to - loose) % size))) return false
  const count = byItem ? { quantity_items: to, ...(Number(line.quantity_cases) ? { quantity_cases: 0 } : {}) } : { quantity_cases: (to - loose) / size }, next = keepOnLine({ ...line, ...count }, byItem ? null : size)
  const u = await supabaseAdmin.from('pos_purchase_order_lines').update({ ...count, ...next, updated_at: new Date().toISOString() }).eq('id', lineId).eq('business_id', bid).eq('quantity', from).select('id').maybeSingle(); if (u.error) throw new Error(u.error.message)
  if (!u.data) return false
  // That page adds its lines up itself. An order that also carries a subtotal keeps it true.
  const head = o.data as { subtotal: number | null; tax_amount: number | null }, was = Number(line.line_total ?? line.total_cost), now = Number(next.line_total)
  if (!Number(head.subtotal) || !Number.isFinite(was) || !Number.isFinite(now)) return true
  const sub = Math.round((Number(head.subtotal) + now - was) * 100) / 100, t = await supabaseAdmin.from('pos_purchase_orders').update({ subtotal: sub, total: Math.round((sub + (Number(head.tax_amount) || 0)) * 100) / 100 }).eq('id', line.order_id).eq('business_id', bid).eq('status', 'draft').select('id').maybeSingle()
  if (t.error) throw new Error(t.error.message)
  return true
}
/** One line of a draft order. The order's own total follows; nothing is sent. */
async function setLine(bid: string, lineId: string, from: number, to: number): Promise<boolean> {
  const l = await supabaseAdmin.from('pos_purchase_order_items').select('id, order_id, quantity_ordered, unit_cost').eq('id', lineId).maybeSingle(); if (l.error) throw new Error(l.error.message)
  const line = l.data as { order_id: string; quantity_ordered: number | null; unit_cost: number | null } | null; if (!line) return setPageLine(bid, lineId, from, to)
  if (Number(line.quantity_ordered) !== from) return false
  const o = await supabaseAdmin.from('pos_purchase_orders').select('id, tax_amount').eq('id', line.order_id).eq('business_id', bid).eq('status', 'draft').maybeSingle(); if (o.error) throw new Error(o.error.message)
  if (!o.data) return false
  const u = await supabaseAdmin.from('pos_purchase_order_items').update({ quantity_ordered: to, line_total: line.unit_cost == null ? null : Math.round(Number(line.unit_cost) * to * 100) / 100 }).eq('id', lineId).eq('quantity_ordered', from).select('id').maybeSingle(); if (u.error) throw new Error(u.error.message)
  if (!u.data) return false
  const all = await allRows(supabaseAdmin.from('pos_purchase_order_items').select('id, line_total').eq('order_id', line.order_id).order('id')); if (all.error) throw new Error(all.error.message)
  let sub = 0; for (const x of (all.data ?? []) as Array<{ line_total: number | null }>) sub += Number(x.line_total) || 0
  sub = Math.round(sub * 100) / 100; const t = await supabaseAdmin.from('pos_purchase_orders').update({ subtotal: sub, total: Math.round((sub + (Number((o.data as { tax_amount: number | null }).tax_amount) || 0)) * 100) / 100 }).eq('id', line.order_id).eq('business_id', bid).eq('status', 'draft').select('id').maybeSingle()
  if (t.error) throw new Error(t.error.message)
  return true
}
export async function changeOrder(bid: string, date: string, c: OrderChange): Promise<Done> { return (await setLine(bid, c.line_id, c.from, c.to)) ? keep(bid, { date, kind: 'order', ref: c.line_id, was: String(c.from), now: String(c.to) }) : { ok: false, error: CHANGED } }

async function setEnd(bid: string, date: string, shiftId: string, from: string, to: string, tz: string, by: { user_id: string | null; name: string }): Promise<{ ok: boolean; error: string }> {
  const week = mondayOf(date), site = (await readWeek(supabaseAdmin, bid, week, tz)).row?.outlet_id ?? null
  const r = await changeDraft(supabaseAdmin, bid, week, tz, site, async shifts => { const s = shifts.find(x => x.id === shiftId && x.end_time.slice(0, 16) === from.slice(0, 16)); if (!s) return shifts; const next = await reprice(bid, { ...s, end_time: to }, shifts.filter(x => x !== s)); return shifts.map(x => (x === s ? next : x)) }, totalsFor(tz), by)
  return !r.ok ? { ok: false, error: r.error } : r.changed ? { ok: true, error: '' } : { ok: false, error: CHANGED }
}
export async function changeShift(bid: string, date: string, c: ShiftPlan, tz: string, by: { user_id: string | null; name: string }): Promise<Done> {
  if (c.published) return { ok: false, error: 'That roster is published, so ask them first.' }
  const r = await setEnd(bid, date, c.shift_id, c.from, c.to, tz, by); return r.ok ? keep(bid, { date, kind: 'shift', ref: c.shift_id, was: c.from, now: c.to }) : { ok: false, error: r.error }
}
export async function undoRain(bid: string, id: string, tz: string, by: { user_id: string | null; name: string }): Promise<{ ok: true } | { ok: false; error: string }> {
  const c = (await loadMoves(bid)).rain.find(x => x.id === id && !x.undone_at); if (!c) return { ok: false, error: 'This was already put back.' }
  const ok = c.kind === 'order' ? await setLine(bid, c.ref, Number(c.now), Number(c.was)) : (await setEnd(bid, c.date, c.ref, c.now, c.was, tz, by)).ok
  if (!ok) return { ok: false, error: c.kind === 'order' ? 'The order was changed or sent since, so it was left alone.' : 'The roster was changed or published since, so it was left alone.' }
  await changeMoves(bid, d => ({ doc: { ...d, rain: d.rain.map(x => (x.id === id ? { ...x, undone_at: new Date().toISOString() } : x)) } })); return { ok: true }
}
