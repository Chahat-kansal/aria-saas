/** BEAT-THEM-1 — reads what was marked down, sold and thrown out. It proposes; it never changes a price. The owner's lowest margin is kept in agent_settings ('markdown_learning'). Server only. */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { allRows, allRowsFor, readAll, readAllFor } from '@/lib/pos/read-all'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { addDaysYmd, businessToday, toAESTEnd, toAESTStart, wallClockReader } from '@/lib/date-au'
import { loadDoc, mutateDoc } from '@/lib/inbox/store'
import { resolveCostBatch } from '@/lib/inventory/resolve-cost'
import { markdownDays, normaliseLearning, type LastNight, type LearningDoc, type MarkdownDay, type SoldLine } from './markdown-learning-rules'

export const LOOK_BACK = 90
export const loadLearning = async (bid: string): Promise<LearningDoc> => normaliseLearning((await loadDoc(bid, 'markdown_learning')).config)
export const saveFloor = (bid: string, floor_pct: number | null) => mutateDoc<LearningDoc>(bid, 'markdown_learning', normaliseLearning, () => ({ doc: { floor_pct } }))

export interface Rule { discount_pct: number; trigger_time: string | null; category_id: string | null }
const minuteOf = (t: string | null) => { const [h, m] = String(t ?? '').split(':').map(Number); return Number.isFinite(h) ? h * 60 + (m || 0) : 0 }
type Sold = Omit<SoldLine, 'date' | 'minute'> & { pos_sales: { created_at: string } | Array<{ created_at: string }> }
export interface History { days: MarkdownDay[]; wasteDays: number; lines: Array<SoldLine & { product_id: string }> }
/** `ids` null = every item. Throws when a read fails: half the waste would make every discount look as if it worked. */
export async function readHistory(bid: string, rules: Rule[], ids: string[] | null, from: string, to: string, tz: string): Promise<History> {
  const wall = wallClockReader(tz), a = toAESTStart(from, tz), z = toAESTEnd(to, tz), at = (iso: string) => { const w = wall(iso); return { date: w.toISOString().slice(0, 10), minute: w.getUTCHours() * 60 + w.getUTCMinutes() } }
  const COLS = 'product_id, quantity, unit_price, original_unit_price, discount_percent, line_total, pos_sales!inner(business_id, status, created_at)'
  const [sold, waste] = await Promise.all([
    ids ? readAllFor<Sold>(ids, (some, x, y) => supabaseAdmin.from('pos_sale_items').select(COLS).eq('pos_sales.business_id', bid).eq('pos_sales.status', 'completed').gte('pos_sales.created_at', a).lte('pos_sales.created_at', z).or('discount_percent.gt.0,original_unit_price.gt.0').in('product_id', some).order('id').range(x, y)) : readAll<Sold>((x, y) => supabaseAdmin.from('pos_sale_items').select(COLS).eq('pos_sales.business_id', bid).eq('pos_sales.status', 'completed').gte('pos_sales.created_at', a).lte('pos_sales.created_at', z).or('discount_percent.gt.0,original_unit_price.gt.0').order('id').range(x, y)),
    readAll<{ product_id: string | null; quantity: number | null; recorded_at: string }>((x, y) => supabaseAdmin.from('pos_waste_log').select('product_id, quantity, recorded_at').eq('business_id', bid).gte('recorded_at', a).order('id').range(x, y)),
  ])
  const lines = sold.filter(l => l.product_id).map(({ pos_sales: s, ...l }) => ({ ...l, product_id: l.product_id!, ...at((Array.isArray(s) ? s[0] : s).created_at) })), thrown = waste.map(w => ({ ...w, date: at(w.recorded_at).date }))
  const pids = [...new Set(lines.map(l => l.product_id))], prods = pids.length ? await allRowsFor(pids, some => supabaseAdmin.from('pos_products').select('id, category_id').eq('business_id', bid).in('id', some).order('id')) : { data: [], error: null }
  if (prods.error) throw new Error('items read failed: ' + prods.error.message)
  const category = new Map(((prods.data ?? []) as Array<{ id: string; category_id: string | null }>).map(p => [p.id, p.category_id])), never = 24 * 60 + 1
  const start = (pid: string) => { const c = category.get(pid), r = rules.find(x => x.category_id && x.category_id === c) ?? rules.find(x => !x.category_id); return r ? minuteOf(r.trigger_time) : never }
  return { lines, days: markdownDays(lines, thrown, start, d => addDaysYmd(d, 1)), wasteDays: new Set(thrown.map(w => w.date)).size }
}

/** How last night went: each item marked down, what sold, what was thrown out, and what was left after its cost. */
export async function lastNight(bid: string, now = new Date()): Promise<{ date: string; items: LastNight[] }> {
  const tz = await resolveBusinessTimezone(bid), date = addDaysYmd(businessToday(tz, now), -1)
  const { data, error } = await allRows(supabaseAdmin.from('pos_eod_markdown_rules').select('discount_pct, trigger_time, category_id').eq('business_id', bid).order('id')); if (error) throw new Error('rules read failed: ' + error.message)
  const h = await readHistory(bid, (data ?? []) as Rule[], null, date, date, tz), night = h.days.filter(d => d.date === date), ids = night.map(d => d.product_id); if (!ids.length) return { date, items: [] }
  const [costs, prods] = await Promise.all([resolveCostBatch(supabaseAdmin, bid, null, ids), allRowsFor(ids, some => supabaseAdmin.from('pos_products').select('id, name, gst_exempt').eq('business_id', bid).in('id', some).order('id'))])
  if (prods.error) throw new Error('items read failed: ' + prods.error.message)
  const info = new Map(((prods.data ?? []) as Array<{ id: string; name: string | null; gst_exempt: boolean | null }>).map(p => [p.id, p]))
  return { date, items: night.map(d => {
    const mine = h.lines.filter(l => l.product_id === d.product_id && l.date === date && ((Number(l.discount_percent) || 0) > 0 || Number(l.unit_price) < Number(l.original_unit_price))), p = info.get(d.product_id), cost = costs.get(d.product_id)?.cost ?? null
    let taken = 0, n = 0; for (const l of mine) { taken += Number(l.line_total) || 0; n += Number(l.quantity) || 0 }
    return { product_id: d.product_id, name: p?.name ?? 'Item', pct: d.pct, sold: d.sold, wasted: d.wasted, taken: Math.round(taken * 100) / 100, kept: cost === null ? null : Math.round((taken / (p?.gst_exempt ? 1 : 1.1) - cost * (n + d.wasted)) * 100) / 100 }
  }) }
}
