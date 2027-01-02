export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateBody } from '@/lib/api/validate'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { managerBid } from '@/lib/access/manager-bid'
import { agentManager } from '@/lib/aria/agents/gate'
import { answerOffer, nextOffer } from '@/lib/aria/proactive/standing-offer-load'

/** MB4 + G5 — GET → the one standing check worth offering, or null. POST { key, yes } → the answer, kept. The owner, or a manager they linked. */
const Body = z.object({ key: z.string().min(1).max(200), yes: z.boolean() })
async function gate() {
  const { data: { user } } = await createServerSupabaseClient().auth.getUser()
  if (!user) return NextResponse.json({ error: 'Please sign in again.' }, { status: 401 })
  const bid = await managerBid(user.id), m = await agentManager(bid)
  return m instanceof NextResponse ? m : { bid: bid!, who: m.who }
}
export const GET = withErrorCapture('aria/standing-offer', async () => {
  const g = await gate(); if (g instanceof NextResponse) return g
  return NextResponse.json({ offer: await nextOffer(g.bid, g.who) })
})
export const POST = withErrorCapture('aria/standing-offer', async (req: Request) => {
  const g = await gate(); if (g instanceof NextResponse) return g
  const b = await validateBody(req, Body); if ('error' in b) return b.error
  const r = await answerOffer(g.bid, g.who, b.data.key, b.data.yes)
  return NextResponse.json(r.ok ? { ok: true, says: r.says } : { error: r.says }, { status: r.status })
})
