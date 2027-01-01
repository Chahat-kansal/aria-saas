export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 30

import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { resolveBusinessId } from '@/lib/aria/resolve-business'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { getCxSession } from '@/lib/cx/get-cx-session'
import { resolveCxCustomer } from '@/lib/cx/resolve-cx-customer'
import { refreshChallenges } from '@/lib/cx/shop-extras'

/** M97d — this member's own challenges for the week. The app's sign-in is not the loyalty page's, so it has its own door to the same rows. */
async function _GET(req: Request, { params }: { params: { slug: string } }) {
  const bid = await resolveBusinessId(supabaseAdmin, params.slug)
  if (!bid) return NextResponse.json({ challenges: [] }, { status: 404 })
  const session = await getCxSession(req, bid)
  if (!session) return NextResponse.json({ error: 'Not signed in' }, { status: 401 })
  const me = await resolveCxCustomer<{ id: string }>(session.identity_id, bid, 'id')
  return NextResponse.json({ challenges: me ? await refreshChallenges(bid, me.id, session.identity_id) : [] })
}
export const GET = withErrorCapture('public/cx/challenges', _GET)
