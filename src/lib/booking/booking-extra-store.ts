/** STEAL-1 P3 — reads and the one write behind booking-extra.ts. Off unless the owner turned it on. */
import { allRows } from '@/lib/pos/read-all'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { hourOfDayAEST } from '@/lib/date-au'
import { loadExtras } from '@/lib/loyalty/extras-settings'
import { extraAllowed, extraNote, pickExtra, type BookingExtra, type ExtraProduct } from './booking-extra'

const COLS = 'id, name, price, is_active, status, track_stock, track_inventory, stock_quantity, age_restricted, is_age_restricted, alcohol_percentage, is_schedule_drug, requires_script, quality_hold, agent_hidden, category, pos_categories(name)'
const LOOKBACK_DAYS = 180
const MAX_SALES = 300

type Raw = Omit<ExtraProduct, 'category'> & { category: string | null; pos_categories: { name: string | null } | Array<{ name: string | null }> | null }
const toProduct = (r: Raw): ExtraProduct => {
  const c = Array.isArray(r.pos_categories) ? r.pos_categories[0] : r.pos_categories
  return { ...r, category: c?.name ?? r.category }
}

/** What a guest would be offered. `ignoreSwitch` is for the owner's own preview. */
export async function findBookingExtra(businessId: string, time: string, party: number, ignoreSwitch = false): Promise<BookingExtra | null> {
  if (!ignoreSwitch && !(await loadExtras(businessId)).booking_boost.enabled) return null
  const hour = Number(time.slice(0, 2))
  if (!Number.isInteger(hour) || hour < 0 || hour > 23) return null
  const since = new Date(Date.now() - LOOKBACK_DAYS * 86_400_000).toISOString()
  const [biz, products, sales] = await Promise.all([
    supabaseAdmin.from('businesses').select('timezone').eq('id', businessId).maybeSingle(),
    allRows(supabaseAdmin.from('pos_products').select(COLS).eq('business_id', businessId).eq('is_active', true).is('deleted_at', null).order('id')),
    allRows(supabaseAdmin.from('pos_sales').select('id, created_at').eq('business_id', businessId).eq('status', 'completed')
      .gte('created_at', since).order('created_at', { ascending: false }).order('id')),
  ])
  for (const r of [biz, products, sales]) if (r.error) throw new Error('booking extra: ' + r.error.message)
  const tz = (biz.data?.timezone as string | null) ?? null
  const ids = ((sales.data ?? []) as Array<{ id: string; created_at: string }>)
    .filter(s => Math.abs(hourOfDayAEST(s.created_at, tz) - hour) <= 1).slice(0, MAX_SALES).map(s => s.id)
  const inSales = new Map<string, Set<string>>()
  const pages = await Promise.all(Array.from({ length: Math.ceil(ids.length / 100) }, (_, i) =>
    allRows(supabaseAdmin.from('pos_sale_items').select('sale_id, product_id').eq('business_id', businessId).in('sale_id', ids.slice(i * 100, i * 100 + 100)).order('id'))))
  for (const page of pages) {
    if (page.error) throw new Error('booking extra items: ' + page.error.message)
    for (const it of (page.data ?? []) as Array<{ sale_id: string; product_id: string | null }>) {
      if (!it.product_id) continue
      const set = inSales.get(it.product_id) ?? new Set<string>()
      set.add(it.sale_id); inSales.set(it.product_id, set)
    }
  }
  const sold = new Map(Array.from(inSales).map(([id, set]) => [id, set.size]))
  return pickExtra({ products: ((products.data ?? []) as unknown as Raw[]).map(toProduct), sold, hour, party })
}

/**
 * Notes the extra on a booking that is already confirmed. The browser sends only an id: the name and
 * price come from the product row now, and it must still be allowed. Nothing is charged. Returns null
 * when it could not be added, and the guest is told so; the booking itself is never affected.
 */
export async function addExtraToBooking(businessId: string, bookingId: string, productId: string): Promise<{ name: string; price: number } | null> {
  try {
    if (!(await loadExtras(businessId)).booking_boost.enabled) return null
    const { data, error } = await supabaseAdmin.from('pos_products').select(COLS)
      .eq('id', productId).eq('business_id', businessId).is('deleted_at', null).maybeSingle()
    if (error) throw new Error(error.message)
    if (!data) return null
    const p = toProduct(data as unknown as Raw)
    if (!extraAllowed(p)) return null
    const extra = { name: p.name.trim(), price: Number(p.price) }
    const { data: saved, error: saveErr } = await supabaseAdmin.from('bookings').update({ aria_notes: extraNote(extra) })
      .eq('id', bookingId).eq('business_id', businessId).select('id')
    if (saveErr) throw new Error(saveErr.message)
    return saved?.length ? extra : null
  } catch (e) {
    console.error('[booking-extra] not added (the booking stands):', (e as Error).message)
    return null
  }
}
