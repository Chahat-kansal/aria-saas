import { isOpen } from '@/lib/pos/open-bill-kind'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { getRevenueByDay } from '@/lib/aria/revenue-snapshot'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { addDaysYmd, toAESTHourStart, todayAEST } from '@/lib/date-au'
import { allRows, allRowsFor } from '@/lib/pos/read-all'
import { weekOf, type BillLine, type ShelfItem, type ShopRow, type Week } from '@/lib/owner-phone/space'

/** ARIA-PHONE-6 — what the phone's 3D rooms show. Read only. Every query is for the one business the route has checked; a failed read throws, so nothing is ever shown as empty by mistake. */
const must = <T>(r: { data: T | null; error: { message: string } | null }, what: string): T => { if (r.error) throw new Error(what + ' failed: ' + r.error.message); return (r.data ?? []) as T }
const num = (v: unknown) => (v == null || !Number.isFinite(Number(v)) ? null : Number(v))

export async function loadShop(businessId: string): Promise<{ rows: ShopRow[] }> {
  const rows = must(await allRows<Record<string, unknown>>(supabaseAdmin.from('pos_tables')
    .select('id, name, display_name, table_number, seats, status, shape, element_type, pos_x, pos_y, width, height, rotation, seating_area, section, current_sale_id, occupied_since, seated_at')
    .eq('business_id', businessId).is('archived_at', null).order('id')), 'tables')
  const open = [...new Set(rows.map(r => r.current_sale_id).filter((v): v is string => typeof v === 'string' && !!v))]
  const total = new Map<string, number>(), lines = new Map<string, BillLine[]>()
  if (open.length) {
    const sales = must(await allRowsFor<Record<string, unknown>>(open, some => supabaseAdmin.from('pos_sales').select('id, total_amount, status, source').eq('business_id', businessId).in('id', some).order('id')), 'bills')
    for (const s of sales) if (isOpen(s as { status?: string; source?: string })) total.set(String(s.id), Number(s.total_amount ?? 0))
    const live = [...total.keys()]
    if (live.length) for (const i of must(await allRowsFor<Record<string, unknown>>(live, some => supabaseAdmin.from('pos_sale_items').select('id, sale_id, product_name, quantity, line_total').eq('business_id', businessId).in('sale_id', some).order('id')), 'bill lines')) {
      const k = String(i.sale_id); lines.set(k, [...(lines.get(k) ?? []), { name: String(i.product_name ?? 'Item'), qty: Number(i.quantity ?? 0), total: Number(i.line_total ?? 0) }])
    }
  }
  return { rows: rows.map(r => ({ ...(r as unknown as ShopRow), sale_total: total.get(String(r.current_sale_id)) ?? null, lines: lines.get(String(r.current_sale_id)) ?? [] })) }
}

export async function loadShelf(businessId: string): Promise<{ items: ShelfItem[]; uncounted: number }> {
  const [p, c] = await Promise.all([
    allRows<Record<string, unknown>>(supabaseAdmin.from('pos_products').select('id, name, category, category_id, stock_quantity, reorder_point, target_stock, price, image_thumb_url, image_url, track_inventory').eq('business_id', businessId).eq('is_active', true).is('deleted_at', null).order('id')),
    allRows<Record<string, unknown>>(supabaseAdmin.from('pos_categories').select('id, name').eq('business_id', businessId).order('id')),
  ])
  const groups = new Map(must(c, 'product groups').map(x => [String(x.id), String(x.name)])), all = must(p, 'products'), counted = all.filter(x => x.track_inventory === true)
  return { uncounted: all.length - counted.length, items: counted.map(x => ({ id: String(x.id), name: String(x.name), group: groups.get(String(x.category_id)) ?? (x.category ? String(x.category) : null), stock: num(x.stock_quantity) ?? 0, reorder_at: num(x.reorder_point) ?? 0, target: num(x.target_stock) ?? 0, price: num(x.price), image: (x.image_thumb_url ?? x.image_url ?? null) as string | null })) }
}

/** Seven days ending `back` weeks ago, by the shop's own clock. */
export async function loadWeek(businessId: string, back: number): Promise<Week & { today: string; hour_now: number | null }> {
  const tz = await resolveBusinessTimezone(businessId), today = todayAEST(tz), end = addDaysYmd(today, -7 * back), dates = Array.from({ length: 7 }, (_, i) => addDaysYmd(end, i - 6))
  const rows = await getRevenueByDay(businessId, dates[0], end, tz)
  return { ...weekOf(rows.map(r => ({ date: r.date, revenue: r.revenue, by_hour: r.by_hour as unknown as Record<string, number> })), dates), today, hour_now: back ? null : Number(new Date().toLocaleString('en-AU', { hour: 'numeric', hourCycle: 'h23', timeZone: tz })) }
}

/** What sold in one hour, most first. */
export async function loadSold(businessId: string, date: string, hour: number): Promise<{ items: BillLine[]; sales: number }> {
  const tz = await resolveBusinessTimezone(businessId), from = toAESTHourStart(date, hour, tz), to = new Date(Date.parse(from) + 3_600_000).toISOString()
  const ids = must(await allRows<Record<string, unknown>>(supabaseAdmin.from('pos_sales').select('id').eq('business_id', businessId).eq('status', 'completed').gte('created_at', from).lt('created_at', to).order('id')), 'sales').map(s => String(s.id))
  const by = new Map<string, BillLine>()
  if (ids.length) for (const i of must(await allRowsFor<Record<string, unknown>>(ids, some => supabaseAdmin.from('pos_sale_items').select('id, product_name, quantity, line_total').eq('business_id', businessId).in('sale_id', some).order('id')), 'items')) {
    const k = String(i.product_name ?? 'Item'), b = by.get(k) ?? { name: k, qty: 0, total: 0 }; b.qty += Number(i.quantity ?? 0); b.total += Number(i.line_total ?? 0); by.set(k, b)
  }
  return { sales: ids.length, items: [...by.values()].sort((a, b) => b.total - a.total || b.qty - a.qty).slice(0, 12) }
}
