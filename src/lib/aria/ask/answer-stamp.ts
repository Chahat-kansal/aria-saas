import { supabaseAdmin } from '@/lib/supabase-admin'
import type { ThreadMessage } from '@/lib/aria/conversation-branch'

/**
 * PARITY-FEAT-1 P1 — WHICH STORED MESSAGE IS THIS TURN'S ANSWER.
 *
 * Thumbs up/down (aria_message_feedback) is keyed on the stored assistant message's `ts`, which is
 * stable across regenerate/edit (supersede never rewrites it). The client cannot know that `ts` for
 * an answer it has just received — `upsertConversation` stamps it server-side — and every other key
 * was measured and rejected:
 *   · position in the client's list: the surface holds turns that were never stored (the receipt
 *     reader, plans, a gate that persisted nothing), so a position drifts;
 *   · content equality: main.ts stores `historyContent`, which is not the `response` the client got
 *     (the same reason turn-persistence.ts gives for not keying extras on content).
 *
 * So the spine reads the stamp back once, after the lane stored its answer, and adds it to the body
 * as an ADDITIVE `message_ts`. Same rule as `withTurnExtras`: the last LIVE assistant message whose
 * `ts` is at or after the turn started — anything older is by definition not this turn's answer, so
 * a turn that stored nothing gets no stamp (and therefore no thumbs), never the previous answer's.
 */
export function answerTsOf(messages: ThreadMessage[] | null | undefined, turnStartedIso: string): string | null {
  if (!Array.isArray(messages)) return null
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i]
    if (!m || m.role !== 'assistant' || m.superseded_at) continue
    if (typeof m.ts !== 'string' || m.ts < turnStartedIso) return null
    return m.ts
  }
  return null
}

/** Never throws: a failed read costs the answer its thumbs, never the answer. Logged (RULE 7). */
export async function readAnswerStamp(
  businessId: string,
  conversationId: string | null,
  turnStartedIso: string,
): Promise<string | null> {
  if (!conversationId) return null
  try {
    const { data, error } = await supabaseAdmin
      .from('aria_conversations')
      .select('messages')
      .eq('id', conversationId)
      .eq('business_id', businessId)
      .maybeSingle()
    if (error) { console.error('[answer-stamp] read failed:', error.message); return null }
    const msgs = (data as { messages?: unknown } | null)?.messages
    return answerTsOf(Array.isArray(msgs) ? (msgs as ThreadMessage[]) : [], turnStartedIso)
  } catch (e) {
    console.error('[answer-stamp] failed:', (e as Error).message)
    return null
  }
}
