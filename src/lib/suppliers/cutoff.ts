import { supabaseAdmin } from '@/lib/supabase-admin'
import { addDaysYmd, businessToday, toAESTStart } from '@/lib/date-au'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'

/**
 * C-D7 — A YES TO AN ORDER IS ONLY WORTH SOMETHING WHILE THE SUPPLIER STILL TAKES IT.
 *
 * The shop records which DAYS each supplier takes orders (pos_suppliers.order_cutoff_days, Monday = 0). No time of
 * day is recorded, so the card stays until that day ends and says the day, never a made-up hour. A supplier with no
 * order days written down has no cutoff, and nothing is said about one.
 */
export interface Cutoff { date: string; at: string; says: string }
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
export const isSupplierOrder = (kind: unknown): boolean => /purchase_order|reorder|restock|supplier_order/.test(String(kind ?? ''))

/** The next day this supplier takes orders, today included. Pure. */
export function nextCutoff(days: unknown, timezone: string, now = new Date()): Cutoff | null {
  const want = new Set((Array.isArray(days) ? days : []).map(Number).filter(d => Number.isInteger(d) && d >= 0 && d <= 6))
  if (!want.size) return null
  const today = businessToday(timezone, now)
  for (let i = 0; i < 7; i++) {
    const date = addDaysYmd(today, i), dow = (new Date(date + 'T00:00:00Z').getUTCDay() + 6) % 7
    if (!want.has(dow)) continue
    const when = i === 0 ? 'today' : i === 1 ? 'tomorrow' : `on ${DAYS[dow]} ${Number(date.slice(8))}/${Number(date.slice(5, 7))}`
    return { date, at: toAESTStart(addDaysYmd(date, 1), timezone), says: `They take orders ${when}. This card closes at the end of that day.` }
  }
  return null
}

/** For a card that names a supplier. Null when there is no cutoff on file, or it could not be read (the card then keeps its own expiry). */
export async function cutoffFor(businessId: string, payload: Record<string, unknown> | null | undefined, now = new Date()): Promise<Cutoff | null> {
  const p = (payload?.payload && typeof payload.payload === 'object' ? payload.payload : payload) as Record<string, unknown> | null | undefined
  const id = typeof p?.supplier_id === 'string' ? p.supplier_id : null, name = typeof p?.supplier_name === 'string' ? p.supplier_name.trim() : ''
  if (!id && !name) return null
  try {
    const q = supabaseAdmin.from('pos_suppliers').select('order_cutoff_days').eq('business_id', businessId)
    const { data, error } = await (id ? q.eq('id', id) : q.eq('name', name)).limit(2)
    if (error) throw new Error(error.message)
    if (data?.length !== 1) return null // two suppliers of one name: which one is not known
    return nextCutoff(data[0].order_cutoff_days, await resolveBusinessTimezone(businessId), now)
  } catch (e) { console.error('[cutoff] order days not read, so none is shown:', (e as Error).message); return null }
}
export const CLOSED = 'Their order day has passed, so this was not ordered. Aria will suggest it again for their next one.'
/** An order card whose supplier's order day is over. Only a card that was given an order day can be closed this way. */
export function orderClosed(d: { decision_data?: unknown; expires_at?: string | null }, now = new Date()): boolean {
  return typeof (d.decision_data as { order_by?: unknown } | null)?.order_by === 'string' && !!d.expires_at && Date.parse(d.expires_at) <= now.getTime()
}
