/**
 * MS-WATCH (M102b) — what Stripe itself says about a card payment (an online order, invoice, payment link, booking deposit, gift card or top-up): the card company thinks it is fraud (an early fraud warning), or the customer's
 * bank is disputing it. Put in front of the owner with what they can do and by when. Nothing here refunds, answers a bank or writes to a customer. The signed message
 * only says "look again": the facts are then read from Stripe, so a late or repeated message changes nothing. Server only; the caller has checked the signature.
 */
import { NextResponse } from 'next/server'
import type Stripe from 'stripe'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { createDecision } from '@/lib/decisions/createDecision'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { dollars } from '@/lib/money/made'
import { GIFT_KIND } from '@/lib/cx/gifts'
import { TOPUP_KIND } from '@/lib/loyalty/preload'
import { BOOKING_KIND } from '@/lib/bookings/deposit-pay'
import { INVOICE_KIND, LINK_KIND, payLinks } from './pay'
import { isShopsAccount, stripe, wrongMode } from './shop-stripe'

export const ALERT_EVENTS: readonly string[] = ['radar.early_fraud_warning.created', 'radar.early_fraud_warning.updated', 'charge.dispute.created', 'charge.dispute.updated', 'charge.dispute.closed']
export const FRAUD_KIND = 'card_fraud_warning', DISPUTE_KIND = 'card_dispute'
type Db = { data: unknown; error: { message: string } | null }
/** What a payment was for. */
export interface Thing {
  bid: string; id: string | null; /** "order ONL-1". */ what: string; who: string | null; /** In Australian cents; null = another currency. */ cents: number | null; amount: string
  /** Where the owner can send it back. */ refund: string; proof: string; /** An order only: can it still be held? */ hold: string
  /** Taken on Aria's own Stripe account, before the shop connected its own: the owner cannot answer a bank there. */ arias: boolean
}
const IN_STRIPE = 'in your Stripe account', IN_ARIA = 'in Settings, Payments'
const inMoney = (cents: number, currency: string) => { if (currency === 'aud') return dollars(cents / 100); const f = new Intl.NumberFormat('en-AU', { style: 'currency', currency: currency.toUpperCase(), currencyDisplay: 'code' }); return f.format(cents / 10 ** (f.resolvedOptions().maximumFractionDigits ?? 2)) }

/**
 * The one matcher: which shop's payment is this, and what was it for? Null = no shop of Aria's. A payment of the shop's that fits nothing is still returned, with its
 * amount and date. On a connected account the shop is the one Stripe says the account was made for, and words on a payment that name another shop are not believed.
 */
export async function thingFor(ids: { pi: string | null; charge: string | null }, account: string | null): Promise<Thing | null> {
  const on = account ? { stripeAccount: account } : undefined, one = async <T,>(what: string, q: PromiseLike<Db>): Promise<T | null> => { const r = await q; if (r.error) throw new Error(what + ' not read: ' + r.error.message); return r.data as T | null }
  const base = { arias: !account, hold: '', proof: 'what was bought, messages, proof they got it' }
  if (ids.pi) {
    const o = await one<{ id: string; business_id: string; order_number: string; customer_name: string | null; total: number; status: string | null }>('order', supabaseAdmin.from('pos_online_orders').select('id, business_id, order_number, customer_name, total, status').eq('stripe_payment_intent_id', ids.pi).limit(1).maybeSingle())
    if (o && account && !(await isShopsAccount(o.business_id, account))) return null
    if (o) return { ...base, bid: o.business_id, id: o.id, what: 'order ' + o.order_number, who: o.customer_name, cents: Math.round(Number(o.total) * 100), amount: dollars(Number(o.total)), refund: IN_ARIA, proof: 'the order, messages, proof it was collected or delivered', hold: o.status === 'completed' ? '' : ['rejected', 'cancelled', 'archived'].includes(o.status ?? '') ? ' The order is already off.' : ' The order has not been handed over yet, so you can still hold it.' }
  }
  if (!ids.pi && !ids.charge) return null
  const s = stripe(), p = ids.pi ? await s.paymentIntents.retrieve(ids.pi, {}, on) : await s.charges.retrieve(ids.charge!, {}, on), m = (p.metadata ?? {}) as Record<string, string>
  const bid = account ? (await s.accounts.retrieve(account)).metadata?.business_id : m.business_id
  if (!bid || (account && !(await isShopsAccount(bid, account)))) return null
  const taken = p.object === 'payment_intent' ? p.amount_received : p.amount, pay = { ...base, bid, cents: p.currency === 'aud' ? taken : null, amount: inMoney(taken, p.currency) }
  if (m.business_id === bid) {
    const row = <T,>(what: string, table: string, cols: string, id: string | undefined) => (id ? one<T>(what, supabaseAdmin.from(table).select(cols).eq('id', id).eq('business_id', bid).maybeSingle()) : null)
    if (m.kind === INVOICE_KIND) { const i = await row<{ invoice_number: string; bill_to_name: string | null }>('invoice', 'invoices', 'invoice_number, bill_to_name', m.invoice_id); if (i) return { ...pay, id: m.invoice_id, what: 'invoice ' + i.invoice_number, who: i.bill_to_name, refund: IN_STRIPE, proof: 'the invoice, messages, proof the work was done or the goods arrived' } }
    if (m.kind === LINK_KIND) { const l = (await payLinks(bid)).find(x => x.id === m.link_id); if (l) return { ...pay, id: l.id, what: `payment link “${l.what}”`, who: null, refund: IN_STRIPE } }
    if (m.kind === BOOKING_KIND) { const b = await row<{ customer_name: string | null; booking_date: string | null }>('booking', 'bookings', 'customer_name, booking_date', m.booking_id); if (b) return { ...pay, id: m.booking_id, what: 'a booking deposit' + (b.booking_date ? ' for ' + new Date(b.booking_date + 'T00:00:00Z').toLocaleDateString('en-AU', { day: 'numeric', month: 'long', timeZone: 'UTC' }) : ''), who: b.customer_name, refund: 'in Bookings', proof: 'the booking, your deposit rule, messages' } }
    if (m.kind === GIFT_KIND) return { ...pay, id: null, what: 'a gift card', who: m.recipient ? 'for ' + m.recipient : null, refund: IN_ARIA + ' (only what has not been spent goes back)', proof: 'the gift card, messages, what it has been spent on' }
    if (m.kind === TOPUP_KIND) { const c = await row<{ name: string | null }>('customer', 'pos_customers', 'name', m.customer_id); return { ...pay, id: null, what: 'a balance top-up', who: c?.name ?? null, refund: IN_ARIA + ' (only what has not been spent goes back)', proof: 'the top-up, messages, what it has been spent on' } }
  }
  const on_ = new Date(p.created * 1000).toLocaleDateString('en-AU', { day: 'numeric', month: 'long', year: 'numeric', timeZone: await resolveBusinessTimezone(bid) })
  return { ...pay, id: null, what: `a card payment of ${pay.amount} on ${on_}`, who: 'Aria cannot match it to anything, so look it up in Stripe', refund: IN_STRIPE }
}

