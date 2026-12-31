/** M222 — the hand-over of 18+ goods, kept in the till's audit table (pos_audit_log). Server only. No name, no birth date, no ID number. */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { writeAuditLog } from '@/lib/pos/check-permission'
import { allRows } from '@/lib/pos/read-all'
import { isRefusedWhy, lines18, postcodeOf, REFUSED, type HandOver, type RefusedWhy } from './age'

export const CHECKED = 'age_id_checked', REFUSED_ACTION = 'age_refused'
export type Where = 'till' | 'pickup' | 'delivery' | 'online'
export const WHERE: Record<Where, string> = { till: 'At the till', pickup: 'At pick-up', delivery: 'At the door', online: 'Online, before the order' }
interface Meta { order_id?: string; order_number?: string; where?: Where; items?: string[]; postcode?: string | null; by?: string | null; note?: string | null; ref?: string }
interface Row { id: string; action: string; reason_code: string | null; created_at: string; metadata: Meta | null }

export async function recordRefusal(businessId: string, r: { why: RefusedWhy; where: Where; items: string[]; note?: string | null; by?: string | null; performedBy?: string | null; orderId?: string | null; orderNumber?: string | null; postcode?: string | null; at?: string | null; ref?: string | null }): Promise<boolean> {
  return writeAuditLog(supabaseAdmin, {
    business_id: businessId, action: REFUSED_ACTION, reason_code: r.why, reason_note: REFUSED[r.why], performed_by: r.performedBy ?? null,
    metadata: { where: r.where, items: r.items.slice(0, 30).map(i => String(i).slice(0, 120)), note: r.note?.trim().slice(0, 200) || null, by: r.by?.slice(0, 80) || null, postcode: r.postcode ?? null, ...(r.orderId ? { order_id: r.orderId, order_number: r.orderNumber } : {}), ...(r.at ? { happened_at: r.at } : {}), ...(r.ref ? { ref: r.ref } : {}) },
  })
}

/** What was recorded at the hand-over of these orders, newest first wins. */
export async function handOvers(businessId: string, orders: Array<{ id: string; created_at?: string | null; items?: unknown }>): Promise<{ by: Map<string, HandOver>; error: string | null }> {
  const need = orders.filter(o => lines18(o.items).length > 0)
  const by = new Map<string, HandOver>()
  if (!need.length) return { by, error: null }
  const since = need.map(o => o.created_at ?? '').sort()[0] || new Date(Date.now() - 30 * 86400000).toISOString()
  const { data, error } = await allRows(supabaseAdmin.from('pos_audit_log').select('id, action, reason_code, created_at, metadata')
    .eq('business_id', businessId).in('action', [CHECKED, REFUSED_ACTION]).gte('created_at', since).order('created_at', { ascending: false }).order('id'))
  if (error) return { by, error: error.message }
  const ids = new Set(need.map(o => o.id))
  for (const r of (data ?? []) as unknown as Row[]) {
    const id = r.metadata?.order_id
    if (!id || !ids.has(id) || by.has(id)) continue
    by.set(id, { result: r.action === CHECKED ? 'checked' : 'refused', reason: isRefusedWhy(r.reason_code) ? REFUSED[r.reason_code] : null, at: r.created_at, by: r.metadata?.by ?? null })
  }
  return { by, error: null }
}

