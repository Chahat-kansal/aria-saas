/** MS-MONEY (MB6) — the reads behind the promotion check. Server only. It never throws: a check that could not be made says so, and the draft is still shown. */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { allRows } from '@/lib/pos/read-all'
import { resolveCostBatch } from '@/lib/inventory/resolve-cost'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { isStockTracked } from '@/lib/products/availability'
import { todayAEST } from '@/lib/date-au'
import { checkPromo, draftFrom, draftFromText, type PromoCheck, type PromoDraft, type PromoProduct } from './promo-check'

const SOLD_DAYS = 28
type Row = { id: string; name: string; price: number | null; category_id: string | null; gst_exempt: boolean | null; tax_rate: number | null; stock_quantity: number | null; track_stock?: boolean | null; track_inventory?: boolean | null }
type Offer = { id: string; name: string | null; applies_to: string | null; product_id: string | null; product_ids: unknown; category_id: string | null; category_ids: unknown; active: boolean | null; is_active: boolean | null; starts_at: string | null; ends_at: string | null; valid_from: string | null; valid_until: string | null }

async function menu(businessId: string): Promise<Row[]> {
  const q = await allRows(supabaseAdmin.from('pos_products').select('id, name, price, category_id, gst_exempt, tax_rate, stock_quantity, track_stock, track_inventory').eq('business_id', businessId).eq('is_active', true).order('id'))
  if (q.error) throw new Error('pos_products read failed: ' + q.error.message)
  return (q.data ?? []) as Row[]
}
const ids = (v: unknown): string[] => Array.isArray(v) ? v.map(String) : []
const inWay = (o: Offer, p: Row): boolean => {
  const products = [...ids(o.product_ids), ...(o.product_id ? [o.product_id] : [])], cats = [...ids(o.category_ids), ...(o.category_id ? [o.category_id] : [])]
  return products.length || cats.length ? products.includes(p.id) || (!!p.category_id && cats.includes(p.category_id)) : true
}

async function facts(businessId: string, d: PromoDraft, all: Row[], today: string): Promise<PromoProduct[]> {
  const list = d.product_ids ? all.filter(p => d.product_ids!.includes(p.id)) : d.category_id ? all.filter(p => p.category_id === d.category_id) : all
  if (!list.length) return []
  const [costs, shelf, sold, offers] = await Promise.all([
    resolveCostBatch(supabaseAdmin, businessId, null),
    allRows(supabaseAdmin.from('pos_outlet_inventory').select('id, product_id, items_on_hand').eq('business_id', businessId).order('id')),
    allRows(supabaseAdmin.from('pos_sale_items').select('id, product_id, quantity, pos_sales!inner(business_id, status, created_at)').eq('pos_sales.business_id', businessId).eq('pos_sales.status', 'completed').gte('pos_sales.created_at', new Date(Date.now() - SOLD_DAYS * 86_400_000).toISOString()).order('id')),
    allRows(supabaseAdmin.from('pos_promotions').select('id, name, applies_to, product_id, product_ids, category_id, category_ids, active, is_active, starts_at, ends_at, valid_from, valid_until').eq('business_id', businessId).order('id')),
  ])
  for (const [what, q] of [['stock', shelf], ['sales', sold], ['offers', offers]] as const) if (q.error) throw new Error(what + ' read failed: ' + q.error.message)
  const onHand = new Map<string, number>(), units = new Map<string, number>()
  for (const r of (shelf.data ?? []) as unknown as Array<{ product_id: string; items_on_hand: number | null }>) if (r.items_on_hand !== null) onHand.set(r.product_id, (onHand.get(r.product_id) ?? 0) + Number(r.items_on_hand))
  for (const r of (sold.data ?? []) as unknown as Array<{ product_id: string | null; quantity: number | null }>) if (r.product_id) units.set(r.product_id, (units.get(r.product_id) ?? 0) + Number(r.quantity ?? 0))
  const from = d.starts ?? today, to = d.ends ?? null
  const live = ((offers.data ?? []) as unknown as Offer[]).filter(o => {
    const start = (o.starts_at ?? o.valid_from)?.slice(0, 10), end = (o.ends_at ?? o.valid_until)?.slice(0, 10)
    return o.id !== d.promotion_id && o.active !== false && o.is_active !== false && (!end || end >= from) && (!start || !to || start <= to)
  })
  return list.map(p => ({
    id: p.id, name: p.name, price: Number(p.price) || 0, gst_free: p.gst_exempt === true || (p.tax_rate !== null && p.tax_rate !== undefined && Number(p.tax_rate) === 0), cost: costs.get(p.id)?.cost ?? null,
    stock: isStockTracked(p) ? onHand.get(p.id) ?? (p.stock_quantity === null ? null : Number(p.stock_quantity)) : null,
    per_day: (units.get(p.id) ?? 0) / SOLD_DAYS, offers: live.filter(o => inWay(o, p)).map(o => o.name || 'an offer with no name'),
  }))
}

const COULD_NOT: PromoCheck = { ok: true, problems: [], checked: [], not_checked: ['margin, stock and other offers: Aria could not read your records just now.'], says: ['Not checked: margin, stock and other offers: Aria could not read your records just now.'] }
export async function checkPromoDraft(businessId: string, draft: PromoDraft | { payload: Record<string, unknown> } | { text: string }): Promise<PromoCheck> {
  try {
    const all = await menu(businessId)
    let d = 'text' in draft ? draftFromText(draft.text, all) : 'payload' in draft ? draftFrom(draft.payload) : draft
    if (d.promotion_id && !d.product_ids && !d.category_id) {
      // Changing an offer: what it is on, and whatever the change leaves alone, is on the offer itself.
      const { data, error } = await supabaseAdmin.from('pos_promotions').select('*').eq('business_id', businessId).eq('id', d.promotion_id).limit(1).maybeSingle()
      if (error) throw new Error('offer read failed: ' + error.message)
      if (data) { const was = draftFrom(data as Record<string, unknown>), sized = d.percent_off || d.dollars_off || d.bundle_price; d = { ...was, ...(sized ? { percent_off: d.percent_off, dollars_off: d.dollars_off, bundle_price: d.bundle_price } : {}), ends: d.ends ?? was.ends, promotion_id: d.promotion_id } }
    }
    return checkPromo(d, await facts(businessId, d, all, todayAEST(await resolveBusinessTimezone(businessId))))
  } catch (e) { console.error('[promo-check] not checked:', (e as Error).message); return COULD_NOT }
}
/** For a whole-shop offer an agent is about to put on by itself. Stopped when another offer already covers the whole shop, when something would sell for less than it costs, or when it could not be checked. */
export async function wholeShopOfferBlocked(businessId: string, draft: PromoDraft): Promise<string | null> {
  const c = await checkPromoDraft(businessId, { ...draft, product_ids: null, category_id: null }), stop = c.problems.filter(p => /less than|every item is already/.test(p))
  return c === COULD_NOT ? c.says[0] : stop.length ? stop.join(' ') : null
}
/** For an offer an agent is about to put on by itself: a sentence when it must not, else null. */
export async function offerBlocked(businessId: string, draft: PromoDraft): Promise<string | null> {
  const c = await checkPromoDraft(businessId, draft), stop = c.problems.filter(p => /sold out|another offer/.test(p))
  return stop.length ? stop.join(' ') : null
}
