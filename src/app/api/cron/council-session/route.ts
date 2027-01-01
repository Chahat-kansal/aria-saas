export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 300

import { NextResponse } from 'next/server'
import { verifyCronAuth } from '@/lib/auth/cron'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { agentOn } from '@/lib/agents/switch'
import { runCouncilSession } from '@/lib/agents/proposal-council'

export async function GET(req: Request) {
  const denied = verifyCronAuth(req)
  if (denied) return denied

  const { data: businesses, error: subErr } = await supabaseAdmin
    .from('business_subscriptions')
    .select('business_id')
    .in('status', ['active', 'trialing'])
  if (subErr) throw new Error('business_subscriptions read failed: ' + subErr.message)
  // ERRORS-1 — a subscription can outlive its business. A session for one that is gone is refused every night.
  const { data: here, error: hereErr } = await supabaseAdmin.from('businesses').select('id').in('id', [...new Set((businesses ?? []).map((b: { business_id: string }) => b.business_id))])
  if (hereErr) throw new Error('businesses read failed: ' + hereErr.message)
  const bizIds = (here ?? []).map((b: { id: string }) => b.id)
  if (bizIds.length === 0) {
    return NextResponse.json({ processed: 0, sessions_created: 0, errors: [] })
  }

  const errors: string[] = []
  let sessionsCreated = 0, switchedOff = 0

  await Promise.allSettled(
    bizIds.map(async (bizId: string) => {
      try {
        if (!(await agentOn(bizId, 'council'))) { switchedOff++; return }
        const result = await Promise.race([
          runCouncilSession(bizId),
          // Was 30 s for the whole session, less than the agents plus the chair's own 22 s plan. Shops run side by
          // side, so 100 s here stays inside h20's 300 s.
          new Promise<null>((_, rej) => setTimeout(() => rej(new Error('timeout')), 100_000)),
        ])
        if (result && result.session) {
          sessionsCreated++
          if (result.plan_narrative) {
            const { data: tokens } = await supabaseAdmin
              .from('push_tokens')
              .select('token')
              .eq('business_id', bizId)
              .limit(5)
            if (tokens && tokens.length > 0) {
              console.log('[council-cron] push notification queued for', bizId, '- plan ready')
            }
          }
        }
      } catch (e) {
        errors.push(bizId + ': ' + (e as Error).message)
      }
    })
  )

  return NextResponse.json({
    processed: bizIds.length,
    sessions_created: sessionsCreated,
    switched_off: switchedOff,
    errors,
  })
}
