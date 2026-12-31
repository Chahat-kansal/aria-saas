/**
 * ARIA-LIVE-1 — the shop's real day for the Today screen. Server only. Every figure comes from the engine that already
 * owns it (reorder: par-levels and buying, cover: staff/cover, takings: revenue-snapshot). Nothing is worked out twice
 * and nothing is made up: an unknown cost or speed stays null and the screen says so.
 */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { resolveCostFor } from '@/lib/inventory/resolve-cost'
import { packConversion } from '@/lib/inventory/uom'
import { allRows } from '@/lib/pos/read-all'
import { computeParReadonly } from '@/lib/inventory/par-levels'
import { createDraftPO, approveAndSendPO, productSupplierMap, supplierCost } from '@/lib/inventory/buying'
import { resolveCostFor } from '@/lib/inventory/resolve-cost'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { addDaysYmd, businessToday, hourOfDayAEST, toAESTEnd, toAESTStart } from '@/lib/date-au'
import { loadTile } from '@/lib/owner-app/phone-data'
import { loadPicture } from '@/lib/staff/shift-requests-store'
import { whoCanCover } from '@/lib/staff/cover'
import { crateOf, DAYS, type Day, type Pack, type PriceJob, type ShiftJob, type StockJob, type Supplier } from './pack'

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

type Par = Awaited<ReturnType<typeof computeParReadonly>>
async function stockJob(bid: string, par: Par): Promise<StockJob | null> {
  const low = par.rows.filter(r => r.below_reorder && !r.no_history && r.units_per_day > 0)
  if (!low.length) return null
  const [coming, made, suppliers] = await Promise.all([onTheWay(bid),
    // A flat white is made, not bought: its ingredients are what runs out.
    allRows(supabaseAdmin.from('recipes').select('product_id, linked_product_id').eq('business_id', bid).is('deleted_at', null).order('id')), loadSuppliers(bid)])
  const recipe = new Set(read('recipes', made).flatMap(r => [r.product_id, r.linked_product_id]).filter(Boolean).map(String))
  const can = low.filter(r => !coming.has(r.product_id) && !recipe.has(r.product_id)).slice(0, 40)
  if (!can.length) return null
  const from = await productSupplierMap(supabaseAdmin, bid, can.map(r => r.product_id), new Map(suppliers.map(s => [s.id, s.name])))
  const r = can.find(x => from.has(x.product_id)) ?? can[0], supplier = suppliers.find(s => s.id === from.get(r.product_id)?.id) ?? null
  const { data: p, error } = await supabaseAdmin.from('pos_products').select('name, unit, purchase_uom, purchase_uom_qty').eq('id', r.product_id).eq('business_id', bid).maybeSingle()
  if (error) throw new Error('pos_products read failed: ' + error.message)
  let unit_cost = await supplierCost(supabaseAdmin, bid, supplier?.id ?? null, r.product_id)
  if (unit_cost == null) unit_cost = (await resolveCostFor(supabaseAdmin, bid, r.product_id, null).catch(() => null))?.cost ?? null
  const pack = packConversion((p ?? {}) as Parameters<typeof packConversion>[0]), step = crateOf(r.suggested_qty, pack.ok ? pack.factor : null)
  return { product_id: r.product_id, name: r.name, on_hand: r.on_hand, per_day: r.units_per_day, suggested: r.suggested_qty, step, unit_cost, supplier, suppliers: supplier ? [] : suppliers, note: r.cover_confidence === 'ok' ? null : r.confidence_note }
}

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
      people: c.people.slice(0, 3).map(p => ({ id: p.id, first: p.first, busy: p.busy, over: p.over_38 ? +(p.hours_week + long).toFixed(1) : null, note: p.busy ? 'Not free' : p.over_38 ? `On ${p.hours_week} hours` : p.has_skill === false ? 'Free, other role' : 'Free' })) }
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
