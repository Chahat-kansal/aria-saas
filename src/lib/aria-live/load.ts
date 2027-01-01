/**
 * ARIA-LIVE-1 — the shop's real day for the Today screen. Server only. Every figure comes from the engine that already
 * owns it (reorder: par-levels and buying, cover: staff/cover, takings: revenue-snapshot). Nothing is worked out twice
 * and nothing is made up: an unknown cost or speed stays null and the screen says so.
 */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { packConversion } from '@/lib/inventory/uom'
import { allRows } from '@/lib/pos/read-all'
import { computeParReadonly } from '@/lib/inventory/par-levels'
import { createDraftPO, approveAndSendPO, productSupplierMap, supplierCost } from '@/lib/inventory/buying'
import { resolveCostFor } from '@/lib/inventory/resolve-cost'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { addDaysYmd, businessToday, hourOfDayAEST, toAESTEnd, toAESTStart } from '@/lib/date-au'
import { loadTile } from '@/lib/owner-app/phone-data'
import { fillOpenShift, loadPicture, openShiftRows } from '@/lib/staff/shift-requests-store'
import { syncNotices } from '@/lib/staff/notices-store'
import { shiftInstant } from '@/lib/staff/roster-shape'
import { mondayOf } from '@/lib/staff/schedule-week'
import { candidatesFor, whoCanCover, type Candidate, type Gap } from '@/lib/staff/cover'
import { crateOf, DAYS, type Day, type Pack, type PickItem, type PickShift, type PriceJob, type ShiftJob, type StockJob, type Supplier } from './pack'

const read = <T>(what: string, r: { data: T | null; error: { message: string } | null }): T => { if (r.error) throw new Error(what + ' read failed: ' + r.error.message); return (r.data ?? []) as T }

export async function loadSuppliers(bid: string): Promise<Supplier[]> {
  const rows = read('pos_suppliers', await supabaseAdmin.from('pos_suppliers').select('id, name, email, order_email').eq('business_id', bid).order('name').limit(200))
  return rows.map(s => ({ id: String(s.id), name: String(s.name ?? 'Supplier'), has_email: !!(s.order_email || s.email) }))
}
/** Products already on their way: ordered in the last two weeks and not received. */
async function onTheWay(bid: string): Promise<Set<string>> {
  const rows = read('pos_purchase_order_items', await allRows(supabaseAdmin.from('pos_purchase_order_items').select('product_id, pos_purchase_orders!inner(business_id, status, created_at)')
    .eq('pos_purchase_orders.business_id', bid).eq('pos_purchase_orders.status', 'sent').gte('pos_purchase_orders.created_at', new Date(Date.now() - 14 * 864e5).toISOString()).order('id')))
  return new Set(rows.map(r => String(r.product_id)))
}

/** A flat white is made, not bought: its ingredients are what runs out. */
async function madeHere(bid: string): Promise<Set<string>> {
  const made = await allRows(supabaseAdmin.from('recipes').select('product_id, linked_product_id').eq('business_id', bid).is('deleted_at', null).order('id'))
  return new Set(read('recipes', made).flatMap(r => [r.product_id, r.linked_product_id]).filter(Boolean).map(String))
}

