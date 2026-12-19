import type { SupabaseClient } from '@supabase/supabase-js'
import type { PlannedAction } from './action-planner'
import type { ExecutionResult } from './action-executor'

// M20 EXECUTOR-FIX, phase 2 — the Approve button never reports an approval that did not happen.
//
// `/api/aria/ask/action` (intent: confirm) is what the Approve card posts to. Before this, it
// answered every executed-or-not outcome with HTTP 200 and NO top-level `error`:
//     { execution_result: { ok: false, error: '…' }, status: 'failed' }
// and ProposalCard reads only `res.ok` and `data.error`, so a refused or failed action showed as
// "approved" — nothing had changed and the owner was told it had. It also CLEARED the pending
// action when the executor asked for a second confirmation, so "reply confirm" could never work
// from that path (the chat path in strategies/pending-action.ts re-stages; this one did not).
//
// M20 makes the executor refuse more often (no target named, unusable payload, a match too large),
// so leaving this as it was would have shipped more false approvals.
//
// Response shape: `execution_result` and `status` are unchanged. `error` and `needs_confirm` are
// ADDED, and only when the action did not run — additive, so an older cached card (which already
// reads `data.error`) starts telling the truth instead of breaking.

export type SettledBody = {
  execution_result: ExecutionResult
  status: 'executed' | 'failed'
  error?: string
  needs_confirm?: boolean
}

export async function settleConfirmedAction(
  supabase: SupabaseClient,
  conversationId: string,
  pending: PlannedAction,
  result: ExecutionResult,
  /** ASK-QUALITY-2 P6 — when given, every write is also scoped to the business in the query (RULE 7). */
  businessId?: string,
): Promise<SettledBody> {
  // The executor refused pending a second confirmation of scale. Keep the action staged WITH
  // confirm_mass, exactly as the chat path does, so the owner's "confirm" has something to confirm.
  if (result.requires_mass_confirm) {
    const staged = { ...pending, payload: { ...(pending.payload as Record<string, unknown>), confirm_mass: true } }
    let stageQ = supabase.from('aria_conversations').update({
      pending_action: staged,
      pending_action_expires_at: new Date(Date.now() + 10 * 60_000).toISOString(),
    }).eq('id', conversationId)
    if (businessId) stageQ = stageQ.eq('business_id', businessId)
    const { error: stageErr } = await stageQ
    if (stageErr) console.error('[aria/ask/action] mass-confirm re-stage FAILED:', stageErr.message)
    return {
      execution_result: result,
      status: 'failed',
      needs_confirm: true,
      error: result.error ?? `This affects ${result.affected_preview ?? 'many'} items — reply "confirm" to proceed.`,
    }
  }

  let clearQ = supabase.from('aria_conversations').update({
    pending_action: null,
    pending_action_expires_at: null,
  }).eq('id', conversationId)
  if (businessId) clearQ = clearQ.eq('business_id', businessId)
  const { error: clearErr } = await clearQ
  if (clearErr) console.error('[aria/ask/action] clearing the pending action FAILED:', clearErr.message)

  if (!result.ok) {
    return {
      execution_result: result,
      status: 'failed',
      error: result.error ?? 'That did not go through — nothing has changed.',
    }
  }
  return { execution_result: result, status: 'executed' }
}
