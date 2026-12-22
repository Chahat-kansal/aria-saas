export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateQuery } from '@/lib/api/validate'

// M21 B6 — the query keys this route reads (all optional strings, unknown keys kept).
const RouteQuery = z.object({ cmdId: z.string().optional(), sandboxId: z.string().optional(), session_id: z.string().optional() }).passthrough()

async function _GET(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error: authErr } = await supabase.auth.getUser()
  if (authErr || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const url = new URL(req.url)
  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const sandboxId = searchParams.get('sandboxId')
  const cmdId     = searchParams.get('cmdId')
  const sessionId = searchParams.get('session_id')

  if (!sandboxId || !cmdId || !sessionId) {
    return NextResponse.json({ error: 'sandboxId, cmdId, session_id required' }, { status: 400 })
  }

  // Ownership check via session
  const { data: sess } = await supabaseAdmin.from('reel_studio_sessions')
    .select('id, business_id')
    .eq('id', sessionId).maybeSingle()
  if (!sess) return NextResponse.json({ error: 'Session not found' }, { status: 404 })

  const { data: biz } = await supabase.from('businesses').select('id')
    .eq('id', sess.business_id).eq('user_id', user.id).maybeSingle()
  if (!biz) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  // Already done — short-circuit
  // The finished file is recorded on the owner's action log (below); there is no column for it on the session.
  const { data: exported, error: expErr } = await supabaseAdmin.from('aria_autopilot_actions')
    .select('action_data').eq('business_id', sess.business_id).eq('action_data->>session_id', sessionId).eq('action_data->>cmd_id', cmdId)
    .limit(1).maybeSingle()
  if (expErr) console.error('[render-status] export lookup failed:', expErr.message)
  const doneUrl = (exported?.action_data as { url?: string } | null)?.url
  if (doneUrl) {
    return NextResponse.json({ stage: 'done', url: doneUrl, progress: 1 })
  }

  const { getRenderProgress } = await import('@remotion/vercel')
  const progress = await getRenderProgress({ sandboxId, cmdId })

  if (progress.stage === 'done') {
    const { error: sessErr } = await supabaseAdmin.from('reel_studio_sessions').update({
      status: 'completed',
    }).eq('id', sessionId)
    if (sessErr) console.error('[render-status] session not marked done:', sessErr.message)

    // Log to autopilot actions (non-fatal)
    {
      const { error: actErr } = await supabaseAdmin.from('aria_autopilot_actions').insert({
        business_id: sess.business_id,
        category: 'content',
        priority: 'routine',
        title: 'Reel exported as MP4',
        description: 'Professional edit exported via Remotion. Ready to publish.',
        status: 'executed',
        action_data: { session_id: sessionId, cmd_id: cmdId, url: progress.url },
      })
      if (actErr) console.error('[render-status] export not recorded:', actErr.message)
    }

    return NextResponse.json({ stage: 'done', url: progress.url, progress: 1 })
  }

  if (progress.stage === 'error') {
    return NextResponse.json({
      stage: 'error',
      error: (progress as { stage: 'error'; message: string }).message,
      progress: 0,
    })
  }

  if (progress.stage === 'expired') {
    return NextResponse.json({ stage: 'expired', error: 'Render job expired', progress: 0 })
  }

  // In-progress — return overall progress
  const pct = 'overallProgress' in progress ? (progress as { overallProgress: number }).overallProgress : 0
  return NextResponse.json({ stage: progress.stage, progress: pct })
}

export const GET = withErrorCapture('reels/render-status', _GET)