type Par = Awaited<ReturnType<typeof computeParReadonly>>
async function stockJob(bid: string, par: Par): Promise<StockJob | null> {
  const low = par.rows.filter(r => r.below_reorder && !r.no_history && r.units_per_day > 0)
  if (!low.length) return null
  const [coming, recipe, suppliers] = await Promise.all([onTheWay(bid), madeHere(bid), loadSuppliers(bid)])
  const can = low.filter(r => !coming.has(r.product_id) && !recipe.has(r.product_id)).slice(0, 40)
  if (!can.length) return null
  const from = await productSupplierMap(supabaseAdmin, bid, can.map(r => r.product_id), new Map(suppliers.map(s => [s.id, s.name])))
  const r = can.find(x => from.has(x.product_id)) ?? can[0]
  return stockFor(bid, r, suppliers, from)
}
async function stockFor(bid: string, r: Par['rows'][number], suppliers: Supplier[], from: Awaited<ReturnType<typeof productSupplierMap>>): Promise<StockJob> {
  const supplier = suppliers.find(s => s.id === from.get(r.product_id)?.id) ?? null
  const { data: p, error } = await supabaseAdmin.from('pos_products').select('name, unit, purchase_uom, purchase_uom_qty').eq('id', r.product_id).eq('business_id', bid).maybeSingle()
  if (error) throw new Error('pos_products read failed: ' + error.message)
  let unit_cost = await supplierCost(supabaseAdmin, bid, supplier?.id ?? null, r.product_id)
  if (unit_cost == null) unit_cost = (await resolveCostFor(supabaseAdmin, bid, r.product_id, null).catch(() => null))?.cost ?? null
  // With no suggestion from the engine: a week of what really sells, or, when that is unknown too, one case to start the slider on and no advice.
  const pack = packConversion((p ?? {}) as Parameters<typeof packConversion>[0]), week = Math.ceil(r.units_per_day * 7 - Math.max(0, r.on_hand))
  const basis = r.suggested_qty > 0 ? 'reorder' as const : week > 0 && !r.no_history ? 'week' as const : 'none' as const
  const suggested = basis === 'reorder' ? r.suggested_qty : basis === 'week' ? week : pack.ok ? pack.factor : 6, step = crateOf(suggested, pack.ok ? pack.factor : null)
  return { product_id: r.product_id, name: r.name, on_hand: r.on_hand, per_day: r.units_per_day, suggested, step, basis, unit_cost, supplier, suppliers: supplier ? [] : suppliers, note: r.cover_confidence === 'ok' ? null : r.confidence_note }
}

const faces = (l: Candidate[], long: number) => l.slice(0, 6).map(p => ({ id: p.id, first: p.first, busy: p.busy, over: p.over_38 ? +(p.hours_week + long).toFixed(1) : null, note: p.busy ? 'Not free' : p.over_38 ? `On ${p.hours_week} hours` : p.has_skill === false ? 'Free, other role' : 'Free' }))
const clock = (hm: string) => { const [h, m] = hm.split(':').map(Number); return `${h % 12 || 12}${m ? ':' + String(m).padStart(2, '0') : ''} ${h < 12 ? 'am' : 'pm'}` }
async function shiftJob(bid: string): Promise<ShiftJob | null> {
  const now = new Date(), pic = await loadPicture(bid, undefined, addDaysYmd(businessToday(await resolveBusinessTimezone(bid)), 7), now)
  const soon = [
    ...pic.days.open.map(o => ({ id: o.id, start: o.start_time })),
    ...pic.days.shifts.filter(s => s.source === 'roster' && (s.absent || s.decline_reason)).map(s => ({ id: s.id, start: s.start_time })),
  ].filter(s => s.start.slice(0, 10) >= pic.today).sort((a, b) => a.start.localeCompare(b.start))
  for (const s of soon.slice(0, 4)) {
    const c = await whoCanCover(bid, s.id)
    if (!c || c.started) continue
    const g = c.gap, ymd = g.start.slice(0, 10), day = ymd === pic.today ? 'today' : ymd === addDaysYmd(pic.today, 1) ? 'tomorrow' : 'on ' + DAYS[new Date(ymd + 'T12:00:00Z').getUTCDay()]
    const long = (Date.parse(g.end.slice(0, 16) + 'Z') - Date.parse(g.start.slice(0, 16) + 'Z')) / 3600_000 - g.break_minutes / 60
    const role = g.role ? g.role + ' ' : ''
    return { id: g.id, title: g.from ? `${g.from.name.split(' ')[0]} can’t work ${day}` : `A ${role.toLowerCase()}shift ${day} is empty`, when: `${DAYS[new Date(ymd + 'T12:00:00Z').getUTCDay()]}, ${clock(g.start.slice(11, 16))} to ${clock(g.end.slice(11, 16))}`,
      people: faces(c.people, long) }
  }
  return null
}

