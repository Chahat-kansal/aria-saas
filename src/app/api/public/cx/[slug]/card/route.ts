export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { resolveBusinessId } from '@/lib/aria/resolve-business'
import { getCxSession } from '@/lib/cx/get-cx-session'
import { resolveCxCustomer } from '@/lib/cx/resolve-cx-customer'
import { claimCard, loadCard } from '@/lib/cx/visit-card-store'
import { withErrorCapture } from '@/lib/api/with-error-capture'

/** CX-APP-2 — open the full card. Who, which card and which reward all come from the server; nothing is sent. */
async function _POST(req: Request, { params }: { params: { slug: string } }) {
  const bid = await resolveBusinessId(supabaseAdmin, params.slug)
  if (!bid) return NextResponse.json({ error: 'This shop was not found.' }, { status: 404 })
  const session = await getCxSession(req, bid)
  if (!session) return NextResponse.json({ error: 'Sign in to open your card.' }, { status: 401 })
  const me = await resolveCxCustomer<{ id: string }>(session.identity_id, bid, 'id')
  if (!me) return NextResponse.json({ error: 'We could not find your membership here.' }, { status: 404 })
  const got = await claimCard(bid, me.id)
  if (!got.ok) return NextResponse.json({ error: got.error }, { status: got.status })
  return NextResponse.json({ reward: { label: got.label, points: got.points, image_url: got.image_url }, card: await loadCard(bid, me.id) })
}
export const POST = withErrorCapture('cx/card:open', _POST)