export type HandOverAsk = { result?: unknown; reason?: unknown; note?: unknown }
/** Staff or the shop's driver: "ID checked", or "Refused" with a reason. The order itself is not changed. */
export async function recordHandOver(businessId: string, orderId: string, ask: HandOverAsk, who: { performedBy?: string | null; by?: string | null }): Promise<{ ok: true; hand: HandOver } | { ok: false; status: number; error: string }> {
  const { data: o, error } = await supabaseAdmin.from('pos_online_orders').select('id, order_number, items, fulfillment_type, delivery_address, status, sale_id').eq('id', orderId).eq('business_id', businessId).maybeSingle()
  if (error) return { ok: false, status: 500, error: 'The order could not be read. Please try again.' }
  if (!o) return { ok: false, status: 404, error: 'That order was not found.' }
  const need = lines18(o.items)
  if (!need.length) return { ok: false, status: 400, error: 'Nothing on this order is 18+.' }
  if (['completed', 'cancelled', 'rejected', 'archived'].includes(String(o.status))) return { ok: false, status: 409, error: 'This order is already finished.' }
  const where: Where = o.fulfillment_type === 'delivery' ? 'delivery' : 'pickup', at = new Date().toISOString()
  if (ask.result === 'refused') {
    if (!isRefusedWhy(ask.reason)) return { ok: false, status: 400, error: 'Choose why it was refused.' }
    const ok = await recordRefusal(businessId, { why: ask.reason, where, items: need.map(i => i.product_name ?? 'Item'), note: typeof ask.note === 'string' ? ask.note : null, by: who.by, performedBy: who.performedBy, orderId, orderNumber: String(o.order_number ?? ''), postcode: where === 'delivery' ? postcodeOf(o.delivery_address as string | null) : null })
    return ok ? { ok: true, hand: { result: 'refused', reason: REFUSED[ask.reason], at, by: who.by ?? null } } : { ok: false, status: 500, error: 'That was not saved. Please try again.' }
  }
  if (ask.result !== 'checked') return { ok: false, status: 400, error: 'Choose ID checked or Refused.' }
  const ok = await writeAuditLog(supabaseAdmin, { business_id: businessId, action: CHECKED, performed_by: who.performedBy ?? null, sale_id: (o.sale_id as string | null) ?? null, metadata: { order_id: orderId, order_number: o.order_number, where, by: who.by?.slice(0, 80) || null } })
  if (!ok) return { ok: false, status: 500, error: 'That was not saved. Please try again.' }
  if (o.sale_id) { const { error: e } = await supabaseAdmin.from('pos_sales').update({ age_verified: true }).eq('id', o.sale_id as string).eq('business_id', businessId); if (e) console.error('[age] sale not marked:', e.message) }
  return { ok: true, hand: { result: 'checked', reason: null, at, by: who.by ?? null } }
}

export interface RefusalRow { id: string; at: string; where: string; why: string; items: string[]; order: string | null; postcode: string | null; by: string | null; note: string | null }
/** The list for the owner to read or print, and how many orders with 18+ goods were delivered in the same time (Victoria asks for both). */
export async function refusals(businessId: string, from: string, to: string): Promise<{ rows: RefusalRow[]; delivered: number }> {
  const [log, done] = await Promise.all([
    allRows(supabaseAdmin.from('pos_audit_log').select('id, action, reason_code, reason_note, created_at, metadata').eq('business_id', businessId).eq('action', REFUSED_ACTION).gte('created_at', from).lt('created_at', to).order('created_at', { ascending: false }).order('id')),
    allRows(supabaseAdmin.from('pos_online_orders').select('id, items').eq('business_id', businessId).eq('status', 'completed').eq('fulfillment_type', 'delivery').gte('created_at', from).lt('created_at', to).order('id')),
  ])
  if (log.error || done.error) throw new Error((log.error ?? done.error)!.message)
  const seen = new Set<string>()
  return {
    rows: ((log.data ?? []) as unknown as Array<Row & { reason_note: string | null; metadata: (Meta & { happened_at?: string }) | null }>).flatMap(r => {
      const m = r.metadata ?? {}
      if (m.ref) { if (seen.has(m.ref)) return []; seen.add(m.ref) } // a till that sent the same one twice after losing its signal
      return [{ id: r.id, at: (m as { happened_at?: string }).happened_at ?? r.created_at, where: WHERE[m.where ?? 'till'] ?? '', why: isRefusedWhy(r.reason_code) ? REFUSED[r.reason_code] : r.reason_note ?? '', items: m.items ?? [], order: m.order_number ?? null, postcode: m.postcode ?? null, by: m.by ?? null, note: m.note ?? null }]
    }),
    delivered: ((done.data ?? []) as Array<{ items: unknown }>).filter(o => lines18(o.items).length > 0).length,
  }
}
