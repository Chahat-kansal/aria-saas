/**
 * POS-2 — open tables and tabs: a bill that is still open, on the server.
 *
 * WHERE IT LIVES (no new tables)
 *  - the bill: a pos_sales row, status 'draft' (or 'partial_paid'), source 'open_bill'. Neither status is revenue.
 *  - its lines: pos_sale_items rows with NO business_id until the bill is paid. About twenty readers add up
 *    pos_sale_items by business_id without looking at the sale's status; an unpaid coffee must not be a sold one.
 *    The sale it belongs to says whose it is.
 *  - what the kitchen has: a pos_kds_tickets row whose id IS the line's id. A line can therefore be sent once,
 *    whoever presses the button and however often. A line without a ticket is on hold.
 *
 * TWO DEVICES never lose a line: lines get their id on the device, are only ever added (never replaced as a
 * list), and every request can be repeated. Quantity changes say what the quantity was.
 *
 * Paying is createSale(): the bill's own row becomes the completed sale, on the day it is paid.
 */
import { allRows } from '@/lib/pos/read-all'
import { createHash } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { buildTickets, type KitchenItem } from '@/lib/pos/kds-fire'
import { joinTables, nameWithoutOptions, optionTexts } from '@/lib/pos/kitchen-text'
import { DAY_SKU, addUp } from '@/lib/pos/sale-lines'
import { isOpen, MOVED_BILL, OPEN_BILL, OPEN_STATES } from '@/lib/pos/open-bill-kind'
import { dayLines, dayNow } from '@/lib/pos/day-surcharge'
import { readDaySurcharge } from '@/lib/pos/day-surcharge-server'
import { writeAuditLog } from '@/lib/pos/check-permission'

export { isOpen, OPEN_BILL, OPEN_STATES } from '@/lib/pos/open-bill-kind'
/** The final payments of a bill start here; the part payments before them have no line number. */
export const FINAL_LINE_NO = 100
/** Marks money taken before the bill was finished, and on which register. */
export const PART_REF = 'part:'

