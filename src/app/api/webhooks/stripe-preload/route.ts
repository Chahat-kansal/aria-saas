export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import Stripe from 'stripe'
import { topUpArrived } from '@/lib/payments/paid-event'

// LOY-PRELOAD webhook — credits a stored-value load only after Stripe confirms payment. Idempotent: the
// credit RPC is keyed on the payment_intent, so a webhook retry/replay can never double-credit. Requires
// STRIPE_WEBHOOK_SECRET_PRELOAD (founder-console TODO: add this signing secret for the preload endpoint).

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!, { apiVersion: '2024-06-20' })

export async function POST(req: Request) {
  const body = await req.text()
  const sig = req.headers.get('stripe-signature') ?? ''
  const secret = process.env.STRIPE_WEBHOOK_SECRET_PRELOAD
  if (!secret) return NextResponse.json({ error: 'preload webhook not configured' }, { status: 503 })

  let event: Stripe.Event
  try {
    event = stripe.webhooks.constructEvent(body, sig, secret)
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'bad signature' }, { status: 400 })
  }

  // MS-MONEY (M93d) — new top-ups are on the shop's own account and arrive at webhooks/stripe-connect. This address still credits
  // the ones paid on Aria's account before that, so a message about any other account is not for it.
  if (event.account) return NextResponse.json({ ok: true })
  try {
    if (event.type === 'checkout.session.completed') {
      const s = event.data.object as Stripe.Checkout.Session
      const pi = typeof s.payment_intent === 'string' ? s.payment_intent : s.payment_intent?.id ?? null
      if (s.payment_status === 'paid' && pi) await topUpArrived({ id: pi, status: 'succeeded', currency: s.currency ?? '', amount_received: s.amount_total ?? 0, metadata: s.metadata })
    } else if (event.type === 'payment_intent.succeeded') {
      await topUpArrived(event.data.object as Stripe.PaymentIntent)
    }
  } catch (e) {
    // This used to answer 200, so Stripe never sent it again and a paid top-up could be lost. The credit is keyed on the payment: sending again is harmless.
    console.error('[preload webhook] not saved, Stripe will send it again:', (e as Error).message)
    return NextResponse.json({ error: 'top-up not saved' }, { status: 500 })
  }
  return NextResponse.json({ ok: true })
}
