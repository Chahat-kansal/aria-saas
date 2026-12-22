import type { SupabaseClient } from '@supabase/supabase-js'
import { draftFromPlan } from './message-draft'
import type { PlannedAction } from './action-planner'

/**
 * GAPS-1 (B3) — THE ONLY WAY A CHAT DRAFT IS SENT. Called by /api/aria/ask/action `intent: 'send'`,
 * which only the card's Send button posts. Order matters:
 *   1. the stored draft must match the fingerprint of the card that was tapped, and not be expired;
 *   2. the pending action is CLAIMED (cleared, conditional on still being there) before anything goes
 *      out, so a double tap or a retry cannot send twice;
 *   3. it goes through executeAction — the kill switch, the owner's "never" rules and the audit log —
 *      to the existing senders (deliver-message.ts: Resend, ClickSend with its opt-out list).
 * A failed send says so and leaves nothing armed: the owner asks again and reads a new card.
 */
export type SendOutcome = { ok: true; response: string } | { ok: false; error: string }

export async function sendStagedMessage(
  supabase: SupabaseClient, bid: string, userId: string, conversationId: string, digest: string,
): Promise<SendOutcome> {
  const { data: conv, error } = await supabase.from('aria_conversations')
    .select('pending_action,pending_action_expires_at').eq('id', conversationId).eq('business_id', bid).maybeSingle()
  if (error) { console.error('[send-message] draft read failed:', error.message); return { ok: false, error: 'The draft could not be read, so nothing was sent. Try again.' } }
  let plan: unknown = conv?.pending_action ?? null
  if (typeof plan === 'string') { try { plan = JSON.parse(plan) } catch { plan = null } }
  const stored = draftFromPlan(plan as never)
  if (!stored) return { ok: false, error: 'This draft is no longer waiting, so nothing was sent. Ask me to draft it again.' }
  if (conv?.pending_action_expires_at && new Date(String(conv.pending_action_expires_at)) < new Date()) {
    return { ok: false, error: 'This draft has expired, so nothing was sent. Ask me to draft it again.' }
  }
  if (!digest || digest !== stored.digest) return { ok: false, error: 'The draft has changed since this card was shown, so nothing was sent. Use the newest card.' }

  const { data: claimed, error: claimErr } = await supabase.from('aria_conversations')
    .update({ pending_action: null, pending_action_expires_at: null })
    .eq('id', conversationId).eq('business_id', bid).not('pending_action', 'is', null).select('id')
  if (claimErr || !claimed || claimed.length === 0) {
    if (claimErr) console.error('[send-message] claim failed:', claimErr.message)
    return { ok: false, error: 'This draft is already being sent or was cancelled. Nothing more was sent.' }
  }

  const { executeAction } = await import('./action-executor')
  const planned = plan as PlannedAction
  const r = await executeAction({ ...planned, payload: { ...planned.payload, owner_tap: digest } }, bid, userId ?? '', conversationId, stored.draft.text)
  if (!r.ok) return { ok: false, error: r.error ?? 'It could not be sent. Nothing was sent.' }
  return { ok: true, response: (stored.draft.channel === 'email' ? 'Email sent to ' : 'Text sent to ') + stored.draft.to + '.' }
}
