import { supabaseAdmin } from '@/lib/supabase-admin'
import type { ThreadMessage } from '@/lib/aria/conversation-branch'
import { findRatedAnswer, questionBefore, type FeedbackReasonCode } from '@/lib/aria/ask/feedback'

/**
 * FEEDBACK-LEARN-1 P2/P3 — a business's 👎s, each joined to the question and the answer it rated.
 *
 * The same join the AI-usage backlog does (`GET /api/aria/ask/feedback?backlog=1`), as a library call
 * for the two readers that are not routes: the rule proposer (P2) and the eval exporter (P3).
 * PRIVATE CHATS ARE EXCLUDED here, at the thread read (`is_incognito = false`) — a private chat never
 * feeds anything that outlives it. A rating whose thread is gone, deleted or private is dropped.
 *
 * Never swallows a failure as "none" (RULE 7): a failed read returns `{ ok: false }`.
 */
export interface Downvote {
  id: string
  conversationId: string
  messageTs: string
  reasonCode: FeedbackReasonCode | null
  reason: string | null
  ratedAt: string
  question: string | null
  answer: string | null
  model: string | null
  provider: string | null
  anchors: number[]
  answerIncomplete: boolean
}

export async function loadDownvotes(
  businessId: string,
  opts: { sinceIso?: string; limit?: number } = {},
): Promise<{ ok: true; rows: Downvote[] } | { ok: false; error: string }> {
  let q = supabaseAdmin
    .from('aria_message_feedback')
    .select('id, conversation_id, message_ts, reason_code, reason, created_at, updated_at')
    .eq('business_id', businessId)
    .eq('rating', 'down')
  if (opts.sinceIso) q = q.gte('updated_at', opts.sinceIso)
  const { data: rows, error } = await q.order('updated_at', { ascending: false }).limit(Math.min(500, opts.limit ?? 200))
  if (error) return { ok: false, error: error.message }
  const ids = Array.from(new Set((rows ?? []).map(r => r.conversation_id as string)))
  if (ids.length === 0) return { ok: true, rows: [] }

  const { data: convs, error: cErr } = await supabaseAdmin
    .from('aria_conversations')
    .select('id, messages')
    .eq('business_id', businessId)
    .eq('is_incognito', false)
    .is('deleted_at', null)
    .in('id', ids)
  if (cErr) return { ok: false, error: cErr.message }
  const threads = new Map<string, ThreadMessage[]>()
  for (const c of convs ?? []) threads.set(c.id as string, (Array.isArray(c.messages) ? c.messages : []) as ThreadMessage[])

  const out: Downvote[] = []
  for (const r of rows ?? []) {
    const msgs = threads.get(r.conversation_id as string)
    if (!msgs) continue // private, deleted or gone — never used
    const answer = findRatedAnswer(msgs, String(r.message_ts))
    if (!answer) continue
    const m = answer as ThreadMessage & { model?: unknown; provider?: unknown }
    out.push({
      id: String(r.id),
      conversationId: String(r.conversation_id),
      messageTs: String(answer.ts),
      reasonCode: (r.reason_code as FeedbackReasonCode | null) ?? null,
      reason: (r.reason as string | null) ?? null,
      ratedAt: String(r.updated_at ?? r.created_at),
      question: questionBefore(msgs, answer),
      answer: typeof answer.content === 'string' ? answer.content : null,
      model: typeof m.model === 'string' ? m.model : null,
      provider: typeof m.provider === 'string' ? m.provider : null,
      anchors: Array.isArray(answer.provenance?.anchors) ? answer.provenance!.anchors.filter(n => typeof n === 'number') : [],
      answerIncomplete: answer.incomplete === true,
    })
  }
  return { ok: true, rows: out }
}