async function priceJob(bid: string, par: Par, tz: string): Promise<PriceJob | null> {
  const today = businessToday(tz), stocked = par.rows.filter(r => r.on_hand > 0)
  if (!stocked.length) return null
  const [short, promos] = await Promise.all([
    allRows(supabaseAdmin.from('pos_products').select('id, price, expiry_date, shelf_life_days').eq('business_id', bid).eq('is_active', true).gt('price', 0).or(`expiry_date.lte.${addDaysYmd(today, 1)},shelf_life_days.lte.1`).order('id')),
    allRows(supabaseAdmin.from('pos_promotions').select('product_id, product_ids, ends_at').eq('business_id', bid).eq('active', true).order('id'))])
  const on = new Set(read('pos_promotions', promos).filter(p => !p.ends_at || new Date(p.ends_at) > new Date()).flatMap(p => [p.product_id, ...(Array.isArray(p.product_ids) ? p.product_ids : [])]).filter(Boolean).map(String))
  const by = new Map(stocked.map(r => [r.product_id, r]))
  const left = hoursLeft(tz)
  const found = read('pos_products', short).flatMap(p => {
    const r = by.get(String(p.id)); if (!r || on.has(r.product_id)) return []
    const date = p.expiry_date ? String(p.expiry_date).slice(0, 10) : null
    if (date && date < today) return [] // past its date: that is waste, never a discount
    const likely = r.units_per_day * left, over = r.on_hand - likely
    return over >= 2 && (date !== null || left < 0.6) ? [{ p, r, date, over }] : []
  }).sort((a, b) => b.over * Number(b.p.price) - a.over * Number(a.p.price))[0]
  if (!found) return null
  const { p, r, date } = found, { cost } = await resolveCostFor(supabaseAdmin, bid, r.product_id, null) // null when nobody really knows it
  return { product_id: r.product_id, name: r.name, on_hand: r.on_hand, per_day: r.units_per_day, price: Number(p.price), cost, ends_at: toAESTEnd(today, tz), why: date === today ? 'Use by today' : date ? 'Use by tomorrow' : 'Best on the day' }
}
/* ---------- nothing urgent: the owner picks, and the same scene runs on it ---------- */
const promoted = async (bid: string) => new Set(read('pos_promotions', await allRows(supabaseAdmin.from('pos_promotions').select('product_id, product_ids, ends_at').eq('business_id', bid).eq('active', true).order('id')))
  .filter(p => !p.ends_at || new Date(p.ends_at) > new Date()).flatMap(p => [p.product_id, ...(Array.isArray(p.product_ids) ? p.product_ids : [])]).filter(Boolean).map(String))
