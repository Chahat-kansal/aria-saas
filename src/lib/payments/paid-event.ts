/**
 * What happens when Stripe says a customer's card payment arrived. Moved out of webhooks/stripe-orders so two signed doors share it: the older one, for payments on
 * Aria's own account (made before a shop connected its Stripe), and webhooks/stripe-connect, for payments on the shop's account. MS-MONEY (M93d): the account the
 * message came from must be the shop's, the amount must be exact, and each payment counts once. The caller has checked the signature.
 */
import { NextResponse } from 'next/server'
import type Stripe from 'stripe'
import { waitUntil } from '@vercel/functions'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { noted } from '@/lib/db/saved'
import { runLater } from '@/lib/db/run-later'
import { fireKdsForOrder } from '@/lib/online-orders/fireKdsForOrder'
import {
  linkCardToIdentity, resolveIdentityByCardFingerprint,
  sendCardLinkedNotice, logCardLinkEvent,
} from '@/lib/loyalty/card-link'
import { creditTopUp, TOPUP_KIND } from '@/lib/loyalty/preload'
import { GIFT_KIND, issueGift } from '@/lib/cx/gifts'
import { createDecision } from '@/lib/decisions/createDecision'
import { dollars } from '@/lib/money/made'
import { promoteOnlineSaleToCompleted } from '@/lib/pos/promote-online-sale'
import { BOOKING_KIND, settleDeposit } from '@/lib/bookings/deposit-pay'
import { INVOICE_KIND, LINK_KIND, settlePayment } from './pay'
import { isOver, raiseOwed } from './owed'
import { isShopsAccount, stripe, wrongMode } from './shop-stripe'

const KINDS = ['online_order', GIFT_KIND, TOPUP_KIND, INVOICE_KIND, LINK_KIND, BOOKING_KIND]

/** Also called by webhooks/stripe-preload, for top-ups paid on Aria's account. Throws when it is not saved. */
export async function topUpArrived(pi: Parameters<typeof creditTopUp>[0]): Promise<string> {
  const done = await creditTopUp(pi); if (done !== 'check') return done
  const why = `${dollars(pi.amount_received / 100)} came in for a top-up of ${dollars(Number(pi.metadata?.amount))}. No balance was added. Look at it in Stripe.`
  if (!(await createDecision({ business_id: pi.metadata!.business_id, domain: 'money', kind: 'card_payment_check', title: 'A balance top-up does not match', subtitle: why, amount_cents: pi.amount_received, payload: { ref: 'topup', payment: pi.id }, aria_reason: why, priority: 'urgent', category: 'payments' }))) throw new Error('the owner could not be told about ' + pi.id)
  return done
}

