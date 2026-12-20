import { supabaseAdmin } from '@/lib/supabase-admin'
import { turnFeedback, type TurnFeedback } from '@/lib/aria/privacy/turn-scope'
import type { ThreadMessage } from '@/lib/aria/conversation-branch'
import { FEEDBACK_REASON_LABEL, FEEDBACK_REASON_CODES, type FeedbackReasonCode } from './feedback'

/**
 * FEEDBACK-LEARN-1 P1 — A 👎 COUNTS ON THE VERY NEXT TURN OF THE SAME CHAT.
 *
 * Before this, aria_message_feedback was written and listed on the AI usage page, and nothing that
 * answers the owner ever read it: the owner tapped 👎, asked again, and Aria answered as if nothing
 * had been said. The founder asked whether a thumbs-down is considered on the next question; it was
 * not.
 *
 * Now the ask route's parse step reads the rating of the PREVIOUS answer in this thread (the last
 * live assistant message — which is also the answer a regenerate replaces, so "Try again with this
 * in mind" carries it too) and puts it in the turn scope beside the goal. Every lane that carries
 * the goal (main, general, council) carries `turnFeedbackFact()` too — a rail test holds that.
 *
 * RULE 19: the prompt gets the FACT ("the owner marked your previous answer wrong; their reason;
 * their note") and what to do with it (correct it, or ask what was wrong) — not a prohibition.
 *
 * 👍 adds NOTHING to the prompt (no tokens): it is already recorded, and "the owner liked it" gives
 * the model nothing to act on.
 *
 * Private chats: works inside that chat (the rating is read per thread, at turn time), and nothing
 * here writes anywhere — persistence across chats is P2's, which excludes private threads.
 *
 * Cost: one indexed read per turn of an existing thread (`aria_message_feedback_one_per_user` is
 * prefixed by conversation_id). The thread's messages are read ONLY when that chat has a 👎 at all.
 * No model call.
 */

/** The stored `ts` of the last live assistant answer in a thread, or null. */
export function previousAnswerTs(messages: ThreadMessage[] | null | undefined): string | null {
  if (!Array.isArray(messages)) return null
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i]
    if (!m || m.role !== 'assistant' || m.superseded_at) continue
    return typeof m.ts === 'string' ? m.ts : null
  }
  return null
}

interface FeedbackRow { message_ts: string; rating: string; reason_code: string | null; reason: string | null }

/**
 * The rating that applies to the previous answer, or null. Matched by INSTANT (Postgres returns
 * `+00:00`, the JSON holds `Z`). When more than one person rated it, a 👎 wins — someone said it
 * was wrong, and that is the thing worth acting on.
 */
export function pickPreviousAnswerFeedback(
  messages: ThreadMessage[] | null | undefined,
  rows: FeedbackRow[] | null | undefined,
): TurnFeedback | null {
  const ts = previousAnswerTs(messages)
  if (!ts || !Array.isArray(rows)) return null
  const want = Date.parse(ts)
  const mine = rows.filter(r => r && Date.parse(r.message_ts) === want && (r.rating === 'up' || r.rating === 'down'))
  if (mine.length === 0) return null
  const r = mine.find(x => x.rating === 'down') ?? mine[0]!
  const code = (FEEDBACK_REASON_CODES as readonly string[]).includes(String(r.reason_code)) ? (r.reason_code as FeedbackReasonCode) : null
  return {
    rating: r.rating as 'up' | 'down',
    reasonCode: r.rating === 'down' ? code : null,
    reason: r.rating === 'down' && r.reason ? String(r.reason).trim().slice(0, 500) || null : null,
    messageTs: ts,
  }
}

/** The prompt line for a rating. '' for none and for 👍. Pure. */
export function feedbackFact(fb: TurnFeedback | null | undefined): string {
  if (!fb || fb.rating !== 'down') return ''
  const lines = ['\n\nOWNER FEEDBACK ON YOUR PREVIOUS ANSWER IN THIS CHAT: the owner marked it 👎 — not right.']
  if (fb.reasonCode) lines.push('The reason they picked: ' + FEEDBACK_REASON_LABEL[fb.reasonCode] + '.')
  if (fb.reason) lines.push('Their note, in their own words: "' + fb.reason.replace(/\s+/g, ' ').replace(/"/g, '\'') + '"')
  if (!fb.reasonCode && !fb.reason) lines.push('They did not say what was wrong.')
  lines.push(
    fb.reasonCode === 'wrong_number'
      ? 'In this answer, re-check every figure against the business\'s own records before you state it, say briefly which figure was wrong, and give the corrected one. If you cannot tell which figure they meant, ask them one short question about it.'
      : 'In this answer, correct what was wrong: say briefly what you got wrong and give the corrected answer. If it is not clear what was wrong, ask the owner one short question about it instead of guessing.',
  )
  return lines.join('\n')
}

/** The current turn's feedback block ('' when the previous answer was not 👎). Beside turnGoalFact(). */
export function turnFeedbackFact(): string {
  return feedbackFact(turnFeedback())
}

/**
 * Read the previous answer's rating for a thread, business-scoped. Never throws and never fails the
 * turn: a failed read is logged and the turn runs without the fact (the answer is still grounded —
 * it just does not know about the 👎).
 */
export async function loadPreviousAnswerFeedback(businessId: string, conversationId: string | null | undefined): Promise<TurnFeedback | null> {
  if (!conversationId || !/^[0-9a-f-]{36}$/i.test(conversationId)) return null
  try {
    const { data: rows, error } = await supabaseAdmin
      .from('aria_message_feedback')
      .select('message_ts, rating, reason_code, reason')
      .eq('business_id', businessId)
      .eq('conversation_id', conversationId)
      .eq('rating', 'down')
      .order('message_ts', { ascending: false })
      .limit(5)
    if (error) { console.error('[feedback-learn] rating read failed; turn runs without it:', error.message); return null }
    if (!rows || rows.length === 0) return null
    const { data: conv, error: cErr } = await supabaseAdmin
      .from('aria_conversations')
      .select('messages')
      .eq('id', conversationId)
      .eq('business_id', businessId)
      .maybeSingle()
    if (cErr) { console.error('[feedback-learn] thread read failed; turn runs without it:', cErr.message); return null }
    const msgs = (conv as { messages?: unknown } | null)?.messages
    return pickPreviousAnswerFeedback(Array.isArray(msgs) ? (msgs as ThreadMessage[]) : [], rows as FeedbackRow[])
  } catch (e) {
    console.error('[feedback-learn] rating read threw; turn runs without it:', (e as Error).message)
    return null
  }
}
