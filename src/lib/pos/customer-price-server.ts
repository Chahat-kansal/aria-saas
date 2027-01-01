import type { SupabaseClient } from '@supabase/supabase-js'
import { allRows, allRowsFor } from '@/lib/pos/read-all'
import { resolveOutletId } from '@/lib/inventory/outlet-stock'
import { priceDifferences, type OpenPrice, type PriceRules, type SoldLine, type Standing } from '@/lib/pos/customer-price'

/** Loyalty › Member pricing keeps its switch on this promotion and its percentage on this group (api/loyalty/member-pricing). */
export const MEMBER_GROUP = 'Members', MEMBER_PROMO = 'Member pricing'
const cents = (n: unknown) => Math.round((Number(n) || 0) * 100)
type Row = Record<string, unknown>

/** Null = this shop has no customer prices. Throws when something could not be read: that is not the same thing. */
export async function readPriceRules(db: SupabaseClient, businessId: string, policies: unknown): Promise<PriceRules | null> {
  const [g, l, m] = await Promise.all([
    db.from('pos_customer_groups').select('id, name, discount_percent').eq('business_id', businessId),
    db.from('pos_price_lists').select('id, name, customer_group_ids').eq('business_id', businessId).eq('is_active', true),
    db.from('pos_promotions').select('active, customer_group_id, discount_percent').eq('business_id', businessId).eq('name', MEMBER_PROMO).limit(1),
  ])
  const bad = g.error ?? l.error ?? m.error
  if (bad) throw new Error(bad.message)
  const groups = (g.data ?? []) as Row[], promo = ((m.data ?? []) as Row[])[0]
  const memberGroup = promo ? groups.find(x => x.id === promo.customer_group_id) ?? groups.find(x => x.name === MEMBER_GROUP) : undefined
  const member = promo?.active && memberGroup && Number(promo.discount_percent) > 0 ? { group_id: String(memberGroup.id), percent: Math.min(90, Number(promo.discount_percent)) } : null
  const percents = groups.filter(x => x.id !== memberGroup?.id && Number(x.discount_percent) > 0).map(x => ({ id: String(x.id), name: String(x.name), percent: Math.min(100, Number(x.discount_percent)) }))
  const ids = ((l.data ?? []) as Row[]).map(x => String(x.id))
  const prices = new Map<string, Record<string, number>>()
  if (ids.length > 0) {
    const { data, error } = await allRowsFor(ids, some => db.from('pos_price_list_items').select('price_list_id, product_id, price').in('price_list_id', some).order('id'))
    if (error) throw new Error(error.message)
    for (const i of (data ?? []) as Row[]) { const p = Number(i.price); if (!(p > 0)) continue; const k = String(i.price_list_id); prices.set(k, { ...prices.get(k), [String(i.product_id)]: p }) }
  }
  const lists = ((l.data ?? []) as Row[]).filter(x => prices.has(String(x.id))).map(x => ({ id: String(x.id), name: String(x.name), group_ids: ((x.customer_group_ids as string[] | null) ?? []).map(String), prices: prices.get(String(x.id))! }))
  const open = await readOpenPrices(db, businessId)
  if (!member && percents.length === 0 && lists.length === 0 && open.length === 0) return null

  // What a timed price is hiding (due-prices.ts puts the timed price ON the item and the normal one here).
  const [timed, once] = await Promise.all([
    db.from('scheduled_price_changes').select('product_id, original_price, timed_price').eq('business_id', businessId).eq('is_active', true).not('product_id', 'is', null),
    db.from('pos_scheduled_price_changes').select('product_id, original_price, new_price').eq('business_id', businessId).eq('status', 'active').not('ends_at', 'is', null),
  ])
  if (timed.error ?? once.error) throw new Error((timed.error ?? once.error)!.message)
  const maybe = [...((timed.data ?? []) as Row[]).map(t => ({ id: String(t.product_id), now: t.timed_price, was: t.original_price })), ...((once.data ?? []) as Row[]).map(t => ({ id: String(t.product_id), now: t.new_price, was: t.original_price }))].filter(t => Number(t.was) > 0)
  const normal: Record<string, number> = {}
  if (maybe.length > 0) {
    const { data, error } = await allRowsFor([...new Set(maybe.map(t => t.id))], some => db.from('pos_products').select('id, price').eq('business_id', businessId).in('id', some).order('id'))
    if (error) throw new Error(error.message)
    const now = new Map(((data ?? []) as Row[]).map(p => [String(p.id), p.price]))
    for (const t of maybe) if (cents(now.get(t.id)) === cents(t.now)) normal[t.id] = Number(t.was)
  }
  return { stack: (policies as { price_stack?: { on?: boolean } } | null)?.price_stack?.on === true, member, groups: percents, lists, normal, ...(open.length ? { open } : {}), ...(open.some(o => o.outlet) ? { home_outlet: await resolveOutletId(db, businessId) } : {}) }
}

