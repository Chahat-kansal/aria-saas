/** M214 — one reading of a year of a shop's own sales for the items asked about. Server only. A failed read throws. */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { allRowsFor } from '@/lib/pos/read-all'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { addDaysYmd, businessToday, toAESTStart, toAESTWallClock } from '@/lib/date-au'
import { loadSales } from '@/lib/staff/scheduler-load'
import { priceMoves, type PriceMoves, type SoldLine } from './price-moves'

interface Line { product_id: string; quantity: number | null; returned_quantity: number | null; unit_price: number | null; original_unit_price: number | null; price_overridden: boolean | null; discount_percent: number | null; variant_id: string | null; pos_sales: { created_at: string } | null }
const MOST_ITEMS = 6

export async function loadPriceMoves(businessId: string, ids: string[]): Promise<Map<string, PriceMoves>> {
  const wanted = [...new Set(ids)].slice(0, MOST_ITEMS), out = new Map<string, PriceMoves>()
  if (!wanted.length) return out
  const tz = await resolveBusinessTimezone(businessId), today = businessToday(tz), since = toAESTStart(addDaysYmd(today, -365), tz), dayOf = (iso: string) => toAESTWallClock(iso, tz).toISOString().slice(0, 10)
  const [sales, lines] = await Promise.all([
    loadSales(businessId, since, null),
    allRowsFor<Line>(wanted, some => supabaseAdmin.from('pos_sale_items').select('product_id,quantity,returned_quantity,unit_price,original_unit_price,price_overridden,discount_percent,variant_id,pos_sales!inner(created_at,status,business_id)').in('product_id', some).eq('pos_sales.business_id', businessId).eq('pos_sales.status', 'completed').gte('pos_sales.created_at', since).order('id') as never),
  ])
  if (lines.error) throw new Error('pos_sale_items read failed: ' + lines.error.message)
  const open = new Map<string, number>(), sold = new Map<string, SoldLine[]>(wanted.map(id => [id, []]))
  for (const s of sales) { const d = dayOf(s.created_at); open.set(d, (open.get(d) ?? 0) + 1) }
  for (const l of lines.data ?? []) if (l.pos_sales) sold.get(l.product_id)?.push({
    date: dayOf(l.pos_sales.created_at), quantity: Math.max(0, (Number(l.quantity) || 0) - (Number(l.returned_quantity) || 0)), unit_price: Number(l.unit_price) || 0,
    // A size has its own price: counted as sold, not as the item's price.
    odd: !!l.price_overridden || Number(l.discount_percent) > 0 || !!l.variant_id || (l.original_unit_price !== null && Number(l.original_unit_price) !== Number(l.unit_price)),
  })
  for (const id of wanted) out.set(id, priceMoves(sold.get(id)!, open, today))
  return out
}
