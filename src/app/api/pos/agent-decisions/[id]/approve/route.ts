export const dynamic = 'force-dynamic'
import { waitUntil } from '@vercel/functions'
import { learnFromAnswer } from '@/lib/aria/feedback/settled-rules'
import { z } from 'zod'
import { validateOptionalBody } from '@/lib/api/validate'
import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { executeApprovedDecision } from '@/lib/pos/agent-executor'

/** M11P2 — what the owner was told was done first, sent back to go ahead. */
const Even = z.object({ even: z.string().max(200).nullish() }).passthrough()
type Params = { params: Promise<{ id: string }> }

async function _POST(req: Request, { params }: Params) {
  const { id } = await params
  const supabase = createServerSupabaseClient()
  const { data: { user }, error: authError } = await supabase.auth.getUser()
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  // Verify ownership
  const { data: decision, error: decisionErr } = await supabase
    .from('agent_decisions')
    .select('id, business_id, agent_type, status')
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

  // Mark reviewed_by before executing
  const { error: reviewErr } = await supabase.from('agent_decisions').update({
    reviewed_by: user.id,
    reviewed_at: new Date().toISOString(),
  }).eq('id', id)
  // LIVE-REPAIR-5 — don't execute a decision whose review could not be recorded.
  if (reviewErr) return NextResponse.json({ error: reviewErr.message }, { status: 500 })

  const body = await validateOptionalBody(req, Even)
  if ('error' in body) return body.error
  const result = await executeApprovedDecision(id, supabase, body.data.even ?? null)
  if (result.asks) return NextResponse.json({ ok: false, already: true, message: result.message, error: result.message, even: result.asks.even }, { status: 409 })
  waitUntil(learnFromAnswer(decision.business_id as string)) // M87

  return NextResponse.json({
    ok: result.ok,
    message: result.message,
    outcome: result.outcome,
  }, { status: result.ok ? 200 : 500 })
}

export const POST = withErrorCapture('pos/agent-decisions/[id]/approve', _POST)