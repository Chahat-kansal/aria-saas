export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateQuery } from '@/lib/api/validate'
import type { CouncilRunMeta } from '@/lib/aria/answer-council'

// M21 B6 — the query keys this route reads (all optional strings, unknown keys kept).
const RouteQuery = z.object({ limit: z.string().optional() }).passthrough()

async function getBid(supabase: ReturnType<typeof createServerSupabaseClient>, userId: string) {
  const { data: active } = await supabaseAdmin.from('user_active_business').select('business_id').eq('user_id', userId).maybeSingle()
  if (active?.business_id) return active.business_id as string
  const { data } = await supabase.from('businesses').select('id').eq('user_id', userId).eq('is_active', true).limit(1).maybeSingle()
  return data?.id ?? null
}

async function _GET(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error: authErr } = await supabase.auth.getUser()
  if (authErr || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const bid = await getBid(supabase, user.id)
  if (!bid) return NextResponse.json({ error: 'No active business' }, { status: 400 })

  const url = new URL(req.url)
  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const limit = Math.min(20, parseInt(searchParams.get('limit') ?? '7'))

  const { data: runs, error } = await supabaseAdmin
    .from('council_runs')
    .select('id, mode, created_at, brains_succeeded, brains_failed, synthesis_succeeded, fell_back_to_single_model, duration_ms, confidence_map')
    .eq('business_id', bid)
    .order('created_at', { ascending: false })
    .limit(limit)

  if (error) {
    console.error('[aria/council-runs] read failed:', error.message)
    return NextResponse.json({ error: 'Council history could not be read' }, { status: 500 })
  }

  // The four run details live in confidence_map.run_meta (see insertCouncilRun); rows before that have none.
  return NextResponse.json({
    runs: (runs ?? []).map(({ confidence_map, ...run }) => {
      const m = (confidence_map as { run_meta?: Partial<CouncilRunMeta> } | null)?.run_meta
      return { ...run, data_quality_score: m?.data_quality_score ?? null, synthesis_model: m?.synthesis_model ?? null, escalation_reason: m?.escalation_reason ?? null, honesty_flags: m?.honesty_flags ?? null }
    }),
  })
}

export const GET = withErrorCapture('aria/council-runs', _GET)