export async function paymentArrived(event: Stripe.Event): Promise<NextResponse> {
  if (event.type !== 'payment_intent.succeeded') {
    return NextResponse.json({ ok: true })
  }

  const pi = event.data.object as Stripe.PaymentIntent
  const meta = (pi.metadata ?? {}) as Record<string, string>
  if (!KINDS.includes(meta.kind)) return NextResponse.json({ ok: true })
  const account = event.account ?? null
  if (account) {
    if (wrongMode(event.livemode)) return NextResponse.json({ ok: true, ignored: 'practice payment' })
    let theirs: boolean
    try { theirs = !!meta.business_id && await isShopsAccount(meta.business_id, account) } catch (e) { console.error('[paid] account not checked:', (e as Error).message); return NextResponse.json({ error: 'account not checked' }, { status: 500 }) }
    // Any connected shop can write any words on its own payments, so the words alone prove nothing.
    if (!theirs) { console.error('[paid] refused: payment', pi.id, 'on', account, 'names another shop:', meta.business_id); return NextResponse.json({ ok: true, ignored: 'not this shop’s account' }) }
  } else if ([INVOICE_KIND, LINK_KIND, BOOKING_KIND].includes(meta.kind)) return NextResponse.json({ ok: true, ignored: 'never taken on Aria’s account' })
  // CX-APP-2 — a gift card bought in the customer app. The buyer's page makes it too; one payment is one card.
  if (meta.kind === GIFT_KIND) {
    const made = await issueGift(pi)
    return made.ok || !made.retry ? NextResponse.json({ ok: true }) : NextResponse.json({ error: 'gift card not saved' }, { status: 500 })
  }
  if (meta.kind === TOPUP_KIND) {
    try { return NextResponse.json({ ok: true, result: await topUpArrived(pi) }) } catch (e) { console.error('[paid] top-up not saved, Stripe will send it again:', (e as Error).message); return NextResponse.json({ error: 'top-up not saved' }, { status: 500 }) }
  }
  // MS-MONEY (M100) — an invoice or a payment link, paid by card. This signed message is the only thing that marks either one paid.
  if (meta.kind === INVOICE_KIND || meta.kind === LINK_KIND) {
    try { return NextResponse.json({ ok: true, result: await settlePayment(pi) }) } catch (e) {
      console.error('[stripe-orders] payment not recorded, Stripe will send it again:', (e as Error).message)
      return NextResponse.json({ error: 'payment not recorded' }, { status: 500 })
    }
  }
  // MS-BOOK (M198) — a booking deposit. This is the only thing that confirms a booking that was waiting for one.
  if (meta.kind === BOOKING_KIND) {
    try { return NextResponse.json({ ok: true, result: await settleDeposit(pi) }) } catch (e) { console.error('[paid] deposit not recorded, Stripe will send it again:', (e as Error).message); return NextResponse.json({ error: 'deposit not recorded' }, { status: 500 }) }
  }
  if (meta.kind !== 'online_order') return NextResponse.json({ ok: true })

  const orderId = meta.order_id
  const businessId = meta.business_id
  const now = new Date().toISOString()

  if (!orderId || !businessId) return NextResponse.json({ ok: true })

  // Idempotency guard — skip if this order is already marked paid
  const { data: current, error: readErr } = await supabaseAdmin
    .from('pos_online_orders')
    .select('paid_at, status, total, order_number, stripe_payment_intent_id')
    .eq('id', orderId)
    .eq('business_id', businessId)
    .maybeSingle()
  if (readErr) return NextResponse.json({ error: 'order not read' }, { status: 500 })
  const order = current as { paid_at: string | null; status: string | null; total: number; order_number: string; stripe_payment_intent_id: string | null } | null
  if (order?.paid_at && order.stripe_payment_intent_id === pi.id) {
    return NextResponse.json({ ok: true, status: 'already_paid' })
  }
  // Exactly this order's own payment, and exactly its total. Anything else is not accepted, and the owner is asked to look.
  const got = dollars(pi.amount_received / 100)
  const wrong = !order ? `${got} came in for an online order Aria cannot find. Look at it in Stripe.`
    : order.stripe_payment_intent_id && order.stripe_payment_intent_id !== pi.id ? `${got} came in, but it is not the payment this order was waiting for. You may need to refund it in Stripe.`
    : pi.currency !== 'aud' || pi.amount_received !== Math.round(Number(order.total) * 100) ? `${got} was paid and the order is for ${dollars(Number(order.total))}. It has not been marked as paid.` : null
  if (wrong) {
    const told = await createDecision({ business_id: businessId, domain: 'money', kind: 'card_payment_check', title: order ? `Online order ${order.order_number}: the card payment does not match` : 'A card payment has no order', subtitle: wrong, amount_cents: pi.amount_received, payload: { ref: 'order:' + orderId, payment: pi.id }, aria_reason: wrong, priority: 'urgent', category: 'payments' })
    return told ? NextResponse.json({ ok: true, status: 'check' }) : NextResponse.json({ error: 'owner not told' }, { status: 500 })
  }

  // Called off while the customer was paying. It stays off, the kitchen hears nothing, and the money is owed back: a person sends it.
  if (isOver(order!.status)) {
    const { error: offErr } = await supabaseAdmin.from('pos_online_orders').update({ stripe_payment_intent_id: pi.id, stripe_payment_status: 'succeeded', paid_at: now, updated_at: now }).eq('id', orderId).eq('business_id', businessId).is('paid_at', null)
    if (offErr) return NextResponse.json({ error: 'DB update failed' }, { status: 500 })
    await promoteOnlineSaleToCompleted(orderId, businessId)
    await raiseOwed(businessId, { id: orderId, order_number: order!.order_number }, pi.amount_received, 'The customer paid after the order was called off. Send the money back.').catch((e: Error) => console.error('[paid]', e.message)) // the order itself still shows it
    return NextResponse.json({ ok: true, status: 'refund_owed' })
  }

  // Mark payment confirmed + auto-accept — critical path; return non-200 on failure so Stripe retries
  const { error: dbErr } = await supabaseAdmin
    .from('pos_online_orders')
    .update({
      stripe_payment_intent_id: pi.id, // the order is saved before its payment is made, so this can still be empty
      stripe_payment_status: 'succeeded',
      paid_at: now,
      status: 'accepted',
      accepted_at: now,
      updated_at: now,
    })
    .eq('id', orderId)
    .eq('business_id', businessId)
    .is('paid_at', null)

  if (dbErr) {
    console.error('[stripe-orders webhook] DB update failed:', dbErr.message)
    return NextResponse.json({ error: 'DB update failed' }, { status: 500 })
  }

  // FIX-ONLINE-PAY-1 A3 — money has arrived, so the sale becomes revenue HERE and nowhere earlier.
  // Guarded .eq('status','pending') so a replayed webhook can never resurrect a sale that has since
  // been voided or refunded — Stripe retries, and this endpoint is signature-verified but not
  // once-only. Awaited (not waitUntil) because it is the money write: if it fails we return non-200
  // and let Stripe retry, exactly as the order update above does.
  await promoteOnlineSaleToCompleted(orderId, businessId)

  // KDS fire — non-blocking via waitUntil so Stripe sees 200 within 30 s.
  // Loyalty earn fires on pickup (status → completed) via online-orders/[id] PATCH.
  const bid = businessId
  const eid = event.id

  waitUntil((async () => {
    try {
      await fireKdsForOrder(orderId, bid)
    } catch (kdsErr) {
      runLater(supabaseAdmin.from('activity_log').insert({
        business_id: bid,
        action_type: 'stripe_webhook_kds_error',
        description: '[stripe-orders] KDS fire failed: ' + (kdsErr as Error).message,
        metadata: { order_id: orderId, stripe_event_id: eid, pi_id: pi.id },
        created_at: now,
      }), 'stripe-orders')
    }
  })())

  // LOYALTY-LOOP-2 — card-linked auto-earn. Non-blocking: a linking failure
  // must never hold up order acceptance/KDS. Only ever runs for a real
  // Stripe card payment (this route only exists for online orders, and we
  // additionally confirm pm.type === 'card' below — PayID/other rails never
  // reach this branch).
  waitUntil((async () => {
    try {
      await linkOrAutoAttachCard(pi, bid, orderId, meta, account)
    } catch (linkErr) {
      runLater(supabaseAdmin.from('activity_log').insert({
        business_id: bid,
        action_type: 'loyalty_card_link_error',
        description: '[stripe-orders] card link/auto-attach failed: ' + (linkErr as Error).message,
        metadata: { order_id: orderId, stripe_event_id: eid, pi_id: pi.id },
        created_at: now,
      }), 'stripe-orders')
    }
  })())

  return NextResponse.json({ ok: true })
}

