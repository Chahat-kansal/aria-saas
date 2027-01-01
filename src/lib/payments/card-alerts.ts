/**
 * MS-WATCH (M102b) — what Stripe itself says about an online order's card payment: the card company thinks it is fraud (an early fraud warning), or the customer's
 * bank is disputing it. Put in front of the owner with what they can do and by when. Nothing here refunds, answers a bank or writes to a customer. The signed message
 * only says "look again": the facts are then read from Stripe, so a late or repeated message changes nothing. Server only; the caller has checked the signature.
 */
import { NextResponse } from 'next/server'
import type Stripe from 'stripe'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { createDecision } from '@/lib/decisions/createDecision'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { dollars } from '@/lib/money/made'
import { isShopsAccount, stripe, wrongMode } from './shop-stripe'

export const ALERT_EVENTS: readonly string[] = ['radar.early_fraud_warning.created', 'radar.early_fraud_warning.updated', 'charge.dispute.created', 'charge.dispute.updated', 'charge.dispute.closed']
export const FRAUD_KIND = 'card_fraud_warning', DISPUTE_KIND = 'card_dispute'
interface Order { id: string; business_id: string; order_number: string; customer_name: string | null; total: number; status: string | null }

/** In words for what the bank wrote. One not listed is said to be unknown, never guessed. */
const REASONS: Record<string, string> = { fraudulent: 'the card’s owner says they did not make this payment', product_not_received: 'the customer says they never got the order', product_unacceptable: 'the customer says the order was not as described', duplicate: 'the customer says they paid twice', credit_not_processed: 'the customer says they are still owed a refund', unrecognized: 'the customer does not recognise the payment', subscription_canceled: 'the customer says they had cancelled' }
const FRAUD: Record<string, string> = { made_with_lost_card: 'a lost card', made_with_stolen_card: 'a stolen card', made_with_counterfeit_card: 'a copied card', card_never_received: 'a card its owner never received', fraudulent_card_application: 'a card opened in someone else’s name', unauthorized_use_of_card: 'a card used without its owner’s permission' }
const day = (unix: number, tz: string) => new Date(unix * 1000).toLocaleString('en-AU', { weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit', timeZone: tz })
const who = (o: Order) => `order ${o.order_number}${o.customer_name ? ` (${o.customer_name})` : ''}`
const handed = (o: Order) => o.status === 'completed' ? '' : ['rejected', 'cancelled', 'archived'].includes(o.status ?? '') ? ' The order is already off.' : ' The order has not been handed over yet, so you can still hold it.'

export interface Words { title: string; says: string }
export function fraudWords(o: Order, w: Pick<Stripe.Radar.EarlyFraudWarning, 'fraud_type'>): Words {
  return { title: `Possible stolen card: ${dollars(Number(o.total))} for order ${o.order_number}`, says: `The card company has warned Stripe about the payment for ${who(o)}${FRAUD[w.fraud_type] ? `. It says: ${FRAUD[w.fraud_type]}` : ''}. This is a warning, not proof.${handed(o)} You can refund it yourself in Settings, Payments, before it becomes a dispute, or leave it if you know the customer. There is no set date: a dispute can come at any time. Aria has not refunded anything.` }
}
export function disputeWords(o: Order, d: Pick<Stripe.Dispute, 'amount' | 'reason' | 'status' | 'evidence_details'>, tz: string): Words {
  const asking = d.status === 'warning_needs_response', due = d.evidence_details?.due_by, amount = dollars(d.amount / 100), why = REASONS[d.reason] ?? 'the bank gave no clear reason'
  const by = due ? `Answer by ${day(due, tz)}.` : 'Stripe gives no date to answer by. Look at it there today.'
  return asking
    ? { title: `A bank is asking about ${amount} for order ${o.order_number}`, says: `${by} This is about ${who(o)}: ${why}. No money has been taken back yet. In your Stripe account, open Disputes: send what you have (the order, messages, proof it was collected or delivered), or refund it there. If nobody answers, it can become a full dispute.` }
    : { title: `Card payment disputed: ${amount} for order ${o.order_number}`, says: `${by} This is about ${who(o)}: ${why}. Stripe holds this money until the bank decides, and may charge a fee. In your Stripe account, open Disputes: send what you have (the order, messages, proof it was collected or delivered), or accept it. Do not refund it as well, or the customer is paid twice. If nobody answers by then, the customer keeps the money.` }
}

async function card(bid: string, kind: string, ref: string): Promise<{ id: string; status: string } | null> {
  const { data, error } = await supabaseAdmin.from('aria_autopilot_actions').select('id, status').eq('business_id', bid).eq('kind', kind).contains('action_data', { ref }).limit(1)
  if (error) throw new Error('card not looked up: ' + error.message)
  return ((data ?? [])[0] as { id: string; status: string } | undefined) ?? null
}
/** Once for each thing, whatever the owner has done with it since. A new date or amount is written onto a card that is still waiting. */
async function raise(o: Order, kind: string, ref: string, w: Words, cents: number, more: Record<string, unknown>): Promise<'raised' | 'known'> {
  const had = await card(o.business_id, kind, ref)
  if (had) {
    if (had.status === 'pending') { const { error } = await supabaseAdmin.from('aria_autopilot_actions').update({ title: w.title, description: w.says, amount_cents: cents }).eq('id', had.id).eq('status', 'pending'); if (error) throw new Error('card not updated: ' + error.message) }
    return 'known'
  }
  if (!(await createDecision({ business_id: o.business_id, domain: 'money', kind, title: w.title, subtitle: w.says, amount_cents: cents, payload: { ref, order_id: o.id, ...more }, aria_reason: w.says, priority: 'urgent', category: 'payments' }))) throw new Error('the owner could not be told about ' + ref)
  return 'raised'
}
/** There is nothing left to do about it. */
async function close(bid: string, kind: string, match: Record<string, unknown>, note: string): Promise<void> {
  const { error } = await supabaseAdmin.from('aria_autopilot_actions').update({ status: 'executed', resolved_at: new Date().toISOString(), outcome_note: note }).eq('business_id', bid).eq('kind', kind).eq('status', 'pending').contains('action_data', match)
  if (error) throw new Error('card not closed: ' + error.message)
}

export async function cardAlert(event: Stripe.Event): Promise<NextResponse> {
  const x = event.data.object as { id: string; payment_intent?: string | { id: string } | null }, pi = typeof x.payment_intent === 'string' ? x.payment_intent : x.payment_intent?.id, account = event.account ?? null
  if (!pi) return NextResponse.json({ ok: true })
  if (account && wrongMode(event.livemode)) return NextResponse.json({ ok: true, ignored: 'practice payment' })
  try {
    const { data, error } = await supabaseAdmin.from('pos_online_orders').select('id, business_id, order_number, customer_name, total, status').eq('stripe_payment_intent_id', pi).limit(1).maybeSingle()
    if (error) throw new Error('order not read: ' + error.message)
    const o = data as Order | null
    if (!o || (account && !(await isShopsAccount(o.business_id, account)))) return NextResponse.json({ ok: true, ignored: 'no order of this shop’s' })
    const on = account ? { stripeAccount: account } : undefined, bid = o.business_id
    if (event.type.startsWith('radar.')) {
      const w = await stripe().radar.earlyFraudWarnings.retrieve(x.id, {}, on)
      // Stripe's own word for "already refunded in full, or already disputed".
      if (!w.actionable) { await close(bid, FRAUD_KIND, { ref: 'warning:' + w.id }, 'It has since been refunded or disputed.'); return NextResponse.json({ ok: true, result: 'over' }) }
      return NextResponse.json({ ok: true, result: await raise(o, FRAUD_KIND, 'warning:' + w.id, fraudWords(o, w), Math.round(Number(o.total) * 100), { payment: pi }) })
    }
    const d = await stripe().disputes.retrieve(x.id, {}, on), asking = d.status === 'warning_needs_response'
    await close(bid, FRAUD_KIND, { payment: pi }, 'The bank has since raised it itself.')
    if (!asking && d.status !== 'needs_response') {
      const note = ({ won: 'You won. The money is yours.', lost: 'The bank sided with the customer. The money went back to them.', warning_closed: 'The bank closed it. No money was taken.' } as Record<string, string>)[d.status] ?? 'Answered. The bank is deciding.'
      await close(bid, DISPUTE_KIND, { dispute: d.id }, note); return NextResponse.json({ ok: true, result: 'over' })
    }
    // A question from the bank can turn into a full dispute under the same id: that is a new thing to be told.
    if (!asking) await close(bid, DISPUTE_KIND, { ref: `question:${d.id}` }, 'It became a full dispute.')
    return NextResponse.json({ ok: true, result: await raise(o, DISPUTE_KIND, `${asking ? 'question' : 'dispute'}:${d.id}`, disputeWords(o, d, await resolveBusinessTimezone(bid)), d.amount, { payment: pi, dispute: d.id, due_by: d.evidence_details?.due_by ?? null }) })
  } catch (e) { console.error('[card-alerts] not finished, Stripe will send it again:', (e as Error).message); return NextResponse.json({ error: 'not finished' }, { status: 500 }) }
}
