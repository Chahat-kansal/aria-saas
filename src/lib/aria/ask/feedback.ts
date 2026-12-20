/**
 * PARITY-FEAT-1 P1 (parity row A8) — thumbs up / down on an Aria answer.
 *
 * Table (live since 20 Dec 2026, migration 20261220010754_parity_02_message_feedback.sql):
 *   aria_message_feedback(business_id, user_id, conversation_id, message_ts, rating 'up'|'down',
 *                         reason_code, reason ≤500, created_at, updated_at)
 *   UNIQUE (conversation_id, message_ts, user_id) — one rating per person per answer, re-rating
 *   replaces it. CHECK: a reason_code only on a down-vote.
 * Owner-SELECT RLS only, so every write goes through the server route with the admin client after
 * the ownership check (withBusinessContext → resolveOwnerBusinessId).
 *
 * Everything in this file is pure, so the rules the route enforces are tested without a database.
 */
import type { ThreadMessage } from '@/lib/aria/conversation-branch'

export const FEEDBACK_REASON_CODES = ['wrong_number', 'wrong_advice', 'not_what_i_asked', 'other'] as const
export type FeedbackReasonCode = typeof FEEDBACK_REASON_CODES[number]
export type FeedbackRating = 'up' | 'down'

/** The owner-facing words for each reason code. */
export const FEEDBACK_REASON_LABEL: Record<FeedbackReasonCode, string> = {
  wrong_number: 'A number is wrong',
  wrong_advice: 'The advice is wrong',
  not_what_i_asked: 'Not what I asked',
  other: 'Something else',
}

export const MAX_FEEDBACK_REASON = 500

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export interface FeedbackInput {
  conversationId: string
  messageTs: string
  rating: FeedbackRating
  reasonCode: FeedbackReasonCode | null
  reason: string | null
}

/**
 * Validate a body. Mirrors the table's CHECKs so a bad body is a 400 with a reason, not a 500 from
 * Postgres: a reason code on a thumbs-up is dropped rather than refused (the owner switched from
 * down to up — the old reason no longer applies), an over-long note is refused, never truncated
 * (cutting what someone wrote changes what they said).
 */
export function parseFeedback(raw: unknown): { ok: true; value: FeedbackInput } | { ok: false; error: string } {
  const b = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const conversationId = typeof b.conversation_id === 'string' ? b.conversation_id.trim() : ''
  if (!UUID.test(conversationId)) return { ok: false, error: 'conversation_id must be a conversation id' }
  const messageTs = typeof b.message_ts === 'string' ? b.message_ts.trim() : ''
  if (!messageTs || Number.isNaN(Date.parse(messageTs))) return { ok: false, error: 'message_ts must be the answer’s timestamp' }
  const rating = b.rating
  if (rating !== 'up' && rating !== 'down') return { ok: false, error: 'rating must be up or down' }
  let reasonCode: FeedbackReasonCode | null = null
  if (b.reason_code != null && b.reason_code !== '') {
    if (!(FEEDBACK_REASON_CODES as readonly string[]).includes(String(b.reason_code))) {
      return { ok: false, error: 'reason_code is not one of ' + FEEDBACK_REASON_CODES.join(', ') }
    }
    reasonCode = b.reason_code as FeedbackReasonCode
  }
  let reason: string | null = typeof b.reason === 'string' ? b.reason.trim() : null
  if (reason === '') reason = null
  if (reason && reason.length > MAX_FEEDBACK_REASON) {
    return { ok: false, error: 'The note can be up to ' + MAX_FEEDBACK_REASON + ' characters.' }
  }
  if (rating === 'up') reasonCode = null
  return { ok: true, value: { conversationId, messageTs, rating, reasonCode, reason } }
}

/**
 * The stored assistant message this rating points at, or null. Superseded answers count: an earlier
 * version is still an answer Aria gave, and stamps never change on supersede. A rating for a
 * timestamp that is not an assistant answer in this thread is refused — otherwise the backlog would
 * hold ratings that point at nothing, or at the owner's own question.
 */
export function findRatedAnswer(messages: ThreadMessage[] | null | undefined, messageTs: string): ThreadMessage | null {
  if (!Array.isArray(messages)) return null
  const want = Date.parse(messageTs)
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i]
    if (!m || m.role !== 'assistant' || typeof m.ts !== 'string') continue
    if (Date.parse(m.ts) === want) return m
  }
  return null
}

/** The question an answer answered: the nearest user message before it. For the backlog. */
export function questionBefore(messages: ThreadMessage[], answer: ThreadMessage): string | null {
  const i = messages.indexOf(answer)
  for (let j = i - 1; j >= 0; j--) {
    const m = messages[j]
    if (m && m.role === 'user' && typeof m.content === 'string') return m.content
  }
  return null
}

/** A short, sentinel-free excerpt for the backlog list. */
export function excerpt(text: string | null | undefined, max = 220): string {
  const clean = String(text ?? '')
    .replace(/\[DELIVERABLE:[^\]]*\]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  return clean.length > max ? clean.slice(0, max - 1).trimEnd() + '…' : clean
}