/** In words for what the bank wrote. One not listed is said to be unknown, never guessed. */
const REASONS: Record<string, string> = { fraudulent: 'the card’s owner says they did not make this payment', product_not_received: 'the customer says they never got the order', product_unacceptable: 'the customer says the order was not as described', duplicate: 'the customer says they paid twice', credit_not_processed: 'the customer says they are still owed a refund', unrecognized: 'the customer does not recognise the payment', subscription_canceled: 'the customer says they had cancelled' }
const FRAUD: Record<string, string> = { made_with_lost_card: 'a lost card', made_with_stolen_card: 'a stolen card', made_with_counterfeit_card: 'a copied card', card_never_received: 'a card its owner never received', fraudulent_card_application: 'a card opened in someone else’s name', unauthorized_use_of_card: 'a card used without its owner’s permission' }
const day = (unix: number, tz: string) => new Date(unix * 1000).toLocaleString('en-AU', { weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit', timeZone: tz })
const who = (t: Thing) => t.what + (t.who ? ` (${t.who})` : '')

export interface Words { title: string; says: string }
const titled = (start: string, amount: string, t: Thing) => (t.what.includes(amount) ? `${start}: ${t.what}` : `${start}: ${amount} for ${t.what}`)
const ASK_ARIA = 'It was taken on Aria’s own Stripe account, before yours was connected, so you cannot answer it yourself: contact Aria now'
export function fraudWords(t: Thing, w: Pick<Stripe.Radar.EarlyFraudWarning, 'fraud_type'>): Words {
  const back = t.arias && t.refund === IN_STRIPE ? 'To refund it, contact Aria: it was taken on Aria’s own Stripe account. Do it before it becomes a dispute' : `You can refund it yourself ${t.refund}, before it becomes a dispute`
  return { title: titled('Possible stolen card', t.amount, t), says: `The card company has warned Stripe about the payment for ${who(t)}${FRAUD[w.fraud_type] ? `. It says: ${FRAUD[w.fraud_type]}` : ''}. This is a warning, not proof.${t.hold} ${back}, or leave it if you know the customer. There is no set date: a dispute can come at any time. Aria has not refunded anything.` }
}
export function disputeWords(t: Thing, d: Pick<Stripe.Dispute, 'amount' | 'currency' | 'reason' | 'status' | 'evidence_details'>, tz: string): Words {
  const asking = d.status === 'warning_needs_response', due = d.evidence_details?.due_by, amount = inMoney(d.amount, d.currency), why = REASONS[d.reason] ?? 'the bank gave no clear reason'
  const by = due ? `Answer by ${day(due, tz)}.` : 'Stripe gives no date to answer by. Look at it today.', about = `${by} This is about ${who(t)}: ${why}.`, send = t.arias ? `${ASK_ARIA} with what you have (${t.proof})` : `In your Stripe account, open Disputes: send what you have (${t.proof})`
  return asking
    ? { title: titled('A bank is asking about a payment', amount, t), says: `${about} No money has been taken back yet. ${send}${t.arias ? '' : ', or refund it there'}. If nobody answers, it can become a full dispute.` }
    : { title: titled('Card payment disputed', amount, t), says: `${about} Stripe holds this money until the bank decides, and may charge a fee. ${send}${t.arias ? '' : ', or accept it'}. Do not refund it as well, or the customer is paid twice. If nobody answers by then, the customer keeps the money.` }
}

async function card(bid: string, kind: string, ref: string): Promise<{ id: string; status: string } | null> {
  const { data, error } = await supabaseAdmin.from('aria_autopilot_actions').select('id, status').eq('business_id', bid).eq('kind', kind).contains('action_data', { ref }).limit(1)
  if (error) throw new Error('card not looked up: ' + error.message)
  return ((data ?? [])[0] as { id: string; status: string } | undefined) ?? null
}
/** Once for each thing, whatever the owner has done with it since. A new date or amount is written onto a card that is still waiting. */
async function raise(t: Thing, kind: string, ref: string, w: Words, cents: number | null, more: Record<string, unknown>): Promise<'raised' | 'known'> {
  const had = await card(t.bid, kind, ref)
  if (had) {
    if (had.status === 'pending') { const { error } = await supabaseAdmin.from('aria_autopilot_actions').update({ title: w.title, description: w.says, amount_cents: cents }).eq('id', had.id).eq('status', 'pending'); if (error) throw new Error('card not updated: ' + error.message) }
    return 'known'
  }
  if (!(await createDecision({ business_id: t.bid, domain: 'money', kind, title: w.title, subtitle: w.says, amount_cents: cents, payload: { ref, about: t.what, about_id: t.id, ...more }, aria_reason: w.says, priority: 'urgent', category: 'payments' }))) throw new Error('the owner could not be told about ' + ref)
  return 'raised'
}
/** There is nothing left to do about it. */
async function close(bid: string, kind: string, match: Record<string, unknown>, note: string): Promise<void> {
  const { error } = await supabaseAdmin.from('aria_autopilot_actions').update({ status: 'executed', resolved_at: new Date().toISOString(), outcome_note: note }).eq('business_id', bid).eq('kind', kind).eq('status', 'pending').contains('action_data', match)
  if (error) throw new Error('card not closed: ' + error.message)
}

export async function cardAlert(event: Stripe.Event): Promise<NextResponse> {
  const x = event.data.object as { id: string; payment_intent?: string | { id: string } | null; charge?: string | { id: string } | null }, idOf = (v: string | { id: string } | null | undefined) => (typeof v === 'string' ? v : v?.id ?? null), pi = idOf(x.payment_intent), charge = idOf(x.charge), account = event.account ?? null
  if (account && wrongMode(event.livemode)) return NextResponse.json({ ok: true, ignored: 'practice payment' })
  try {
    const t = await thingFor({ pi, charge }, account); if (!t) return NextResponse.json({ ok: true, ignored: 'no payment of a shop’s' })
    const on = account ? { stripeAccount: account } : undefined, bid = t.bid, payment = pi ?? charge
    if (event.type.startsWith('radar.')) {
      const w = await stripe().radar.earlyFraudWarnings.retrieve(x.id, {}, on)
      // Stripe's own word for "already refunded in full, or already disputed".
      if (!w.actionable) { await close(bid, FRAUD_KIND, { ref: 'warning:' + w.id }, 'It has since been refunded or disputed.'); return NextResponse.json({ ok: true, result: 'over' }) }
      return NextResponse.json({ ok: true, result: await raise(t, FRAUD_KIND, 'warning:' + w.id, fraudWords(t, w), t.cents, { payment }) })
    }
    const d = await stripe().disputes.retrieve(x.id, {}, on), asking = d.status === 'warning_needs_response'
    await close(bid, FRAUD_KIND, { payment }, 'The bank has since raised it itself.')
    if (!asking && d.status !== 'needs_response') {
      const note = ({ won: 'You won. The money is yours.', lost: 'The bank sided with the customer. The money went back to them.', warning_closed: 'The bank closed it. No money was taken.' } as Record<string, string>)[d.status] ?? 'Answered. The bank is deciding.'
      await close(bid, DISPUTE_KIND, { dispute: d.id }, note); return NextResponse.json({ ok: true, result: 'over' })
    }
    // A question from the bank can turn into a full dispute under the same id: that is a new thing to be told.
    if (!asking) await close(bid, DISPUTE_KIND, { ref: `question:${d.id}` }, 'It became a full dispute.')
    return NextResponse.json({ ok: true, result: await raise(t, DISPUTE_KIND, `${asking ? 'question' : 'dispute'}:${d.id}`, disputeWords(t, d, await resolveBusinessTimezone(bid)), d.currency === 'aud' ? d.amount : null, { payment, dispute: d.id, due_by: d.evidence_details?.due_by ?? null }) })
  } catch (e) { console.error('[card-alerts] not finished, Stripe will send it again:', (e as Error).message); return NextResponse.json({ error: 'not finished' }, { status: 500 }) }
}
