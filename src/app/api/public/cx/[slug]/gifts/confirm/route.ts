export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import type Stripe from 'stripe'
import { z } from 'zod'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { resolveBusinessId } from '@/lib/aria/resolve-business'
import { getCxSession } from '@/lib/cx/get-cx-session'
import { issueGift } from '@/lib/cx/gifts'
import { findPayment } from '@/lib/payments/shop-stripe'
import { validateBody } from '@/lib/api/validate'
import { withErrorCapture } from '@/lib/api/with-error-capture'

const ConfirmBody = z.object({ payment_intent: z.string().regex(/^pi_[A-Za-z0-9]+$/) })

/** CX-APP-2 — "I have paid." We ask Stripe, not the phone, and only for the person who started the payment. */
async function _POST(req: Request, { params }: { params: { slug: string } }) {
  const bid = await resolveBusinessId(supabaseAdmin, params.slug)
  if (!bid) return NextResponse.json({ error: 'This shop was not found.' }, { status: 404 })
  const session = await getCxSession(req, bid)
  if (!session) return NextResponse.json({ error: 'Sign in to see your gift card.' }, { status: 401 })
  const parsed = await validateBody(req, ConfirmBody)
  if ('error' in parsed) return parsed.error
  // MS-MONEY (M93d) — on the shop's own account, or on Aria's for one paid before the shop connected.
  let pi: Stripe.PaymentIntent | undefined
  try { pi = (await findPayment(bid, parsed.data.payment_intent))?.pi }
  catch (e) { console.error('[cx/gifts] payment unread:', (e as Error).message); return NextResponse.json({ error: 'We could not check the payment just now. Please try again in a moment.', retry: true }, { status: 502 }) }
  if (!pi || pi.metadata?.business_id !== bid || pi.metadata?.identity_id !== session.identity_id) return NextResponse.json({ error: 'That payment was not found.' }, { status: 404 })
  const made = await issueGift(pi)
  if (!made.ok) return NextResponse.json({ error: made.error, retry: made.retry || pi.status === 'processing' }, { status: 409 })
  return NextResponse.json({ gift_id: made.id })
}
export const POST = withErrorCapture('cx/gifts:confirm', _POST)