export async function pickStock(bid: string): Promise<PickItem[]> {
  const [par, coming, recipe] = await Promise.all([computeParReadonly(supabaseAdmin, bid), onTheWay(bid), madeHere(bid)])
  return par.rows.filter(r => !coming.has(r.product_id) && !recipe.has(r.product_id)).sort((a, b) => Number(b.below_reorder) - Number(a.below_reorder) || b.units_per_day - a.units_per_day || a.name.localeCompare(b.name)).map(r => ({ id: r.product_id, name: r.name, on_hand: r.on_hand, per_day: r.units_per_day }))
}
export async function chosenStock(bid: string, id: string): Promise<StockJob | null> {
  const [par, suppliers] = await Promise.all([computeParReadonly(supabaseAdmin, bid), loadSuppliers(bid)]), r = par.rows.find(x => x.product_id === id)
  return r ? stockFor(bid, r, suppliers, await productSupplierMap(supabaseAdmin, bid, [id], new Map(suppliers.map(s => [s.id, s.name])))) : null
}
export async function pickPrice(bid: string): Promise<PickItem[]> {
  const [all, on, par] = await Promise.all([allRows(supabaseAdmin.from('pos_products').select('id, name, price').eq('business_id', bid).eq('is_active', true).gt('price', 0).order('id')), promoted(bid), computeParReadonly(supabaseAdmin, bid)])
  const by = new Map(par.rows.map(r => [r.product_id, r]))
  return read('pos_products', all).filter(p => !on.has(String(p.id))).map(p => { const r = by.get(String(p.id)); return { id: String(p.id), name: String(p.name), price: Number(p.price), on_hand: r?.on_hand ?? null, per_day: r?.units_per_day ?? 0 } }).sort((a, b) => b.per_day - a.per_day || a.name.localeCompare(b.name))
}
export async function chosenPrice(bid: string, id: string): Promise<PriceJob | null> {
  const tz = await resolveBusinessTimezone(bid), p = (await pickPrice(bid)).find(x => x.id === id); if (!p) return null
  const { cost } = await resolveCostFor(supabaseAdmin, bid, id, null)
  return { product_id: id, name: p.name, on_hand: p.on_hand ?? 0, per_day: p.per_day, price: p.price!, cost, ends_at: toAESTEnd(businessToday(tz), tz), why: '' }
}
/** The next seven days, and the hours this shop's shifts usually run. */
export async function pickShift(bid: string): Promise<PickShift> {
  const today = businessToday(await resolveBusinessTimezone(bid)), pic = await loadPicture(bid, addDaysYmd(today, -14), addDaysYmd(today, 7)), seen = new Map<string, number>()
  for (const s of pic.days.shifts) { const k = s.start_time.slice(11, 16) + ' ' + s.end_time.slice(11, 16); seen.set(k, (seen.get(k) ?? 0) + 1) }
  const [start, end] = ([...seen].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '09:00 15:00').split(' ')
  const { count, error } = await supabaseAdmin.from('staff_members').select('id', { count: 'exact', head: true }).eq('business_id', bid).eq('status', 'active'); if (error) throw new Error('staff_members read failed: ' + error.message)
  return { start, end, team: count ?? 0, days: Array.from({ length: 7 }, (_, i) => { const ymd = addDaysYmd(today, i), d = new Date(ymd + 'T12:00:00Z'); return { ymd, label: i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : DAYS[d.getUTCDay()].slice(0, 3) + ' ' + d.getUTCDate() } }) }
}
export interface NewShift { date: string; start: string; end: string }
/** Over five hours carries a 30 minute unpaid meal break, and the screen says so. */
const newGap = (s: NewShift): Gap & { long: number } => {
  const end = `${s.end <= s.start ? addDaysYmd(s.date, 1) : s.date}T${s.end}:00`, start = `${s.date}T${s.start}:00`, h = (Date.parse(end + 'Z') - Date.parse(start + 'Z')) / 3600_000, br = h > 5 ? 30 : 0
  return { id: 'new', kind: 'open', week_start: mondayOf(s.date), start, end, break_minutes: br, role: null, from: null, long: h - br / 60 }
}
export async function chosenShift(bid: string, s: NewShift): Promise<ShiftJob | { error: string }> {
  const tz = await resolveBusinessTimezone(bid), g = newGap(s)
  if (shiftInstant(g.start, tz).getTime() <= Date.now()) return { error: 'That time has already started. Pick a later one.' }
  if (g.long > 12) return { error: 'That is over 12 hours. Pick a shorter shift.' }
  const { long, ...gap } = g, c = await candidatesFor(bid, gap, await loadPicture(bid, g.week_start, addDaysYmd(g.week_start, 6)))
  return { id: 'new', title: 'Fill the shift', when: `${DAYS[new Date(s.date + 'T12:00:00Z').getUTCDay()]}, ${clock(s.start)} to ${clock(s.end)}${g.break_minutes ? ', 30 min break' : ''}`, people: faces(c.people, long) }
}
/** The same two steps the roster page takes: an open shift, then this person on it. If the second fails, the first is taken down again. */
export async function putOn(bid: string, s: NewShift & { staff_id: string }): Promise<{ status: number; body: Record<string, unknown> }> {
  const tz = await resolveBusinessTimezone(bid), g = newGap(s)
  if (shiftInstant(g.start, tz).getTime() <= Date.now()) return { status: 400, body: { error: 'That time has already started. Pick a later one.' } }
  const made = await openShiftRows(bid, [{ date: s.date, start: s.start, end: s.end, break_minutes: g.break_minutes, role: null, notes: null }])
  if (!made.ok) return { status: made.status, body: { error: made.error } }
  const r = await fillOpenShift(bid, made.ids[0], s.staff_id, false).catch((e: unknown) => ({ ok: false as const, status: 500, error: e instanceof Error ? e.message : 'The roster could not be saved.' }))
  if (!r.ok) {
    const { error } = await supabaseAdmin.from('staff_shifts').update({ status: 'cancelled', updated_at: new Date().toISOString() }).eq('id', made.ids[0]).eq('business_id', bid).eq('status', 'open')
    if (error) console.error('[aria-live] the unused open shift was not taken down:', error.message)
    return { status: r.status, body: { error: r.error } }
  }
  try { await syncNotices(bid) } catch (e) { console.error('[aria-live] notice sync failed:', e instanceof Error ? e.message : String(e)) }
  return { status: 200, body: { ok: true, name: r.name, published: r.published } }
}
/** How much of a 7 am to 5 pm trading day is still to come. */
function hoursLeft(tz: string): number { return Math.max(0, Math.min(1, (17 - hourOfDayAEST(new Date().toISOString(), tz)) / 10)) }

