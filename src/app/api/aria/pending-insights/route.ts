export const dynamic = 'force-dynamic'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { NextResponse } from 'next/server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { foldInsights } from '@/lib/aria/insight-copies'
import { OWNER_VISIBLE_ACTIONS_OR } from '@/lib/aria/ops-alerts'

async function getBid(supabase: ReturnType<typeof createServerSupabaseClient>, userId: string): Promise<string | null> {
  const { data: active } = await supabase.from('user_active_business').select('business_id').eq('user_id', userId).maybeSingle()
  if (active?.business_id) return active.business_id as string
  const { data } = await supabase.from('businesses').select('id').eq('user_id', userId).eq('is_active', true).order('created_at', { ascending: true }).limit(1).maybeSingle()
  return data?.id ?? null
}

async function _GET() {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error: authError } = await supabase.auth.getUser()
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const bid = await getBid(supabase, user.id)
  if (!bid) return NextResponse.json({ insights: [] })

  // Use admin client to bypass RLS — we've already verified ownership via getBid
  const { supabaseAdmin } = await import('@/lib/supabase-admin')
  const { data: rows, error: queryError } = await supabaseAdmin
    .from('aria_actions')
    .select('id, category, priority, title, recommendation, expected_impact, status, source, payload, created_at')
    .eq('business_id', bid)
    .eq('status', 'pending')
    .or(OWNER_VISIBLE_ACTIONS_OR) // MOBILE-CHECK-2 F2 — no ops alerts to owners
    .order('created_at', { ascending: false })
    .limit(200)

  if (queryError) console.error('[pending-insights] query error:', queryError.message)

  // Sort: high → medium → low; remap column names to what the panel expects
  const order: Record<string, number> = { high: 0, medium: 1, low: 2 }
  const insights = foldInsights(rows ?? []) // APPROVE-FIX-1 — copies of one idea are one card
    .sort((a, b) => (order[a.priority] ?? 3) - (order[b.priority] ?? 3))
    .slice(0, 20)
    .map(r => ({
      id: r.id,
      copies: r.copies,
      category: r.category,
      priority: r.priority,
      title: r.title,
      description: r.recommendation,       // aria_actions uses 'recommendation'
      estimated_impact: r.expected_impact,  // aria_actions uses 'expected_impact'
      status: r.status,
      source: r.source,
      payload: r.payload,
      created_at: r.created_at,
    }))

  return NextResponse.json({ insights })
}

export const GET = withErrorCapture('aria/pending-insights', _GET)