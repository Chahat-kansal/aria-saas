import { supabaseAdmin } from '@/lib/supabase-admin'
import { allRowsFor } from '@/lib/pos/read-all'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { addDaysYmd, businessToday, toAESTStart, toAESTWallClock } from '@/lib/date-au'
import { isAuPublicHoliday, normaliseAuState } from '@/lib/au-public-holidays'
import { WEATHER_SIGNAL_TYPE } from '@/lib/promotions/weather-signal'
import { loadSales } from '@/lib/staff/scheduler-load'
import { accuracyOf, forecastDay, forecastItem, type ForecastInput, type ItemForecast } from './item-forecast'
import { tradingDate } from '@/lib/money/trading-day'

/** Eight same weekdays before each of the 28 days it is tested on. */
const HISTORY_DAYS = 92
export const MOST_ITEMS = 60

interface Line { product_id: string; quantity: number | null; returned_quantity: number | null; pos_sales: { created_at: string; outlet_id: string | null } | null }

/** M140 — one reading of the shop's past for all the items asked about. `from` null = tomorrow. */
export async function loadItemForecasts(businessId: string, ids: string[], o: { from?: string | null; days: number; outletId?: string | null }): Promise<{ from: string; days: number; /** The shop's state is not set, so its public holidays are not known. */ no_state: boolean; items: Record<string, ItemForecast> }> {
  const wanted = [...new Set(ids)].slice(0, MOST_ITEMS), tz = await resolveBusinessTimezone(businessId), today = businessToday(tz)
  const from = o.from && o.from >= today ? o.from : o.from ? today : addDaysYmd(today, 1), since = toAESTStart(addDaysYmd(today, -HISTORY_DAYS), tz)
  const [biz, sales, lines, weather] = await Promise.all([
    supabaseAdmin.from('businesses').select('business_state').eq('id', businessId).maybeSingle(),
    loadSales(businessId, since, o.outletId ?? null),
    allRowsFor<Line>(wanted, some => supabaseAdmin.from('pos_sale_items').select('product_id,quantity,returned_quantity,pos_sales!inner(created_at,status,business_id,outlet_id)').in('product_id', some).eq('pos_sales.business_id', businessId).eq('pos_sales.status', 'completed').gte('pos_sales.created_at', since).order('id') as never),
    supabaseAdmin.from('aria_signal_cache').select('cache_key,payload').eq('signal_type', WEATHER_SIGNAL_TYPE).like('cache_key', `${businessId}:%`).limit(200),
  ])
  if (lines.error) throw new Error('pos_sale_items read failed: ' + lines.error.message)
  if (biz.error) throw new Error('businesses read failed: ' + biz.error.message)
  const dayOf = (iso: string) => toAESTWallClock(iso, tz).toISOString().slice(0, 10), state = normaliseAuState((biz.data as { business_state?: string | null } | null)?.business_state)
  const shop = new Map<string, number>(), units = new Map<string, Map<string, number>>(wanted.map(id => [id, new Map()]))
  for (const s of sales) { const d = dayOf(s.created_at); shop.set(d, (shop.get(d) ?? 0) + (Number(s.total_amount) || 0)) }
  for (const l of lines.data ?? []) { if (!l.pos_sales || (o.outletId && l.pos_sales.outlet_id && l.pos_sales.outlet_id !== o.outletId)) continue; const m = units.get(l.product_id), d = dayOf(l.pos_sales.created_at); if (m) m.set(d, (m.get(d) ?? 0) + Math.max(0, (Number(l.quantity) || 0) - (Number(l.returned_quantity) || 0))) }
  const temps = new Map<string, number>()
  for (const w of weather.data ?? []) { const t = (w.payload as { max_temp_c?: unknown } | null)?.max_temp_c; if (typeof t === 'number') temps.set(String(w.cache_key).slice(-10), t) }
  const base: Omit<ForecastInput, 'units'> = { shop, today, temps, holiday: d => !!state && isAuPublicHoliday(d, state) === true }
  return { from, days: o.days, no_state: !state, items: Object.fromEntries(wanted.map(id => [id, forecastItem({ ...base, units: units.get(id)! }, from, o.days)])) }
}

/** M28 — what the whole shop usually takes on a day, by the same sums as one item. `out_by` is how far out that has been a day, null = too few days to say. */
export interface ShopForecast { ok: true; amount: number; out_by: number | null; /** A public holiday with no past one to go by. */ guess: boolean }
const kept = new Map<string, Promise<ShopForecast | { ok: false }>>()
/** Today is never part of its own history, so the answer holds all day: it is worked out once and the till and Home share it. `over` = minutes the day runs past midnight. */
export function shopForecast(businessId: string, day: string, tz: string, over: number): Promise<ShopForecast | { ok: false }> {
  const key = [businessId, day, tz, over].join('|'), had = kept.get(key)
  if (had) return had
  if (kept.size > 200) kept.clear()
  const p = readShopForecast(businessId, day, tz, over)
  kept.set(key, p); p.catch(() => kept.delete(key))
  return p
}
async function readShopForecast(businessId: string, day: string, tz: string, over: number): Promise<ShopForecast | { ok: false }> {
  const [biz, sales] = await Promise.all([supabaseAdmin.from('businesses').select('business_state').eq('id', businessId).maybeSingle(), loadSales(businessId, toAESTStart(addDaysYmd(day, -HISTORY_DAYS), tz), null)])
  if (biz.error) throw new Error('businesses read failed: ' + biz.error.message)
  const state = normaliseAuState((biz.data as { business_state?: string | null } | null)?.business_state), shop = new Map<string, number>()
  for (const s of sales) { const d = tradingDate(new Date(s.created_at), tz, over); shop.set(d, (shop.get(d) ?? 0) + (Number(s.total_amount) || 0)) }
  const i: ForecastInput = { units: shop, shop, today: day, holiday: d => !!state && isAuPublicHoliday(d, state) === true }, f = forecastDay(i, day, day)
  return f && f.qty > 0 ? { ok: true, amount: Math.round(f.qty * 100) / 100, out_by: accuracyOf(i)?.off_by ?? null, guess: f.holiday === 'no_past' } : { ok: false }
}
