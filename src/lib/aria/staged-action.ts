/**
 * FIX-SWEEP-A PHASE 6 — what a tap on a staged-action card does, decided purely.
 *
 * `StagedActionCard` (AriaFloatingPanel, POS Ask) renders the same ActionApprovalCard the default Ask
 * surface uses; this decides the outcome of each tap so it can be tested without a DOM. The requests
 * are lib/aria/action-approval.ts's — no new approval path. NOTHING here executes: Approve hands the
 * host the word `confirm` to send as an ordinary turn (the server's pending-action lane and every gate
 * behind it decide), Reject names the route that only clears.
 */
import { actionDecisionRequest, type ProposedAction } from './action-approval'

export type StagedState = 'pending' | 'working' | 'approved' | 'rejected' | 'replaced' | 'error'
export type StagedTap = 'approve' | 'save_plan' | 'edit' | 'reject'

export interface StagedOutcome {
  /** New card state; undefined = unchanged. */
  state?: StagedState
  note: string | null
  /** A turn the host sends on this conversation through its normal send path. */
  send?: string
  /** Text the host puts in its composer. */
  prefill?: string
  /** A request the card makes itself (reject only). */
  request?: { url: string; body: Record<string, unknown> }
}

export const BUSY_NOTE = 'Aria is still answering — tap again in a moment. Nothing has run.'
export const NO_CONVERSATION_NOTE = 'This is not attached to a conversation yet, so it cannot be approved. Nothing has run.'
export const CANCEL_FAILED_NOTE = 'Could not cancel just now. It has NOT run — tap Reject again, or it expires on its own in 30 minutes.'

export function stagedTap(tap: StagedTap, ctx: { conversationId: string | null; busy?: boolean; planned?: ProposedAction }): StagedOutcome {
  switch (tap) {
    case 'approve':
      if (ctx.busy) return { note: BUSY_NOTE }
      if (!ctx.conversationId) return { state: 'error', note: NO_CONVERSATION_NOTE }
      return { state: 'approved', note: null, send: String(actionDecisionRequest('approve', ctx.conversationId, ctx.planned).body.message) }
    case 'save_plan':
      if (ctx.busy) return { note: BUSY_NOTE }
      return { state: 'approved', note: null, send: '[ARIA_SAVE_PLAN]' }
    case 'edit':
      return { note: 'Say what to change — Aria will draft a new version for you to approve.', prefill: 'Change it: ' }
    case 'reject':
      if (!ctx.conversationId) return { state: 'rejected', note: null }
      return { state: 'working', note: null, request: actionDecisionRequest('reject', ctx.conversationId) }
  }
}

/** The cancel route's answer → the card's state. Only an explicit `cancelled` counts as rejected. */
export function rejectSettled(ok: boolean, body: { status?: string } | null): StagedOutcome {
  return ok && body?.status === 'cancelled'
    ? { state: 'rejected', note: null }
    : { state: 'error', note: CANCEL_FAILED_NOTE }
}

/** A card superseded by a newer proposal keeps its record but loses its buttons. */
export function stagedShownState(state: StagedState, active: boolean): StagedState {
  return !active && (state === 'pending' || state === 'error') ? 'replaced' : state
}
