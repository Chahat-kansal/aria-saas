export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import Stripe from 'stripe'
import { paymentArrived } from '@/lib/payments/paid-event'
import { ALERT_EVENTS, cardAlert } from '@/lib/payments/card-alerts'
import { REFUND_EVENTS, refundChanged } from '@/lib/payments/read-back'

// ORD-PAYMENT webhook — on payment_intent.succeeded:
//   1. Mark order paid (stripe_payment_status='succeeded', paid_at)
//   2. Auto-accept (status='accepted', accepted_at) — owner sees it ready in POS
//   3. Fire KDS (pos_kds_orders insert via shared helper, idempotent on sale_id)
//   4. earnOnSale (loyalty points, non-blocking)
//
// GROUNDING-TEETH — live vs. stubbed:
//   LIVE:    Signature verification, PI succeeded → paid + accepted + KDS + earnOnSale.
//   STUBBED: PayID one-tap preferred rail — surfaces automatically in AU if the Stripe account
//            has PayID enabled (Dashboard → Settings → Payment methods). automatic_payment_methods
//            is already set; no code change needed. Pre-Oct-2026 AU surcharge ban: PayID ~0%
//            vs card ~1.5-3% — enable it now.
//   FOUNDER TODO: register https://<domain>/api/webhooks/stripe-orders in Stripe Dashboard
//                 and paste the resulting signing secret as STRIPE_WEBHOOK_SECRET_ORDERS.
//
// MS-MONEY (M93d): what happens next lives in lib/payments/paid-event.ts, shared with webhooks/stripe-connect. New payments are on
// the shop's own account and arrive there; this address still confirms payments made on Aria's account before that.
//
// Idempotency: guarded on paid_at (skip if already marked paid) so Stripe event replays
// cannot double-accept or double-earn. DB update returns non-200 on failure → Stripe retries.

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!, { apiVersion: '2024-06-20' })

export async function POST(req: Request) {
  const body = await req.text()
  const sig = req.headers.get('stripe-signature') ?? ''
  const secret = process.env.STRIPE_WEBHOOK_SECRET_ORDERS
  if (!secret) {
    // Fail closed: returning 200 when unset would let unsigned payloads auto-accept orders.
    console.error('[stripe-orders] STRIPE_WEBHOOK_SECRET_ORDERS not set — rejecting all requests')
    return NextResponse.json({ error: 'Webhook not configured' }, { status: 503 })
  }

  let event: Stripe.Event
  try {
    event = stripe.webhooks.constructEvent(body, sig, secret)
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'bad signature' }, { status: 400 })
  }

  if (REFUND_EVENTS.includes(event.type)) return refundChanged(event)
  if (ALERT_EVENTS.includes(event.type)) return cardAlert(event) // MS-WATCH — fraud warnings and disputes
  return paymentArrived(event)
}
