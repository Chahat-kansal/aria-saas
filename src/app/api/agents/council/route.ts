export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { venueDayRange } from '@/lib/agents/council-day'

async function _GET(_req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error: authErr } = await supabase.auth.getUser()
  if (authErr || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { data: biz, error: bizErr } = await supabase.from('businesses').select('id, timezone').eq('user_id', user.id).eq('is_active', true).maybeSingle()
  // Logged, not 500'd: a multi-business owner makes this .maybeSingle() error (>1 row), and before
  // FIX-ROUND-3A that error was discarded into the empty response below. Behaviour kept; now visible.
  if (bizErr) console.error('[agents/council] business read failed', bizErr.message)
  if (!biz) return NextResponse.json({ session: null, proposals: [], pending_count: 0, auto_executed_count: 0, has_conflicts: false })

  // FIX-ROUND-3A P4 (audit N6) — "today" is the VENUE's day. The writer stamps session_date with the
  // UTC date of a 20:00 UTC run (= the venue's next morning), so matching session_date against the
  // UTC date now lost the plan every day from 11 am AEDT. Match on when the session was created.
  const range = venueDayRange((biz as { timezone?: string | null }).timezone ?? null)
  const { data: session, error: sessionErr } = await supabaseAdmin
    .from('agent_council_sessions')
    .select('*')
    .eq('business_id', biz.id)
    .gte('created_at', range.startIso)
    .lt('created_at', range.endIso)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (sessionErr) return NextResponse.json({ error: sessionErr.message }, { status: 500 })

  if (!session) {
    // FIX-ROUND-3A P4 — additive: is this business on the council dispatcher's list at all? The cron
    // (api/cron/council-session) only runs businesses with an active/trialing business_subscriptions
    // row; a business without one was told "it runs automatically every day", which was false.
    const { count: subCount, error: subErr } = await supabaseAdmin
      .from('business_subscriptions')
      .select('business_id', { count: 'exact', head: true })
      .eq('business_id', biz.id)
      .in('status', ['active', 'trialing'])
    if (subErr) console.error('[agents/council] subscription read failed', subErr.message)
    const scheduled = subErr ? null : (subCount ?? 0) > 0
    return NextResponse.json({ session: null, proposals: [], pending_count: 0, auto_executed_count: 0, has_conflicts: false, scheduled })
  }

  const { data: proposals } = await supabaseAdmin
    .from('agent_council_proposals')
    .select('*')
    .eq('session_id', session.id)
    .order('urgency', { ascending: true })

  const sorted = (proposals ?? []).sort((a: Record<string, unknown>, b: Record<string, unknown>) => {
    const urgencyOrder: Record<string, number> = { critical: 0, high: 1, normal: 2, low: 3 }
    const ua = urgencyOrder[String(a.urgency ?? 'normal')] ?? 2
    const ub = urgencyOrder[String(b.urgency ?? 'normal')] ?? 2
    if (ua !== ub) return ua - ub
    return Number(b.projected_impact_dollars ?? 0) - Number(a.projected_impact_dollars ?? 0)
  })

  const pendingCount = sorted.filter((p: Record<string, unknown>) => !p.council_decision).length
  const autoExecutedCount = sorted.filter((p: Record<string, unknown>) => p.executed_at).length
  const hasConflicts = sorted.some((p: Record<string, unknown>) =>
    Array.isArray(p.conflicts_with) && (p.conflicts_with as string[]).length > 0)

  return NextResponse.json({
    session,
    proposals: sorted,
    pending_count: pendingCount,
    auto_executed_count: autoExecutedCount,
    has_conflicts: hasConflicts,
  })
}

export const GET = withErrorCapture('agents/council', _GET)