export async function loadPack(bid: string): Promise<Pack> {
  const tz = await resolveBusinessTimezone(bid), unread: Pack['unread'] = []
  const or = async <T>(name: Pack['unread'][number], f: () => Promise<T>, none: T): Promise<T> => { try { return await f() } catch (e) { console.error(`[aria-live] ${name}:`, e instanceof Error ? e.message : String(e)); unread.push(name); return none } }
  const par = await or('stock', () => computeParReadonly(supabaseAdmin, bid), null as Par | null)
  if (!par) unread.push('price')
  const [stock, shift, price, waiting] = await Promise.all([
    par ? or('stock', () => stockJob(bid, par), null) : null, or('shift', () => shiftJob(bid), null), par ? or('price', () => priceJob(bid, par, tz), null) : null,
    or('waiting', async () => { const { count, error } = await supabaseAdmin.from('aria_autopilot_actions').select('id', { count: 'exact', head: true }).eq('business_id', bid).eq('status', 'pending'); if (error) throw new Error(error.message); return count ?? 0 }, 0)])
  return { practice: false, weekday: new Date(businessToday(tz) + 'T12:00:00Z').getUTCDay(), stock, shift, price, waiting, unread }
}

export async function loadDay(bid: string): Promise<Day> {
  const tz = await resolveBusinessTimezone(bid), tile = await loadTile(bid)
  const { data, error } = await allRows(supabaseAdmin.from('pos_sales').select('created_at, total_amount').eq('business_id', bid).eq('status', 'completed').gte('created_at', toAESTStart(businessToday(tz), tz)).order('id'))
  if (error) throw new Error('pos_sales read failed: ' + error.message)
  const by = new Map<number, number>()
  for (const s of data ?? []) { const h = hourOfDayAEST(String(s.created_at), tz); by.set(h, (by.get(h) ?? 0) + (Number(s.total_amount) || 0)) }
  const used = [...by.keys()].sort((a, b) => a - b), hours: Day['hours'] = []
  if (used.length) for (let h = used[0]; h <= used[used.length - 1]; h++) hours.push({ h, total: Math.round((by.get(h) ?? 0) * 100) / 100 })
  return { total: tile.takings, typical: tile.typical_by_now, weekday: tile.weekday, hours }
}

/**
 * The owner held the button: that is the approval. Same two steps as the buying screen (a draft, then approve and send).
 * With no address for the supplier nothing is marked as sent: the draft is kept and the owner is told to ring.
 */
export async function orderStock(bid: string, o: { product_id: string; quantity: number; supplier_id: string }): Promise<{ status: number; body: Record<string, unknown> }> {
  const no = (error: string, status = 400) => ({ status, body: { error } })
  const [{ data: p, error }, suppliers, coming] = await Promise.all([supabaseAdmin.from('pos_products').select('id, name').eq('id', o.product_id).eq('business_id', bid).maybeSingle(), loadSuppliers(bid), onTheWay(bid)])
  if (error) return no('That item could not be read, so nothing was ordered.', 500)
  const s = suppliers.find(x => x.id === o.supplier_id)
  if (!p) return no('That item is no longer there.', 404)
  if (!s) return no('That supplier is no longer there.', 404)
  if (coming.has(o.product_id)) return no('That is already on order.', 409)
  let cost = await supplierCost(supabaseAdmin, bid, s.id, o.product_id)
  if (cost == null) cost = (await resolveCostFor(supabaseAdmin, bid, o.product_id, null).catch(() => null))?.cost ?? null
  const po = await createDraftPO(supabaseAdmin, bid, s.id, [{ product_id: o.product_id, product_name: String(p.name), quantity: o.quantity, unit_cost: cost }], 'Owner')
  if (!po) return no('The order was not saved. Please try again.', 500)
  if (!s.has_email || !process.env.RESEND_API_KEY) return { status: 200, body: { ok: true, sent: false, order_number: po.order_number, supplier: s.name } }
  const r = await approveAndSendPO(supabaseAdmin, bid, po.id, 'Owner')
  return { status: 200, body: { ok: true, sent: r.channel === 'email', order_number: po.order_number, supplier: s.name } }
}
