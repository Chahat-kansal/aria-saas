export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { resolveBusinessId } from '@/lib/aria/resolve-business'
import { getCxSession } from '@/lib/cx/get-cx-session'
import { loadApp } from '@/lib/cx/app-settings'
import { GIFT_KIND } from '@/lib/cx/gifts'
import { shopAccount, stripe } from '@/lib/payments/shop-stripe'
import { validateBody } from '@/lib/api/validate'
import { withErrorCapture } from '@/lib/api/with-error-capture'

const GiftBody = z.object({ amount: z.number(), recipient: z.string().max(60).default(''), message: z.string().max(240).default(''), from: z.string().max(60).default('') })
const clean = (s: string) => s.replace(/[\u0000-\u001f]+/g, ' ').trim()

/** CX-APP-2 — start paying for a gift card. No card is made here: that waits for Stripe to say it was paid. */
async function _POST(req: Request, { params }: { params: { slug: string } }) {
  const bid = await resolveBusinessId(supabaseAdmin, params.slug)
  if (!bid) return NextResponse.json({ error: 'This shop was not found.' }, { status: 404 })
  const session = await getCxSession(req, bid)
  if (!session) return NextResponse.json({ error: 'Sign in to send a gift card.' }, { status: 401 })
  const parsed = await validateBody(req, GiftBody)
  if ('error' in parsed) return parsed.error
  const app = await loadApp(bid), b = parsed.data
  if (!app.gifts.on) return NextResponse.json({ error: 'This shop is not selling gift cards online just now.' }, { status: 409 })
  // Only the owner's own amounts, so a changed page cannot buy a one cent card.
  if (!app.gifts.amounts.includes(b.amount)) return NextResponse.json({ error: 'Please choose one of the amounts shown.' }, { status: 400 })
  // MS-MONEY (M93d) — into the shop's own Stripe account, or not at all. Aria never holds gift card money.
  const to = await shopAccount(bid)
  if (!to.ok) return NextResponse.json({ error: 'Card payments are not set up for this shop yet.' }, { status: 503 })
  try {
    const pi = await stripe().paymentIntents.create({
      amount: b.amount * 100, currency: 'aud', automatic_payment_methods: { enabled: true },
      metadata: { kind: GIFT_KIND, business_id: bid, identity_id: session.identity_id, recipient: clean(b.recipient), message: clean(b.message), from: clean(b.from), cents: String(b.amount * 100) },
    }, { stripeAccount: to.account })
    return NextResponse.json({ client_secret: pi.client_secret, payment_intent: pi.id, publishable_key: process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY, stripe_account: to.account })
  } catch (e) {
    console.error('[cx/gifts] payment could not start:', (e as Error).message)
    return NextResponse.json({ error: 'The payment could not start. Nothing was charged. Please try again.' }, { status: 502 })
  }
}
export const POST = withErrorCapture('cx/gifts:start', _POST)
