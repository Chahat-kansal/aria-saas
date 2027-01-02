export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
/**
 * MS-MONEY (M93d) — Stripe's messages about shops' own accounts: a payment arrived, an account changed, a shop left. A separate address with its own signing secret,
 * because Stripe sends these only to an endpoint set to "Connected accounts". Nothing is read before the signature is checked.
 * TO SWITCH ON: in Stripe, turn on Connect, add https://<domain>/api/webhooks/stripe-connect for connected accounts with the events payment_intent.succeeded,
 * account.updated, account.application.deauthorized, refund.created, refund.updated, refund.failed, radar.early_fraud_warning.created,
 * radar.early_fraud_warning.updated, charge.dispute.created, charge.dispute.updated and charge.dispute.closed, and save its secret as STRIPE_CONNECT_WEBHOOK_SECRET.
 */
import { NextResponse } from 'next/server'
import type Stripe from 'stripe'
import { paymentArrived } from '@/lib/payments/paid-event'
import { REFUND_EVENTS, refundChanged } from '@/lib/payments/read-back'
import { ALERT_EVENTS, cardAlert } from '@/lib/payments/card-alerts'
import { accountEnded, isShopsAccount, refreshConnection, stripe } from '@/lib/payments/shop-stripe'

export async function POST(req: Request) {
  const body = await req.text(), secret = process.env.STRIPE_CONNECT_WEBHOOK_SECRET
  if (!secret || !process.env.STRIPE_SECRET_KEY) return NextResponse.json({ error: 'Webhook not configured' }, { status: 503 })
  let event: Stripe.Event
  try { event = stripe().webhooks.constructEvent(body, req.headers.get('stripe-signature') ?? '', secret) } catch { return NextResponse.json({ error: 'bad signature' }, { status: 400 }) }
  // Every message here is about a shop's account. One that names none belongs to the other address.
  if (!event.account) return NextResponse.json({ ok: true })
  try {
    if (event.type === 'payment_intent.succeeded') return await paymentArrived(event)
    if (REFUND_EVENTS.includes(event.type)) return await refundChanged(event)
    if (ALERT_EVENTS.includes(event.type)) return await cardAlert(event)
    if (event.type === 'account.application.deauthorized') await accountEnded(event.account)
    if (event.type === 'account.updated') {
      // The message only says "look again": the answer comes from Stripe itself.
      const bid = (event.data.object as Stripe.Account).metadata?.business_id
      if (bid && await isShopsAccount(bid, event.account)) await refreshConnection(bid)
    }
    return NextResponse.json({ ok: true })
  } catch (e) { console.error('[stripe-connect] not finished, Stripe will send it again:', (e as Error).message); return NextResponse.json({ error: 'not finished' }, { status: 500 }) }
}