type Db = SupabaseClient
type Row = Record<string, unknown>
const db = () => supabaseAdmin as unknown as Db
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
export const isUuid = (v: unknown): v is string => typeof v === 'string' && UUID.test(v)
const catalogueId = (id: unknown): string | null => (isUuid(id) || (typeof id === 'string' && id && !id.startsWith('custom-')) ? id as string : null)
const r2 = (n: number) => Math.round(n * 100) / 100
/** The same input gives the same id, so a repeated request finds what the first one wrote. */
export function idFrom(...parts: string[]): string {
  const h = createHash('sha256').update(parts.join('|')).digest('hex')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`
}

/** A refusal is a sentence for the person at the till. Anything thrown that is not one is a fault to retry. */
export class BillRefused extends Error { constructor(message: string, readonly status = 422, readonly code?: string) { super(message) } }
const must = <T,>(r: { data: T; error: { message: string } | null }): T => { if (r.error) throw new Error(r.error.message); return r.data }

export interface NewLine {
  id: string; product_id?: string | null; product_name: string; product_sku?: string | null
  quantity: number; unit_price: number; discount_percent?: number | null; tax_rate?: number | null; tax_code_id?: string | null
  modifiers?: unknown[] | null; item_notes?: string | null; variant_id?: string | null; variant_name?: string | null
  seat_number?: number | null; course?: number | null
  /** Keep it on the bill, do not send it to the kitchen yet. */
  hold?: boolean | null
}
export interface BillHead { id: string; status: string; sale_number: string | null; table_id: string | null; customer_name: string | null; parent_sale_id: string | null; outlet_id: string | null; source: string | null; created_at: string; notes: string | null; cover_count: number | null; served_by: string | null; customer_id: string | null; order_type: string | null; void_reason: string | null }
const HEAD = 'id, status, sale_number, table_id, customer_name, parent_sale_id, outlet_id, source, created_at, notes, cover_count, served_by, customer_id, order_type, void_reason'
const LINE = 'id, sale_id, product_id, product_name, product_sku, quantity, unit_price, discount_percent, tax_rate, tax_code_id, line_total, modifiers, item_notes, seat_number, course, variant_id, variant_name, created_at'
export interface BillLine { id: string; sale_id: string; product_id: string | null; product_name: string; product_sku: string | null; quantity: number; unit_price: number; discount_percent: number | null; tax_rate: number | null; tax_code_id: string | null; line_total: number; modifiers: unknown[] | null; item_notes: string | null; seat_number: number | null; course: number | null; variant_id: string | null; variant_name: string | null; created_at: string }

const worth = (l: { quantity: number; unit_price: number; discount_percent?: number | null }) => r2(Number(l.unit_price) * Number(l.quantity) * (1 - (Number(l.discount_percent) || 0) / 100))
/** "4" → "Table 4"; "Window" stays "Window". */
export const tableName = (t: { display_name?: string | null; name?: string | null; table_number?: string | null } | null | undefined): string | null => {
  const n = String(t?.display_name || t?.name || t?.table_number || '').trim()
  return n ? (/^\d+[a-z]?$/i.test(n) ? 'Table ' + n : n) : null
}

async function head(biz: string, id: string): Promise<BillHead | null> {
  return must(await db().from('pos_sales').select(HEAD).eq('id', id).eq('business_id', biz).maybeSingle()) as BillHead | null
}
/** The bill as it is now: a joined bill leads to the one it was joined into. Null when it is paid or closed. */
export async function findOpen(biz: string, id: string): Promise<BillHead | null> {
  let at: string | null = id
  for (let hop = 0; at && hop < 6; hop++) {
    const h = await head(biz, at)
    if (isOpen(h)) return h
    at = h?.source === MOVED_BILL ? h.parent_sale_id : null
  }
  return null
}
async function table(biz: string, id: string | null | undefined) {
  if (!isUuid(id)) return null
  return must(await db().from('pos_tables').select('id, name, table_number, display_name, current_sale_id, status').eq('id', id).eq('business_id', biz).maybeSingle()) as { id: string; name: string | null; table_number: string | null; display_name: string | null; current_sale_id: string | null; status: string } | null
}
/** The unpaid bill on a table, if there is one. */
export async function openBillOnTable(biz: string, tableId: string | null | undefined): Promise<BillHead | null> {
  const t = await table(biz, tableId)
  return t?.current_sale_id ? findOpen(biz, t.current_sale_id) : null
}
export async function linesOf(saleIds: string[]): Promise<BillLine[]> {
  if (saleIds.length === 0) return []
  const out: BillLine[] = []
  for (let i = 0; i < saleIds.length; i += 50) {
    const chunk = saleIds.slice(i, i + 50)
    for (let from = 0; ; from += 1000) {
      const rows = must(await db().from('pos_sale_items').select(LINE).in('sale_id', chunk).order('created_at', { ascending: true }).order('id').range(from, from + 999)) as unknown as BillLine[]
      out.push(...rows)
      if (rows.length < 1000) break
    }
  }
  return out.filter(l => Number(l.quantity) > 0)
}
/** Every table a bill is on: its own first, then the others that point at it. */
type Place = { id: string; name: string | null; table_number: string | null; display_name: string | null }
const ownFirst = <T extends { id: string }>(list: T[], own: string | null) => [...list.filter(t => t.id === own), ...list.filter(t => t.id !== own)]
async function tablesOf(biz: string, h: Pick<BillHead, 'id' | 'table_id'>): Promise<Place[]> {
  const on = must(await db().from('pos_tables').select('id, name, table_number, display_name').eq('business_id', biz).eq('current_sale_id', h.id).order('name', { ascending: true })) as Place[]
  const own = h.table_id && !on.some(t => t.id === h.table_id) ? await table(biz, h.table_id) as Place | null : null
  return ownFirst(own ? [own, ...on] : on, h.table_id)
}
async function label(biz: string, h: Pick<BillHead, 'id' | 'table_id' | 'customer_name'>): Promise<string> {
  const t = joinTables((await tablesOf(biz, h)).map(tableName))
  return t ? (h.customer_name ? `${t} · ${h.customer_name}` : t) : h.customer_name || 'Tab'
}

async function newHead(biz: string, id: string, o: { name?: string | null; table_id?: string | null; covers?: number | null; served_by?: string | null; outlet_id?: string | null; customer_id?: string | null; created_at?: string | null }): Promise<BillHead | null> {
  // The number is taken when the bill opens, so a sale rung up in between cannot be given the same one.
  const { count, error } = await db().from('pos_sales').select('id', { count: 'exact', head: true }).eq('business_id', biz)
  if (error) throw new Error(error.message)
  const ins = await db().from('pos_sales').insert({
    id, business_id: biz, status: 'draft', source: OPEN_BILL, sale_number: `POS-${String((count ?? 0) + 1).padStart(4, '0')}`,
    payment_method: 'other', order_type: 'dine_in', total_amount: 0, subtotal: 0, tax_amount: 0, discount_amount: 0,
    table_id: o.table_id ?? null, customer_name: o.name?.trim().slice(0, 60) || null, cover_count: o.covers ?? null,
    served_by: o.served_by ?? null, outlet_id: isUuid(o.outlet_id) ? o.outlet_id : null, customer_id: isUuid(o.customer_id) ? o.customer_id : null,
    ...(o.created_at ? { created_at: o.created_at } : {}),
  }).select(HEAD).single()
  if (ins.error?.code === '23505') return null // the same request, a moment ago
  return must(ins) as unknown as BillHead
}

/** Puts the bill on the table unless another unpaid bill got there first: then that one is the table's bill. */
async function claimTable(biz: string, tableId: string, billId: string): Promise<string> {
  for (let i = 0; i < 4; i++) {
    const t = await table(biz, tableId)
    if (!t || t.current_sale_id === billId) return billId
    const there = t.current_sale_id ? await findOpen(biz, t.current_sale_id) : null
    if (there && there.id !== billId) return there.id
    const now = new Date().toISOString()
    let q = db().from('pos_tables').update({ current_sale_id: billId, status: 'occupied', occupied_since: now, seated_at: now, updated_at: now }).eq('id', tableId).eq('business_id', biz)
    q = t.current_sale_id ? q.eq('current_sale_id', t.current_sale_id) : q.is('current_sale_id', null)
    if ((must(await q.select('id')) as Row[]).length > 0) return billId
  }
  throw new Error('This table is changing on another till. Try again.')
}
/** Every table that is on this bill is free again, but for the ones to keep. */
async function freeTables(biz: string, billId: string, keep: string[] = []) {
  const on = must(await db().from('pos_tables').select('id').eq('business_id', biz).eq('current_sale_id', billId)) as Array<{ id: string }>
  const go = on.map(t => t.id).filter(x => !keep.includes(x))
  if (go.length > 0) must(await db().from('pos_tables').update({ current_sale_id: null, status: 'available', occupied_since: null, seated_at: null, updated_at: new Date().toISOString() }).in('id', go).eq('business_id', biz).eq('current_sale_id', billId).select('id'))
}
/** The other tables of a party, on the same bill. One that has a bill of its own keeps it and is named in the answer. */
async function claimMore(biz: string, billId: string, ids: string[]): Promise<string[]> {
  const taken: string[] = []
  for (const x of new Set(ids)) { const t = await table(biz, x); if (t && await claimTable(biz, x, billId) !== billId) taken.push(tableName(t) ?? 'A table') }
  return taken
}
async function sayIn(biz: string, h: BillHead, reason: string, into: string | null) {
  must(await db().from('pos_sales').update({ status: 'draft', source: MOVED_BILL, internal_comment: reason, parent_sale_id: into, total_amount: 0, subtotal: 0, tax_amount: 0 }).eq('id', h.id).eq('business_id', biz).in('status', OPEN_STATES).select('id'))
}

/** Keeps the header's figures true for anything that shows them. The lines are what counts. */
async function refresh(biz: string, id: string) {
  const lines = await linesOf([id])
  const total = r2(addUp(lines, worth))
  const { error } = await db().from('pos_sales').update({ total_amount: total, subtotal: total, last_edited_at: new Date().toISOString() }).eq('id', id).eq('business_id', biz).in('status', OPEN_STATES)
  if (error) throw new Error(error.message)
}

const asRow = (l: NewLine, saleId: string, at: string): Row => ({
  id: l.id, sale_id: saleId, business_id: null, product_id: catalogueId(l.product_id), product_name: String(l.product_name).slice(0, 300), product_sku: l.product_sku ?? null,
  quantity: Number(l.quantity), unit_price: r2(Number(l.unit_price)), discount_percent: Number(l.discount_percent) || 0, tax_rate: l.tax_rate ?? 10, tax_code_id: l.tax_code_id ?? null,
  line_total: worth({ quantity: Number(l.quantity), unit_price: Number(l.unit_price), discount_percent: l.discount_percent }), modifiers: l.modifiers ?? [], item_notes: l.item_notes?.trim() || null,
  seat_number: l.seat_number ?? null, course: l.course ?? null, variant_id: l.variant_id ?? null, variant_name: l.variant_name ?? null, created_at: at,
})

/** Sends these lines to the kitchen. One that has been sent already is not sent again. */
export async function fireLines(biz: string, h: Pick<BillHead, 'id' | 'table_id' | 'customer_name' | 'outlet_id'>, lineIds: string[] | null, sendId: string, note?: string | null): Promise<number> {
  const lines = (await linesOf([h.id])).filter(l => l.product_sku !== DAY_SKU && (!lineIds || lineIds.includes(l.id)))
  if (lines.length === 0) return 0
  const where = await label(biz, h)
  const had = new Set((must(await db().from('pos_kds_tickets').select('id').in('id', lines.map(l => l.id))) as Array<{ id: string }>).map(t => t.id))
  const todo = lines.filter(l => !had.has(l.id))
  const productIds = [...new Set(todo.map(l => l.product_id).filter((x): x is string => !!x))]
  const products = productIds.length === 0 ? [] : must(await db().from('pos_products').select('id, kds_station, prep_time_seconds').in('id', productIds).eq('business_id', biz)) as Row[]
  const rows = buildTickets(todo as KitchenItem[], new Map(products.map(p => [String(p.id), p])), { business_id: biz, outlet_id: h.outlet_id, sale_id: h.id, table_label: where, order_note: note ?? null, everything: true }).map(r => ({ ...r, fired_at: new Date().toISOString() }))
  // Another till may be sending the same lines: the ids clash, and only the lines that are really new come back.
  const mine = rows.length === 0 ? [] : must(await db().from('pos_kds_tickets').upsert(rows, { onConflict: 'id', ignoreDuplicates: true }).select('id')) as Array<{ id: string }>
  // The kitchen page shows whole dockets. It gets this send's lines only: never what it already has.
  const shown = new Set((must(await db().from('pos_kds_orders').select('items').eq('sale_id', h.id).eq('business_id', biz)) as Array<{ items: unknown }>).flatMap(o => (Array.isArray(o.items) ? o.items : []) as Array<{ line_id?: string }>).map(i => i.line_id))
  const now = new Set(mine.map(m => m.id))
  // Ticketed by an earlier try of this same send that died before the docket: docket it now.
  const docket = lines.filter(l => !shown.has(l.id) && (now.has(l.id) || (lineIds?.includes(l.id) && had.has(l.id))))
  if (docket.length > 0) {
    const { error } = await db().from('pos_kds_orders').insert({
      id: idFrom(sendId, h.id), business_id: biz, sale_id: h.id, table_number: where, status: 'new', priority: 1, notes: note ?? null, created_at: new Date().toISOString(),
      items: docket.map(l => { const options = optionTexts(l.modifiers); return { line_id: l.id, name: nameWithoutOptions(l.product_name, options), qty: l.quantity, modifiers: options, ...(l.item_notes ? { special_instructions: l.item_notes } : {}), ...(l.course || l.seat_number ? { course: [l.course ? 'Course ' + l.course : '', l.seat_number ? 'Seat ' + l.seat_number : ''].filter(Boolean).join(' · ') } : {}) } }),
    })
    if (error && error.code !== '23505') throw new Error(error.message)
  }
  return mine.length
}

export interface AddInput { bill_id: string; send_id: string; table_id?: string | null; /** A party over several tables: the others. */ more_table_ids?: string[] | null; name?: string | null; covers?: number | null; served_by?: string | null; outlet_id?: string | null; customer_id?: string | null; note?: string | null; lines: NewLine[] }
export interface AddResult { bill_id: string; added: number; sent: number; /** The bill staff had open was paid in the meantime; these items are on a new one. */ on_new_bill: boolean; /** Tables asked for that already have another bill. */ tables_taken?: string[] }

/** Opens the bill if it is not there, adds the lines, sends the ones not on hold. Safe to repeat. */
export async function addToBill(biz: string, o: AddInput): Promise<AddResult> {
  if (!isUuid(o.bill_id) || !isUuid(o.send_id)) throw new BillRefused('This order could not be read.', 400)
  for (const l of o.lines) if (!isUuid(l.id) || !String(l.product_name ?? '').trim() || !(Number(l.quantity) > 0) || !Number.isInteger(Number(l.quantity)) || !(Number(l.unit_price) >= 0)) throw new BillRefused('One of the items could not be read.', 400)
  const ids = o.lines.map(l => l.id)
  const there = ids.length === 0 ? [] : must(await db().from('pos_sale_items').select('id, sale_id').in('id', ids)) as Array<{ id: string; sale_id: string | null }>
  const known = new Set(there.map(x => x.id))
  const fresh = o.lines.filter(l => !known.has(l.id))
  const send = o.lines.filter(l => !l.hold).map(l => l.id)

  let bill = await findOpen(biz, o.bill_id)
  let movedOn = false, taken: string[] = []
  const more = (o.more_table_ids ?? []).filter(isUuid)
  if (!bill && known.size > 0) {
    // A repeat of a request that worked. The lines are on whichever bill they went to.
    const at = there.find(x => x.sale_id)?.sale_id
    bill = at ? await findOpen(biz, at) : null
    if (!bill && fresh.length === 0) return { bill_id: at ?? o.bill_id, added: 0, sent: 0, on_new_bill: false } // paid since
  }
  if (!bill) {
    const was = must(await db().from('pos_sales').select('id, business_id, status').eq('id', o.bill_id).maybeSingle()) as { business_id: string } | null
    if (was && was.business_id !== biz) throw new BillRefused('This bill belongs to another business.', 409)
    movedOn = !!was
    if (o.table_id && !(await table(biz, o.table_id))) throw new BillRefused('This table no longer exists. Pick another one.', 422)
    bill = await openBillOnTable(biz, o.table_id)
    if (!bill) {
      const id = movedOn ? o.send_id : o.bill_id
      bill = await newHead(biz, id, o) ?? await findOpen(biz, id)
      if (!bill) throw new Error('This bill is being changed. Try again.')
      if (o.table_id) {
        const winner = await claimTable(biz, o.table_id, bill.id)
        if (winner !== bill.id) { await sayIn(biz, bill, 'Joined into the bill already on the table', winner); bill = await findOpen(biz, winner) }
        if (!bill) throw new Error('This table is changing on another till. Try again.')
      }
      void writeAuditLog(db(), { business_id: biz, action: 'bill_opened', sale_id: bill.id, reason_note: await label(biz, bill) })
    }
  }
  if (more.length > 0 && fresh.length > 0) taken = await claimMore(biz, bill.id, more) // before the docket, which names them all
  if (fresh.length > 0) {
    const ins = await db().from('pos_sale_items').insert(fresh.map(l => asRow(l, bill!.id, new Date().toISOString())))
    if (ins.error) throw new Error(ins.error.message)
    // Paid on another till while these were being written: they are not part of what was paid.
    if (!(await findOpen(biz, bill.id))) {
      const next = await newHead(biz, o.send_id, { ...o, name: bill.customer_name, table_id: bill.table_id }) ?? await findOpen(biz, o.send_id)
      if (!next) throw new Error('This bill is being changed. Try again.')
      await moveLines(biz, fresh.map(l => l.id), bill.id, next)
      if (next.table_id) await claimTable(biz, next.table_id, next.id)
      bill = next; movedOn = true
    }
  }
  const sent = send.length > 0 ? await fireLines(biz, bill, send, o.send_id, o.note) : 0
  await refresh(biz, bill.id)
  return { bill_id: bill.id, added: fresh.length, sent, on_new_bill: movedOn, ...(taken.length > 0 ? { tables_taken: taken } : {}) }
}

/** Lines and their kitchen tickets go together. */
async function moveLines(biz: string, ids: string[], from: string, to: BillHead) {
  if (ids.length === 0) return
  must(await db().from('pos_sale_items').update({ sale_id: to.id, business_id: null }).in('id', ids).eq('sale_id', from).select('id'))
  must(await db().from('pos_kds_tickets').update({ sale_id: to.id, table_label: await label(biz, to) }).in('id', ids).eq('business_id', biz).select('id'))
}
async function relabel(biz: string, h: BillHead) {
  const where = await label(biz, h)
  must(await db().from('pos_kds_tickets').update({ table_label: where }).eq('sale_id', h.id).eq('business_id', biz).select('id'))
  must(await db().from('pos_kds_orders').update({ table_number: where }).eq('sale_id', h.id).eq('business_id', biz).select('id'))
}
const partPaid = async (id: string): Promise<Array<{ id: string; method: string; amount: number; tip_amount: number; created_at: string }>> =>
  must(await db().from('pos_sale_payments').select('id, method, amount, tip_amount, created_at').eq('sale_id', id).order('created_at', { ascending: true })) as never

async function need(biz: string, id: string): Promise<BillHead> {
  const h = await findOpen(biz, id)
  if (!h) throw new BillRefused('This bill has been paid or closed on another till.', 409, 'closed')
  return h
}

/** Sends lines that were on hold: one course, or the ones named. */
export async function fireHeld(biz: string, billId: string, sendId: string, what: { course?: number | null; line_ids?: string[] | null }) {
  const h = await need(biz, billId)
  const lines = (await linesOf([h.id])).filter(l => what.line_ids ? what.line_ids.includes(l.id) : what.course != null ? l.course === what.course : true)
  if (lines.length === 0) throw new BillRefused('Nothing here to send.')
  return { bill_id: h.id, sent: await fireLines(biz, h, lines.map(l => l.id), sendId) }
}

/** Changes a line's quantity from what the till saw to what it should be. 0 takes it off. */
export async function setQuantity(biz: string, o: { bill_id: string; line_id: string; from: number; to: number; reason?: string | null; pos_user_id?: string | null; user_id: string; may_void: boolean }) {
  const h = await need(biz, o.bill_id)
  const line = (await linesOf([h.id])).find(l => l.id === o.line_id)
  if (!line) throw new BillRefused('This item is no longer on the bill.', 409)
  if (line.quantity === o.to) return { bill_id: h.id }
  if (o.to > line.quantity || o.to < 0 || !Number.isInteger(o.to)) throw new BillRefused('Add more as a new order, so the kitchen gets it.')
  const sent = (must(await db().from('pos_kds_tickets').select('id, status, station').eq('id', line.id)) as Array<{ id: string; status: string; station: string }>)[0]
  if (sent && !o.may_void) throw new BillRefused('This has gone to the kitchen. Someone who can void has to take it off.', 403)
  const paid = r2(addUp(await partPaid(h.id), p => Number(p.amount)))
  const others = (await linesOf([h.id])).filter(l => l.id !== line.id)
  if (paid > r2(addUp(others, worth) + worth({ ...line, quantity: o.to })) + 0.005) throw new BillRefused(`A$${paid.toFixed(2)} is already paid on this bill, which is more than would be left. Finish the bill, then refund the item.`)
  const off = line.quantity - o.to
  // The database does not allow a sale line to be deleted. A line taken off keeps its name and price, belongs
  // to no bill, and the audit log says who, when and why.
  const hit = must(await db().from('pos_sale_items').update(o.to === 0 ? { quantity: 0, line_total: 0, sale_id: null } : { quantity: o.to, line_total: worth({ ...line, quantity: o.to }) }).eq('id', line.id).eq('sale_id', h.id).eq('quantity', o.from).select('id')) as Row[]
  if (hit.length === 0) throw new BillRefused('This item was just changed on another till. Look again.', 409)
  await writeAuditLog(db(), { business_id: biz, action: 'bill_item_removed', sale_id: h.id, item_id: line.product_id, amount: worth({ ...line, quantity: off }), performed_by: o.user_id, pos_user_id: o.pos_user_id ?? null, reason_note: o.reason?.trim().slice(0, 300) || null, metadata: { line_id: line.id, name: line.product_name, quantity: off, was_sent: !!sent } })
  if (sent) {
    // The kitchen is told in so many words. A ticket that just disappears is how a meal gets cooked anyway.
    const where = await label(biz, h), what = `CANCEL ${off} × ${line.product_name}`
    if (o.to === 0) must(await db().from('pos_kds_tickets').update({ status: 'voided', updated_at: new Date().toISOString() }).eq('id', line.id).eq('business_id', biz).select('id'))
    else must(await db().from('pos_kds_tickets').update({ quantity: o.to, updated_at: new Date().toISOString() }).eq('id', line.id).eq('business_id', biz).select('id'))
    const key = idFrom('cancel', line.id, String(o.from), String(o.to))
    const t = await db().from('pos_kds_tickets').insert({ id: key, business_id: biz, outlet_id: h.outlet_id, sale_id: h.id, sale_item_id: null, station: sent.station, status: 'fired', quantity: 1, table_label: where, modifiers_summary: `[${what}]`, notes: o.reason?.trim() || null })
    if (t.error && t.error.code !== '23505') throw new Error(t.error.message)
    const k = await db().from('pos_kds_orders').insert({ id: key, business_id: biz, sale_id: h.id, table_number: where, status: 'new', priority: 2, items: [{ name: `CANCEL ${line.product_name}`, qty: off, modifiers: [] }], created_at: new Date().toISOString() })
    if (k.error && k.error.code !== '23505') throw new Error(k.error.message)
  }
  await refresh(biz, h.id)
  return { bill_id: h.id }
}

/** To another table (joining the bill that is there), or off a table to a named tab. */
export async function moveBill(biz: string, billId: string, to: { table_id?: string | null; name?: string | null }) {
  const h = await need(biz, billId)
  if (to.table_id) {
    if (!(await table(biz, to.table_id))) throw new BillRefused('This table no longer exists.')
    if (h.table_id === to.table_id) return { bill_id: h.id }
    const on = await openBillOnTable(biz, to.table_id)
    if (on && on.id !== h.id) return joinBills(biz, h.id, on.id)
    const winner = await claimTable(biz, to.table_id, h.id)
    if (winner !== h.id) return joinBills(biz, h.id, winner)
  } else if (!to.name?.trim()) throw new BillRefused('Give the tab a name.')
  const next = { ...h, table_id: to.table_id ?? null, customer_name: to.name?.trim().slice(0, 60) || h.customer_name }
  must(await db().from('pos_sales').update({ table_id: next.table_id, customer_name: next.customer_name }).eq('id', h.id).eq('business_id', biz).in('status', OPEN_STATES).select('id'))
  await freeTables(biz, h.id, next.table_id ? [next.table_id] : [])
  await relabel(biz, next)
  return { bill_id: h.id }
}

/** The tables this bill is on, exactly: new ones are taken, ones left out are free. Not a table with a bill of its own. */
export async function setTables(biz: string, billId: string, tableIds: string[]) {
  const h = await need(biz, billId), ids = [...new Set(tableIds)]
  if (ids.length === 0) throw new BillRefused('Choose at least one table.')
  const refuse = (t: Parameters<typeof tableName>[0]) => new BillRefused(`${tableName(t) ?? 'This table'} has a bill of its own. Join the two bills first.`, 409)
  const had = new Set((await tablesOf(biz, h)).map(t => t.id))
  for (const x of ids) {
    const t = await table(biz, x)
    if (!t) throw new BillRefused('This table no longer exists. Pick another one.', 422)
    const on = had.has(x) ? null : await openBillOnTable(biz, x)
    if (on && on.id !== h.id) throw refuse(t)
  }
  for (const x of ids) if (await claimTable(biz, x, h.id) !== h.id) { await freeTables(biz, h.id, [...had]); throw refuse(await table(biz, x)) } // another till was quicker
  const next = { ...h, table_id: h.table_id && ids.includes(h.table_id) ? h.table_id : ids[0] }
  if (next.table_id !== h.table_id) must(await db().from('pos_sales').update({ table_id: next.table_id }).eq('id', h.id).eq('business_id', biz).in('status', OPEN_STATES).select('id'))
  await freeTables(biz, h.id, ids)
  await relabel(biz, next)
  return { bill_id: h.id }
}

/** Everything on `from` goes onto `into`, with what has been paid on it. */
export async function joinBills(biz: string, from: string, into: string) {
  const [a, b] = [await need(biz, from), await need(biz, into)]
  if (a.id === b.id) return { bill_id: b.id }
  await moveLines(biz, (await linesOf([a.id])).map(l => l.id), a.id, b)
  const paid = await partPaid(a.id)
  if (paid.length > 0) {
    must(await db().from('pos_sale_payments').update({ sale_id: b.id }).eq('sale_id', a.id).select('id'))
    must(await db().from('pos_sales').update({ status: 'partial_paid' }).eq('id', b.id).eq('business_id', biz).in('status', OPEN_STATES).select('id'))
  }
  must(await db().from('pos_kds_orders').update({ sale_id: b.id, table_number: await label(biz, b) }).eq('sale_id', a.id).eq('business_id', biz).select('id'))
  await sayIn(biz, a, 'Joined into ' + await label(biz, b), b.id)
  await freeTables(biz, a.id)
  // A line added to the old bill while it was being joined.
  await moveLines(biz, (await linesOf([a.id])).map(l => l.id), a.id, b)
  await refresh(biz, b.id)
  return { bill_id: b.id }
}

/** Takes some items, or some of a quantity, onto a bill of their own. */
export async function partBill(biz: string, o: { bill_id: string; new_bill_id: string; name?: string | null; table_id?: string | null; take: Array<{ line_id: string; from: number; quantity: number; new_line_id: string }> }) {
  if (!isUuid(o.new_bill_id)) throw new BillRefused('This could not be read.', 400)
  const h = await need(biz, o.bill_id)
  if (o.take.length === 0) throw new BillRefused('Choose what goes on the other bill.')
  const lines = new Map((await linesOf([h.id])).map(l => [l.id, l]))
  if ((await partPaid(h.id)).length > 0) throw new BillRefused('Some of this bill is already paid, so it cannot be parted. Finish it, or take the rest as a part payment.')
  let to = await findOpen(biz, o.new_bill_id)
  const repeat = !!to
  to ??= o.table_id ? await openBillOnTable(biz, o.table_id) : null
  if (to?.id === h.id) throw new BillRefused('That is the same table. Pick another one, or name a tab.')
  if (!repeat) for (const t of o.take) if (lines.get(t.line_id)?.quantity !== t.from) throw new BillRefused('This bill was just changed on another till. Look again.', 409)
  if (!to) {
    to = await newHead(biz, o.new_bill_id, { name: o.name || (o.table_id ? null : `${await label(biz, h)} (2)`), table_id: o.table_id, served_by: h.served_by, outlet_id: h.outlet_id }) ?? await findOpen(biz, o.new_bill_id)
    if (!to) throw new Error('This bill is being changed. Try again.')
    if (o.table_id) { const w = await claimTable(biz, o.table_id, to.id); if (w !== to.id) { await sayIn(biz, to, 'Joined into the bill already on the table', w); to = await need(biz, w) } }
  }
  const whole = o.take.filter(t => t.quantity >= t.from).map(t => t.line_id)
  await moveLines(biz, whole, h.id, to)
  for (const t of o.take.filter(x => x.quantity > 0 && x.quantity < x.from)) {
    const l = lines.get(t.line_id); if (!l || !isUuid(t.new_line_id)) continue
    await copyPart(biz, l, t.quantity, to, t.new_line_id)
    must(await db().from('pos_sale_items').update({ quantity: t.from - t.quantity, line_total: worth({ ...l, quantity: t.from - t.quantity }) }).eq('id', l.id).eq('quantity', t.from).select('id'))
  }
  await refresh(biz, h.id); await refresh(biz, to.id)
  if ((await linesOf([h.id])).length === 0) await closeEmpty(biz, h)
  return { bill_id: h.id, new_bill_id: to.id }
}
/** Part of a line on another bill. If the line has gone to the kitchen, so has this part: it is not cooked twice. */
async function copyPart(biz: string, l: BillLine, quantity: number, to: BillHead, id: string) {
  const { sale_id: _s, id: _i, created_at, line_total: _t, quantity: _q, ...rest } = l
  const ins = await db().from('pos_sale_items').insert({ ...rest, id, sale_id: to.id, business_id: null, quantity, line_total: worth({ ...l, quantity }), created_at })
  if (ins.error && ins.error.code !== '23505') throw new Error(ins.error.message)
  const t = (must(await db().from('pos_kds_tickets').select('*').eq('id', l.id)) as Row[])[0]
  if (!t) return
  const c = await db().from('pos_kds_tickets').insert({ ...t, id, sale_id: to.id, sale_item_id: id, quantity, table_label: await label(biz, to) })
  if (c.error && c.error.code !== '23505') throw new Error(c.error.message)
  if (!c.error) must(await db().from('pos_kds_tickets').update({ quantity: Math.max(1, Number(t.quantity) - quantity) }).eq('id', l.id).eq('business_id', biz).select('id'))
}

/** Money towards the bill. It is not revenue until the bill is finished; the drawer count knows about it. */
export async function payPart(biz: string, o: { bill_id: string; payment_id: string; method: string; amount: number; tip?: number | null; session_id?: string | null }) {
  if (!isUuid(o.payment_id) || !['cash', 'card'].includes(o.method) || !(o.amount > 0)) throw new BillRefused('Enter an amount.', 400)
  const h = await need(biz, o.bill_id)
  const paid = await partPaid(h.id)
  if (paid.some(p => p.id === o.payment_id)) return { bill_id: h.id }
  const lines = await linesOf([h.id]), sum = r2(addUp(lines, worth)), day = await readDaySurcharge(biz, h.outlet_id)
  // Today's weekend or holiday surcharge is part of what is left, as the till shows it.
  const total = r2(sum + addUp(dayLines(dayNow(day.rules, day.venue), [{ total: sum, gstFree: false }]), l => l.amount)), left = r2(total - addUp(paid, p => Number(p.amount)))
  const amount = r2(o.amount)
  if (amount > left - 0.005) throw new BillRefused(`A$${left.toFixed(2)} is left on this bill. To pay all of it, use Pay.`)
  must(await db().from('pos_sales').update({ status: 'partial_paid' }).eq('id', h.id).eq('business_id', biz).in('status', OPEN_STATES).select('id'))
  const ins = await db().from('pos_sale_payments').insert({ id: o.payment_id, sale_id: h.id, business_id: biz, method: o.method, amount, amount_cents: Math.round(amount * 100), tip_amount: r2(Math.max(0, Number(o.tip) || 0)), reference: PART_REF + (isUuid(o.session_id) ? o.session_id : ''), created_at: new Date().toISOString() })
  if (ins.error && ins.error.code !== '23505') throw new Error(ins.error.message)
  return { bill_id: h.id }
}

async function closeEmpty(biz: string, h: BillHead) {
  await sayIn(biz, h, 'Closed with nothing on it', null)
  await freeTables(biz, h.id)
}
/** Closes a bill nobody will pay. The lines stay with it; it is a void, with a reason, not a deletion. */
export async function closeUnpaid(biz: string, o: { bill_id: string; reason?: string | null; user_id: string; pos_user_id?: string | null; may_void: boolean }) {
  const h = await need(biz, o.bill_id)
  const lines = await linesOf([h.id])
  if (lines.length === 0 && (await partPaid(h.id)).length === 0) { await closeEmpty(biz, h); return { bill_id: h.id } }
  if (!o.may_void) throw new BillRefused('Someone who can void has to close an unpaid bill.', 403)
  if (!o.reason?.trim()) throw new BillRefused('Say why it is closed without being paid.')
  if ((await partPaid(h.id)).length > 0) throw new BillRefused('Some of this bill is already paid. Take payment for the rest, then refund what should not be charged.')
  const total = r2(addUp(lines, worth))
  must(await db().from('pos_sales').update({ status: 'voided', void_reason: 'Not paid: ' + o.reason.trim().slice(0, 200), total_amount: total, subtotal: total }).eq('id', h.id).eq('business_id', biz).in('status', OPEN_STATES).select('id'))
  must(await db().from('pos_kds_tickets').update({ status: 'voided' }).eq('sale_id', h.id).eq('business_id', biz).in('status', ['fired', 'in_progress']).select('id'))
  must(await db().from('pos_kds_orders').update({ status: 'void' }).eq('sale_id', h.id).eq('business_id', biz).in('status', ['new', 'in_progress']).select('id'))
  await freeTables(biz, h.id)
  await writeAuditLog(db(), { business_id: biz, action: 'bill_closed_unpaid', sale_id: h.id, amount: total, performed_by: o.user_id, pos_user_id: o.pos_user_id ?? null, reason_note: o.reason.trim().slice(0, 300) })
  return { bill_id: h.id }
}

export async function renameBill(biz: string, billId: string, o: { name?: string | null; covers?: number | null }) {
  const h = await need(biz, billId)
  const next = { customer_name: o.name === undefined ? h.customer_name : o.name?.trim().slice(0, 60) || null, cover_count: o.covers === undefined ? h.cover_count : o.covers }
  if (!h.table_id && !next.customer_name) throw new BillRefused('Give the tab a name.')
  must(await db().from('pos_sales').update(next).eq('id', h.id).eq('business_id', biz).in('status', OPEN_STATES).select('id'))
  await relabel(biz, { ...h, ...next })
  return { bill_id: h.id }
}

/* ─── Reading ──────────────────────────────────────────────────────── */
export interface BillView {
  id: string; number: string | null; name: string | null; table_id: string | null; /** All of them, its own first. */ table_ids: string[]; label: string; covers: number | null; opened_at: string; served_by: string | null; customer_id: string | null; note: string | null
  total: number; paid: number; part_payments: Array<{ method: string; amount: number; tip: number; at: string }>
  lines: Array<BillLine & { sent_at: string | null; ready: boolean }>
}
export async function listBills(biz: string): Promise<BillView[]> {
  const heads: BillHead[] = []
  for (let from = 0; ; from += 1000) {
    const page = must(await db().from('pos_sales').select(HEAD).eq('business_id', biz).eq('source', OPEN_BILL).in('status', OPEN_STATES).order('created_at', { ascending: true }).range(from, from + 999)) as unknown as BillHead[]
    heads.push(...page)
    if (page.length < 1000) break
  }
  if (heads.length === 0) return []
  const ids = heads.map(h => h.id)
  const lines = await linesOf(ids)
  const tickets: Array<{ id: string; fired_at: string; status: string }> = [], pays: Array<{ sale_id: string; method: string; amount: number; tip_amount: number; created_at: string }> = []
  for (let i = 0; i < ids.length; i += 50) {
    const chunk = ids.slice(i, i + 50)
    tickets.push(...must(await allRows(db().from('pos_kds_tickets').select('id, fired_at, status').in('sale_id', chunk).order('id'))) as never[])
    pays.push(...must(await db().from('pos_sale_payments').select('sale_id, method, amount, tip_amount, created_at').in('sale_id', chunk)) as never[])
  }
  // Not only each bill's own table: a party can sit at several.
  const tables = must(await allRows(db().from('pos_tables').select('id, name, table_number, display_name, current_sale_id').eq('business_id', biz).order('name', { ascending: true }).order('id'))) as Array<Place & { current_sale_id: string | null }>
  const sent = new Map(tickets.map(t => [t.id, t]))
  return heads.map(h => {
    const mine = lines.filter(l => l.sale_id === h.id), paid = pays.filter(p => p.sale_id === h.id), on = ownFirst(tables.filter(x => x.id === h.table_id || x.current_sale_id === h.id), h.table_id), t = joinTables(on.map(tableName))
    return {
      id: h.id, number: h.sale_number, name: h.customer_name, table_id: h.table_id, table_ids: on.map(x => x.id), label: t ? (h.customer_name ? `${t} · ${h.customer_name}` : t) : h.customer_name || 'Tab', covers: h.cover_count, opened_at: h.created_at, served_by: h.served_by, customer_id: h.customer_id, note: h.notes,
      total: r2(addUp(mine, worth)), paid: r2(addUp(paid, p => Number(p.amount))), part_payments: paid.map(p => ({ method: p.method, amount: Number(p.amount), tip: Number(p.tip_amount) || 0, at: p.created_at })),
      lines: mine.map(l => { const k = sent.get(l.id); return { ...l, unit_price: Number(l.unit_price), line_total: Number(l.line_total), sent_at: k?.fired_at ?? null, ready: !!k && ['ready', 'bumped'].includes(k.status) } }),
    }
  })
}

/* ─── Paying: called by createSale only ────────────────────────────── */
export interface PayBill { id: string }
export interface PaidLine { line_id?: string | null; quantity: number }
export interface Settling {
  /** The row that becomes the sale. Null: the server has not heard of this bill yet, so an ordinary sale is written. */
  before: (BillHead & Row) | null
  existing: BillLine[]
}

/** Finds the bill being paid and refuses what must not be paid twice. Writes nothing. */
export async function readBillToPay(biz: string, bill: PayBill, items: PaidLine[], priorPaid: number): Promise<Settling> {
  const ids = items.map(i => i.line_id).filter(isUuid)
  const existing = ids.length === 0 ? [] : must(await db().from('pos_sale_items').select(LINE).in('id', ids)) as unknown as BillLine[]
  const owners = [...new Set(existing.map(l => l.sale_id).filter(Boolean))]
  const sales = owners.length === 0 ? [] : must(await db().from('pos_sales').select('id, status, sale_number, business_id').in('id', owners)) as Array<{ id: string; status: string; sale_number: string | null; business_id: string }>
  if (sales.some(s => s.business_id !== biz)) throw new BillRefused('This bill belongs to another business.', 409)
  const paid = sales.find(s => ['completed', 'refunded'].includes(s.status))
  if (paid) throw new BillRefused(`This bill was already paid on another till (${paid.sale_number ?? 'saved'}). If you took money for it as well, give it back.`, 422, 'bill_already_paid')
  let h = await findOpen(biz, bill.id)
  for (const s of sales) h ??= await findOpen(biz, s.id)
  if (!h) return { before: null, existing }
  const got = r2(addUp(await partPaid(h.id), p => Number(p.amount)))
  if (Math.abs(got - priorPaid) > 0.011) throw new BillRefused(`A$${got.toFixed(2)} has already been paid on this bill, not A$${priorPaid.toFixed(2)}. Open the bill again to see what is left. Give back what was taken now if it is too much.`, 422, 'bill_part_paid')
  const before = must(await db().from('pos_sales').select('*').eq('id', h.id).single()) as BillHead & Row
  return { before, existing }
}

/** The bill's own row becomes the sale. Only one till can do this. */
export async function turnIntoSale(biz: string, s: Settling, payload: Row): Promise<{ data: Row | null; error: { message: string; code?: string } | null }> {
  const b = s.before!
  const { sale_number: _n, ...rest } = payload
  const { data, error } = await db().from('pos_sales').update({
    ...rest, source: null, created_at: new Date().toISOString(), notes: payload.notes ?? b.notes, customer_name: payload.customer_name ?? b.customer_name,
    customer_id: payload.customer_id ?? b.customer_id, order_type: b.order_type, table_id: b.table_id, outlet_id: payload.outlet_id ?? b.outlet_id,
  }).eq('id', b.id).eq('business_id', biz).in('status', OPEN_STATES).select().maybeSingle()
  if (error) return { data: null, error }
  return data ? { data: data as Row, error: null } : { data: null, error: { message: 'This bill is being paid on another till.', code: '23505' } }
}
/** The sale could not be finished: the bill is open again, exactly as it was. Called only before any payment line is written; payments are never removed. */
export async function backToBill(biz: string, s: Settling, lineIds: string[]): Promise<{ error: { message: string } | null }> {
  const b = s.before!
  const keep = ['status', 'source', 'created_at', 'notes', 'customer_name', 'customer_id', 'order_type', 'table_id', 'outlet_id', 'payment_method', 'payment_subtype', 'subtotal', 'tax_amount', 'tax_breakdown', 'discount_amount', 'total_amount', 'cash_tendered', 'change_given', 'split_cash', 'split_card', 'gift_card_code', 'gift_card_amount', 'gift_card_id', 'session_id', 'register_id', 'pos_user_id', 'served_by', 'direct_deposit_ref', 'tip_total', 'age_verified']
  if (lineIds.length > 0) { const l = await db().from('pos_sale_items').update({ business_id: null }).in('id', lineIds).eq('sale_id', b.id); if (l.error) return l }
  const { error } = await db().from('pos_sales').update({ ...Object.fromEntries(keep.filter(k => k in b).map(k => [k, b[k]])), idempotency_key: null }).eq('id', b.id).eq('business_id', biz)
  return { error }
}

/**
 * What was not paid stays open, on a bill of its own on the same table: items another till added while this one
 * was taking the money, items left out on purpose, and part of a quantity. Run before the paid lines are
 * written (the parts of a quantity) and after (everything else). Safe to repeat.
 */
export async function keepTheRest(biz: string, sale: { id: string }, before: BillHead, paid: Array<PaidLine>, step: 'parts' | 'lines'): Promise<string | null> {
  const lines = await linesOf([sale.id])
  const took = new Map<string, number>()
  for (const p of paid) if (p.line_id) took.set(p.line_id, (took.get(p.line_id) ?? 0) + Number(p.quantity))
  const restId = idFrom('rest', sale.id)
  const parts = step === 'parts' ? lines.filter(l => took.has(l.id) && took.get(l.id)! < l.quantity) : []
  const left = step === 'lines' ? lines.filter(l => !took.has(l.id)) : []
  let to = await findOpen(biz, restId)
  if (parts.length + left.length > 0) {
    to ??= await newHead(biz, restId, { name: before.customer_name, table_id: before.table_id, covers: before.cover_count, served_by: before.served_by, outlet_id: before.outlet_id, created_at: before.created_at }) ?? await findOpen(biz, restId)
    if (!to) throw new Error('The rest of this bill could not be kept open. Try again.')
    for (const l of parts) await copyPart(biz, l, l.quantity - took.get(l.id)!, to, idFrom('part', l.id, sale.id))
    await moveLines(biz, left.map(l => l.id), sale.id, to)
    await refresh(biz, to.id)
  }
  if (step === 'lines') {
    if (to) {
      must(await db().from('pos_tables').update({ current_sale_id: to.id, status: 'occupied', updated_at: new Date().toISOString() }).eq('business_id', biz).eq('current_sale_id', sale.id).select('id'))
    } else await freeTables(biz, sale.id)
  }
  return to?.id ?? null
}
