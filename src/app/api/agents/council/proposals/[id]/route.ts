export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { executeProposal } from '@/lib/agents/council-executor'
import type { AgentCouncilProposal } from '@/lib/agents/types'
import { z } from 'zod'
import { validateOptionalBody } from '@/lib/api/validate'

// M21 — the owner's answer to a council proposal ('approved' or 'rejected') and an optional note.
// The handler keeps its own 'decision must be approved or rejected'.
const ProposalDecisionBody = z.object({
  decision: z.string().nullish(),
  note: z.string().nullish(),
}).passthrough()

async function _PATCH(req: Request, { params }: { params: { id: string } }) {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error: authErr } = await supabase.auth.getUser()
  if (authErr || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const parsed = await validateOptionalBody(req, ProposalDecisionBody)
  if ('error' in parsed) return parsed.error
  const body = parsed.data
  const { decision, note } = body

  if (!decision || !['approved', 'rejected'].includes(decision)) {
    return NextResponse.json({ error: 'decision must be approved or rejected' }, { status: 400 })
  }

  // Verify ownership via session → business
  const { data: proposal } = await supabaseAdmin
    .from('agent_council_proposals')
    .select('*, agent_council_sessions(business_id)')
    .eq('id', params.id)
    .maybeSingle()

  if (!proposal) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const businessId = (proposal.agent_council_sessions as Record<string, unknown> | null)?.business_id as string
  const { data: biz } = await supabase.from('businesses').select('id').eq('id', businessId).eq('user_id', user.id).maybeSingle()
  if (!biz) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  let executed = false
  let outcome: Record<string, unknown> = {}

  if (decision === 'approved') {
    // LIVE-REPAIR-3 — execution is idempotent. An already-executed proposal is refused up front.
    if (proposal.executed_at) {
      return NextResponse.json({ error: 'Proposal already executed' }, { status: 409 })
    }

    // LIVE-REPAIR-3 — every write to the proposal checks its error.
    const { error: approveErr } = await supabaseAdmin
      .from('agent_council_proposals')
      .update({ council_decision: 'approved' })
      .eq('id', params.id)
    if (approveErr) return NextResponse.json({ error: approveErr.message }, { status: 500 })

    // Claim the proposal with a CONDITIONAL update, so two concurrent approves cannot both execute:
    // only a row that is not executed and not already claimed matches. No schema change — the claim
    // marker lives in outcome_data ({ executing: true }) and is overwritten by the real outcome
    // below. A failed execution leaves no marker, so it can be approved (retried) again.
    const { data: claimed, error: claimErr } = await supabaseAdmin
      .from('agent_council_proposals')
      .update({ outcome_data: { executing: true, claimed_at: new Date().toISOString() } })
      .eq('id', params.id)
      .is('executed_at', null)
      .or('outcome_data.is.null,outcome_data->>executing.is.null')
      .select('id')
    if (claimErr) return NextResponse.json({ error: claimErr.message }, { status: 500 })
    if (!claimed || claimed.length === 0) {
      return NextResponse.json({ error: 'Proposal already executed or executing' }, { status: 409 })
    }

    let result: Awaited<ReturnType<typeof executeProposal>>
    try {
      result = await executeProposal(proposal as AgentCouncilProposal, supabaseAdmin)
    } catch (e) {
      // Release the claim so the owner can retry; then let withErrorCapture report the throw.
      const { error: releaseErr } = await supabaseAdmin
        .from('agent_council_proposals')
        .update({ outcome_data: { error: (e as Error)?.message ?? String(e) } })
        .eq('id', params.id)
      if (releaseErr) console.error('[council/proposals] release claim failed:', releaseErr.message)
      throw e
    }
    executed = result.success
    outcome = result.outcome

    const { error: execErr } = await supabaseAdmin
      .from('agent_council_proposals')
      .update({ executed_at: result.success ? new Date().toISOString() : null, outcome_data: outcome })
      .eq('id', params.id)
    if (execErr) return NextResponse.json({ error: execErr.message }, { status: 500 })

    if (result.success) {
      // LIVE-REPAIR-3 D1 — this used to write a query builder (`supabaseAdmin.rpc(...)`) as the
      // value and swallow the result, so the count never moved. Read the current value, write +1.
      const { data: sess, error: sessErr } = await supabaseAdmin
        .from('agent_council_sessions')
        .select('executed_actions')
        .eq('id', proposal.session_id)
        .maybeSingle()
      if (sessErr) {
        console.error('[council/proposals] read executed_actions failed:', sessErr.message)
      } else if (sess) {
        const { error: incErr } = await supabaseAdmin
          .from('agent_council_sessions')
          .update({ executed_actions: (Number(sess.executed_actions) || 0) + 1 })
          .eq('id', proposal.session_id)
        if (incErr) console.error('[council/proposals] increment executed_actions failed:', incErr.message)
      }
    }
  } else {
    const { error: rejectErr } = await supabaseAdmin
      .from('agent_council_proposals')
      .update({ council_decision: 'rejected', council_reasoning: note ?? 'Rejected by owner' })
      .eq('id', params.id)
    if (rejectErr) return NextResponse.json({ error: rejectErr.message }, { status: 500 })
  }

  const { data: updated } = await supabaseAdmin
    .from('agent_council_proposals')
    .select('*')
    .eq('id', params.id)
    .maybeSingle()

  return NextResponse.json({ proposal: updated, executed, outcome })
}

export const PATCH = withErrorCapture('agents/council/proposals/[id]', _PATCH)
