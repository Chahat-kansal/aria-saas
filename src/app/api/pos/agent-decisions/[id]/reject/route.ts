export const dynamic = 'force-dynamic'
import { waitUntil } from '@vercel/functions'
import { learnFromAnswer } from '@/lib/aria/feedback/settled-rules'
import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { parseBody } from '@/lib/api/validate'

// M21 — an optional rejection reason. A missing or bad body still means "no reason", as before.
const RejectBody = z.object({
  reason: z.string().nullish(),
}).passthrough()

type Params = { params: Promise<{ id: string }> }

async function _POST(req: Request, { params }: Params) {
  const { id } = await params
  const supabase = createServerSupabaseClient()
  const { data: { user }, error: authError } = await supabase.auth.getUser()
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  // Verify ownership
  const { data: decision, error: decisionErr } = await supabase
    .from('agent_decisions')
    .select('id, business_id')
    .eq('id', id)
    .maybeSingle()
  if (decisionErr) return NextResponse.json({ error: decisionErr.message }, { status: 500 })

  if (!decision) return NextResponse.json({ error: 'Decision not found' }, { status: 404 })

  const { data: biz } = await supabase
    .from('businesses')
    .select('id')
    .eq('id', decision.business_id)
    .eq('user_id', user.id)
    .maybeSingle()

  if (!biz) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  let reason: string | undefined
  const bodyParsed = await parseBody(req, RejectBody)
  if (bodyParsed.ok) {
    const body = bodyParsed.data
    reason = body?.reason ?? undefined
  } /* reason is optional */

  const { error: updateErr } = await supabase.from('agent_decisions').update({
    status: 'rejected',
    reviewed_by: user.id,
    reviewed_at: new Date().toISOString(),
    outcome: reason ? { reason } : null,
  }).eq('id', id)
  if (updateErr) return NextResponse.json({ error: updateErr.message }, { status: 500 })

  waitUntil(learnFromAnswer(decision.business_id as string)) // M87

  return NextResponse.json({ ok: true })
}

export const POST = withErrorCapture('pos/agent-decisions/[id]/reject', _POST)