/**
 * LOYALTY-LOOP-2 — the payment card becomes the loyalty key.
 *
 * LINK: a customer IS already attached (place-order requires a cx_session —
 * guest checkout is disabled, so customer_id is resolved for every online
 * order today). Every card-paid order therefore links the card to that
 * customer's loyalty identity (idempotent — re-linking the same card is a
 * no-op). First-ever link for an identity fires the one-time consent notice.
 *
 * AUTO-ATTACH: defensive/forward-compatible. Under today's mandatory-login
 * online-order flow this branch never actually fires (customer_id is always
 * already resolved before Stripe is even invoked) — it exists so this
 * exact mechanism works immediately the day either guest checkout is
 * re-enabled, or an in-person Stripe Terminal integration is added (neither
 * exists yet — see PRE-FLIGHT). Scope boundary: if no pos_customers row
 * exists yet for the resolved identity at this business, auto-attach is
 * skipped rather than fabricating one with no identifying info — sale-row
 * backfill for a saleless paid order is intentionally not implemented here.
 */
async function linkOrAutoAttachCard(
  pi: Stripe.PaymentIntent,
  businessId: string,
  orderId: string,
  meta: Record<string, string>,
  account: string | null,
): Promise<void> {
  const pmId = typeof pi.payment_method === 'string' ? pi.payment_method : pi.payment_method?.id
  if (!pmId) return

  const pm = account ? await stripe().paymentMethods.retrieve(pmId, {}, { stripeAccount: account }) : await stripe().paymentMethods.retrieve(pmId)
  if (pm.type !== 'card' || !pm.card?.fingerprint) return // guardrail: card payments only

  const fingerprint = pm.card.fingerprint
  const brand = pm.card.brand ?? null
  const last4 = pm.card.last4 ?? null

  const customerId = meta.customer_id || null

  if (customerId) {
    const { data: cust, error: custErr } = await supabaseAdmin
      .from('pos_customers')
      .select('loyalty_identity_id')
      .eq('id', customerId)
      .eq('business_id', businessId)
      .maybeSingle()
    if (custErr) { console.error('[card-link] customer not read, card not linked:', custErr.message); return }
    const identityId = (cust as { loyalty_identity_id: string | null } | null)?.loyalty_identity_id
    if (!identityId) return // no loyalty identity on this customer — nothing to link

    const result = await linkCardToIdentity({ businessId, identityId, fingerprint, brand, last4 })
    if (result.isNewLink) {
      await sendCardLinkedNotice({ businessId, customerId })
      await logCardLinkEvent({
        businessId, actionType: 'loyalty_card_link_created',
        description: 'Card linked for automatic future earn',
        metadata: { order_id: orderId, customer_id: customerId, brand, last4 },
      })
    }
    return
  }

  // Auto-attach branch — see function header comment for why this is currently unreachable.
  const { data: order, error: orderErr } = await supabaseAdmin
    .from('pos_online_orders')
    .select('customer_id')
    .eq('id', orderId)
    .maybeSingle()
  // Not knowing who is on the order is not the same as nobody: never attach over an unread one.
  if (orderErr) { console.error('[card-link] order not read, nobody attached:', orderErr.message); return }
  if ((order as { customer_id: string | null } | null)?.customer_id) return // already attached — never override

  const match = await resolveIdentityByCardFingerprint({ businessId, fingerprint })
  if (!match) return

  const { data: existingCust, error: existingErr } = await supabaseAdmin
    .from('pos_customers')
    .select('id')
    .eq('business_id', businessId)
    .eq('loyalty_identity_id', match.identityId)
    .is('deleted_at', null)
    .maybeSingle()
  if (existingErr) { console.error('[card-link] customer not read, nobody attached:', existingErr.message); return }
  const matchedCustomerId = (existingCust as { id: string } | null)?.id
  if (!matchedCustomerId) return // no existing membership at this business to attach to

  noted(await supabaseAdmin.from('pos_online_orders').update({ customer_id: matchedCustomerId }).eq('id', orderId), 'pos_online_orders update')
  await logCardLinkEvent({
    businessId, actionType: 'loyalty_card_auto_attach',
    description: 'Customer auto-attached via linked card — no scan, no sign-in',
    metadata: { order_id: orderId, customer_id: matchedCustomerId, brand, last4 },
  })
}