/** Price sets that have a start date, and prices for buying several. A price that does not say when it applies is left out. */
async function readOpenPrices(db: SupabaseClient, businessId: string): Promise<OpenPrice[]> {
  const [sets, rows, points] = await Promise.all([
    db.from('pos_price_sets').select('id, name, is_default').eq('business_id', businessId),
    allRows(db.from('pos_product_prices').select('id, price_set_id, product_id, outlet_id, quantity, price, valid_from, valid_until').eq('business_id', businessId).not('valid_from', 'is', null).order('id')),
    // No business on this table: only what belongs to one of this shop's items is used, below.
    allRows(db.from('pos_price_points').select('id, product_id, outlet_id, quantity, price').gte('quantity', 2).order('id')),
  ])
  const bad = sets.error ?? rows.error ?? points.error
  if (bad) throw new Error(bad.message)
  const names = new Map(((sets.data ?? []) as Row[]).filter(s => !s.is_default).map(s => [String(s.id), String(s.name)])), now = Date.now()
  const where = (r: Row) => (r.outlet_id ? { outlet: String(r.outlet_id) } : {}), many = (n: number) => `${n} or more`
  const out: OpenPrice[] = ((rows.data ?? []) as Row[]).filter(r => names.has(String(r.price_set_id)) && Number(r.price) > 0 && !(r.valid_until && Date.parse(String(r.valid_until)) <= now)).map(r => {
    const min = Math.max(1, Number(r.quantity) || 1), name = names.get(String(r.price_set_id))!
    return { product_id: String(r.product_id), price: Number(r.price), kind: 'set', why: min > 1 ? `${name}, ${many(min)}` : name, min, from: Date.parse(String(r.valid_from)), ...(r.valid_until ? { until: Date.parse(String(r.valid_until)) } : {}), ...where(r) }
  })
  const several = ((points.data ?? []) as Row[]).filter(r => r.product_id && Number(r.price) > 0)
  if (several.length > 0) {
    const { data, error } = await allRowsFor([...new Set(several.map(r => String(r.product_id)))], some => db.from('pos_products').select('id').eq('business_id', businessId).in('id', some).order('id'))
    if (error) throw new Error(error.message)
    const mine = new Set(((data ?? []) as Row[]).map(p => String(p.id)))
    for (const r of several) if (mine.has(String(r.product_id))) out.push({ product_id: String(r.product_id), price: Number(r.price), kind: 'several', why: many(Number(r.quantity)), min: Number(r.quantity), ...where(r) })
  }
  return out
}

/** Two columns name a customer's group; both are in use. Null = no such customer here. */
export async function readStanding(db: SupabaseClient, businessId: string, customerId: string): Promise<Standing | null> {
  const { data, error } = await db.from('pos_customers').select('customer_group_id, group_id, price_list_id').eq('id', customerId).eq('business_id', businessId).maybeSingle()
  if (error) throw new Error(error.message)
  return data ? { groups: [...new Set([data.customer_group_id, data.group_id].filter(Boolean).map(String))], list: (data.price_list_id as string | null) ?? null } : null
}

/** After the sale is saved: the same sum with today's prices. What differs is written in the audit log, not put right. */
export async function checkSoldPrices(db: SupabaseClient, o: { businessId: string; userId: string; saleId: string; customerId: string | null; items: SoldLine[]; queuedAt: string | null; posUserId: string | null; outletId?: string | null }): Promise<number> {
  const claimed = o.items.some(i => i.price_kind)
  if (!claimed && !o.customerId) return 0
  const { data: biz, error } = await db.from('businesses').select('enterprise_policies').eq('id', o.businessId).maybeSingle()
  if (error) throw new Error(error.message)
  const rules = await readPriceRules(db, o.businessId, biz?.enterprise_policies)
  if (!rules && !claimed) return 0
  const who = o.customerId ? await readStanding(db, o.businessId, o.customerId) : null
  const ids = [...new Set(o.items.map(i => i.product_id).filter((x): x is string => !!x && !x.startsWith('custom')))]
  const { data, error: pErr } = ids.length ? await allRowsFor(ids, some => db.from('pos_products').select('id, price, is_weight_based, builder_type').eq('business_id', o.businessId).in('id', some).order('id')) : { data: [], error: null }
  if (pErr) throw new Error(pErr.message)
  const diff = priceDifferences(o.items, rules, who, new Map(((data ?? []) as Row[]).map(p => [String(p.id), { price: Number(p.price) || 0, noList: !!p.is_weight_based || !!p.builder_type }])), { now: o.queuedAt ? Date.parse(o.queuedAt) : undefined, outlet: o.outletId })
  if (diff.length === 0) return 0
  const { writeAuditLog } = await import('@/lib/pos/check-permission'), { logActivity } = await import('@/lib/aria/brain')
  const gap = diff.reduce((s, d) => s + (d.charged - d.set_price) * d.quantity, 0)
  await writeAuditLog(db, { business_id: o.businessId, action: 'price_differs', sale_id: o.saleId, performed_by: o.userId, pos_user_id: o.posUserId, amount: Math.round(gap * 100) / 100, reason_note: o.queuedAt ? 'Sold with no signal, at the prices the till had then' : 'The prices changed while the order was open, or the customer price was not given', metadata: { sold_at: o.queuedAt, lines: diff.slice(0, 50) } })
  await logActivity(o.businessId, 'price_differs', `${diff.length === 1 ? `${diff[0].name} was` : `${diff.length} items were`} sold at a different price from the one set now: A$${Math.abs(gap).toFixed(2)} ${gap < 0 ? 'less' : 'more'}${o.queuedAt ? ' (sold with no signal)' : ''}`, { sale_id: o.saleId }).catch(() => {})
  return diff.length
}
