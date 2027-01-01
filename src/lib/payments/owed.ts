/**
 * MS-MONEY (M93d) — money that belongs to a customer: an online order paid by card, then rejected or cancelled, and not refunded. Worked out from the order and the
 * refund record each time, so no way of cancelling can hide it, and it goes away only when the money is back. Nothing here sends money. Server only.
 */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { allRows } from '@/lib/pos/read-all'
import { createDecision } from '@/lib/decisions/createDecision'
import { dollars } from '@/lib/money/made'
import { loadShop, type ShopStripeDoc } from './shop-stripe'

export const OWED_KIND = 'refund_owed'
/** A cancelled order becomes 'archived' a day later (cron/notify-ready). It is still owed. */
export const isOver = (status: string | null) => ['rejected', 'cancelled', 'archived'].includes(status ?? '')
export interface PaidOrder { id: string; order_number: string; status: string | null; total: number; stripe_payment_intent_id: string | null; stripe_payment_status: string | null }
/** In cents. `left` is what a full refund would still send; `owed` is the same once the order is off. */
export interface CardMoney { paid: number; refunded: number; left: number; owed: number }
export function cardMoney(o: PaidOrder, d: Pick<ShopStripeDoc, 'refunds'>): CardMoney | null {
  if (!o.stripe_payment_intent_id || o.stripe_payment_status !== 'succeeded') return null
  const paid = Math.round(Number(o.total) * 100), r = d.refunds[o.stripe_payment_intent_id], done = r?.state === 'done'
  const refunded = (done ? r.cents : 0) + (r?.outside ?? 0), left = done ? 0 : Math.max(0, paid - refunded)
  return { paid, refunded, left, owed: isOver(o.status) ? left : 0 }
}
export const PAID_COLUMNS = 'id, order_number, status, total, stripe_payment_intent_id, stripe_payment_status'

/** Every refund still owed, oldest first. */
export async function refundsOwed(bid: string, now = new Date()): Promise<Array<{ id: string; order_number: string; cents: number }>> {
  const { data, error } = await allRows<PaidOrder>(supabaseAdmin.from('pos_online_orders').select(PAID_COLUMNS).eq('business_id', bid).eq('stripe_payment_status', 'succeeded').in('status', ['rejected', 'cancelled', 'archived']).gte('paid_at', new Date(now.getTime() - 90 * 86_400_000).toISOString()).order('paid_at').order('id'))
  if (error) throw new Error('owed refunds not read: ' + error.message)
  if (!data?.length) return []
  const d = await loadShop(bid)
  return data.map(o => ({ id: o.id, order_number: o.order_number, cents: cardMoney(o, d)?.owed ?? 0 })).filter(o => o.cents > 0)
}

const ref = (id: string) => ({ ref: 'order:' + id })
/** Puts it in front of the owner, once for each order. */
export async function raiseOwed(bid: string, o: { id: string; order_number: string }, cents: number, why: string): Promise<void> {
  const title = `Refund still owed: ${dollars(cents / 100)} for order ${o.order_number}`
  const { data, error } = await supabaseAdmin.from('aria_autopilot_actions').select('id').eq('business_id', bid).eq('kind', OWED_KIND).eq('status', 'pending').contains('action_data', ref(o.id)).limit(1)
  if (error) throw new Error('owed refund not looked up: ' + error.message)
  const had = (data ?? [])[0] as { id: string } | undefined
  if (had) {
    const { error: e } = await supabaseAdmin.from('aria_autopilot_actions').update({ title, description: why, amount_cents: cents }).eq('id', had.id).eq('status', 'pending')
    if (e) throw new Error('owed refund not updated: ' + e.message)
    return
  }
  if (!(await createDecision({ business_id: bid, domain: 'money', kind: OWED_KIND, title, subtitle: why, amount_cents: cents, payload: { ...ref(o.id), order_id: o.id }, aria_reason: why, priority: 'urgent', category: 'payments' }))) throw new Error('the owner could not be told about the refund for ' + o.id)
}
/** The money is back. */
export async function closeOwed(bid: string, id: string): Promise<void> {
  const { error } = await supabaseAdmin.from('aria_autopilot_actions').update({ status: 'executed', resolved_at: new Date().toISOString(), outcome_note: 'The money went back to the customer.' }).eq('business_id', bid).eq('kind', OWED_KIND).eq('status', 'pending').contains('action_data', ref(id))
  if (error) console.error('[owed] card not closed:', id, error.message)
}
