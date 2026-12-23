export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 30

import { ownerRoute } from '@/lib/staff/team-actor'
import { NextResponse } from 'next/server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { runWorkforceInsights } from '@/lib/staff/workforce-brain'

async function _GET(_req: Request) {
  // Founder, 23 Dec 2026: the business owner only. A till or staff login of the business is refused.
  const g = await ownerRoute()
  if ('denied' in g) return g.denied.status === 400 ? NextResponse.json({ insights: [] }) : g.denied
  const { bid, db: supabase } = g

  const { data } = await supabase.from('aria_actions')
    .select('id, title, recommendation, expected_impact, confidence, priority, status, created_at, payload')
    .eq('business_id', bid).eq('category', 'staff').eq('source', 'workforce_brain')
    .order('created_at', { ascending: false }).limit(10)

  return NextResponse.json({ insights: data ?? [] })
}

async function _POST(_req: Request) {
  // Founder, 23 Dec 2026: the business owner only. A till or staff login of the business is refused.
  const g = await ownerRoute()
  if ('denied' in g) return g.denied
  const { bid } = g

  await runWorkforceInsights(bid)
  return NextResponse.json({ ok: true })
}

export const GET = withErrorCapture('staff/workforce-insights', _GET)
export const POST = withErrorCapture('staff/workforce-insights', _POST)
