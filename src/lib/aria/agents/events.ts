import { supabaseAdmin } from '@/lib/supabase-admin'
import { allRows } from '@/lib/pos/read-all'
import { isStockTracked } from '@/lib/products/availability'

/**
 * M45 — an agent that starts when something happens. The hourly scan asks here whether it has. What was already so when the agent was hired
 * does not count: the first look only takes note. `schedule` holds on_low_stock / on_new_review / on_supplier_bill, `spec.event_state` what was seen.
 */
export const AGENT_EVENTS = ['low_stock', 'new_review', 'supplier_bill', 'missed_clock_in'] as const
export type AgentEvent = (typeof AGENT_EVENTS)[number]
export const eventOf = (schedule: string | null | undefined): AgentEvent | null => AGENT_EVENTS.find(e => schedule === 'on_' + e) ?? null

export interface EventState { since: string; low?: string[]; /** Shifts already noticed with no clock-in. */ late?: string[] }
export interface EventLook { fire: boolean; what: string; state: EventState }

const some = (n: number, one: string, many: string) => (n === 1 ? one : n + ' ' + many)

/** Products at or under the level the shop set, for stock that is counted. Pure. */
export function lowNow(rows: ReadonlyArray<{ id: string; stock_quantity: number | null; reorder_point: number | null; low_stock_threshold: number | null; track_stock?: boolean | null; track_inventory?: boolean | null }>): string[] {
  return rows.filter(p => {
    const level = Number(p.reorder_point) > 0 ? Number(p.reorder_point) : p.low_stock_threshold == null ? null : Number(p.low_stock_threshold)
    return isStockTracked(p) && p.stock_quantity != null && level !== null && Number(p.stock_quantity) <= level
  }).map(p => p.id).sort()
}

/** Throws when the records cannot be read, so the scan leaves the agent for the next hour and keeps what it had seen. */
export async function lookFor(businessId: string, event: AgentEvent, seen: EventState | null, now: Date): Promise<EventLook> {
  const state: EventState = { since: now.toISOString() }
  if (event === 'low_stock') {
    const { data, error } = await allRows(supabaseAdmin.from('pos_products').select('id, stock_quantity, reorder_point, low_stock_threshold, track_stock, track_inventory')
      .eq('business_id', businessId).eq('is_active', true).is('deleted_at', null).order('id'))
    if (error) throw new Error('stock not read: ' + error.message)
    state.low = lowNow((data ?? []) as Parameters<typeof lowNow>[0])
    if (!seen?.low) return { fire: false, what: '', state }
    const before = new Set(seen.low), fresh = state.low.filter(id => !before.has(id)).length
    return { fire: fresh > 0, what: some(fresh, 'an item ran low', 'items ran low'), state }
  }
  if (event === 'missed_clock_in') {
    const { lateNow } = await import('@/lib/staff/late-alert')
    const late = await lateNow(businessId, now), before = new Set(seen?.late ?? []), fresh = late.filter(l => !before.has(l.key))
    state.late = late.map(l => l.key)
    return { fire: !!seen?.late && fresh.length > 0, what: fresh.length === 1 ? `${fresh[0].name} has not clocked in` : `${fresh.length} people have not clocked in`, state }
  }
  if (!seen) return { fire: false, what: '', state }
  const since = async (table: 'google_reviews' | 'pos_receipt_scans' | 'supplier_invoices') => {
    let q = supabaseAdmin.from(table).select('id', { count: 'exact', head: true }).eq('business_id', businessId).gt('created_at', seen.since).lte('created_at', state.since)
    if (table === 'google_reviews') q = q.eq('has_reply', false)
    const { count, error } = await q
    if (error || typeof count !== 'number') throw new Error(table + ' not read: ' + (error?.message ?? 'no count'))
    return count
  }
  if (event === 'new_review') { const n = await since('google_reviews'); return { fire: n > 0, state, what: some(n, 'a new review came in', 'new reviews came in') } }
  // A bill that was photographed, uploaded or emailed is a scan once it has been read; older ones are supplier_invoices rows.
  const n = (await since('pos_receipt_scans')) + (await since('supplier_invoices'))
  return { fire: n > 0, state, what: some(n, 'a supplier bill arrived', 'supplier bills arrived') }
}
