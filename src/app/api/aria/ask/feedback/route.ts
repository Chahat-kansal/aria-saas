export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { parseFeedback, findRatedAnswer, questionBefore, excerpt } from '@/lib/aria/ask/feedback'
import type { ThreadMessage } from '@/lib/aria/conversation-branch'
import { z } from 'zod'
import { validateBody, validateQuery } from '@/lib/api/validate'
import { waitUntil } from '@vercel/functions'
import { proposeRulesFromFeedback } from '@/lib/aria/feedback/rule-proposals'

// M21 B6 — the query keys this route reads (all optional strings, unknown keys kept).
const RouteQuery = z.object({ backlog: z.string().optional(), conversation_id: z.string().optional() }).passthrough()

// WALL 11 — the body is read through a schema. Loose on purpose: parseFeedback() below is the rule
// (it mirrors the table's CHECKs and words each refusal for the owner).
const FeedbackBody = z.object({
  conversation_id: z.unknown().optional(),
  message_ts: z.unknown().optional(),
  rating: z.unknown().optional(),
  reason_code: z.unknown().optional(),
  reason: z.unknown().optional(),
}).passthrough()

/**
 * PARITY-FEAT-1 P1 (parity row A8) — THUMBS UP / DOWN ON AN ARIA ANSWER.
 *
 *   POST  { conversation_id, message_ts, rating: 'up'|'down', reason_code?, reason? }
 *         → upsert one row per person per answer (re-rating replaces it).
 *   GET   ?conversation_id=…  → this thread's ratings by the signed-in owner, for a reopened thread.
 *   GET   ?backlog=1          → the down-votes (newest first, 100), each with the question and an
 *                               excerpt of the answer: the eval / learning backlog the AI usage page
 *                               lists. Incognito threads are EXCLUDED — a private chat never feeds
 *                               Aria's improvement loop, even through a rating.
 *
 * aria_message_feedback has an owner-SELECT policy only, so writes use the admin client. The
 * ownership check is withBusinessContext (resolveOwnerBusinessId re-validates owner + active), and
 * EVERY query below also carries its own business_id — the admin client skips RLS, so the filter
 * in the query is the door.
 */

async function _POST(req: Request, _ctx: unknown, { businessId: bid, userId }: BusinessContext) {
  const body = await validateBody(req, FeedbackBody)
  if ('error' in body) return body.error
  const parsed = parseFeedback(body.data)
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 })
  const f = parsed.value

  const { data: conv, error: convErr } = await supabaseAdmin
    .from('aria_conversations')
    .select('id, messages, is_incognito')
    .eq('id', f.conversationId)
    .eq('business_id', bid)
    .is('deleted_at', null)
    .maybeSingle()
  if (convErr) {
    console.error('[ask/feedback] thread read failed:', convErr.message)
    return NextResponse.json({ error: 'Could not read that conversation. Nothing was saved.' }, { status: 500 })
  }
  if (!conv) return NextResponse.json({ error: 'Conversation not found' }, { status: 404 })

  const msgs = (Array.isArray(conv.messages) ? conv.messages : []) as ThreadMessage[]
  const answer = findRatedAnswer(msgs, f.messageTs)
  if (!answer) return NextResponse.json({ error: 'That answer is not in this conversation.' }, { status: 404 })

  const now = new Date().toISOString()
  const { data: row, error } = await supabaseAdmin
    .from('aria_message_feedback')
    .upsert({
      business_id: bid,
      user_id: userId,
      conversation_id: f.conversationId,
      // The STORED stamp, not the client's string: the unique key compares timestamps, and this
      // keeps one canonical spelling per answer.
      message_ts: answer.ts!,
      rating: f.rating,
      reason_code: f.reasonCode,
      reason: f.reason,
      updated_at: now,
    }, { onConflict: 'conversation_id,message_ts,user_id' })
    .select('id, rating, reason_code, reason, updated_at')
    .maybeSingle()
  if (error) {
    console.error('[ask/feedback] save failed:', error.message)
    return NextResponse.json({ error: 'Your rating was not saved. Try again.' }, { status: 500 })
  }
  // FEEDBACK-LEARN-1 P2 — a 👎 in an ordinary chat may complete a cluster ("3 answers about takings
  // marked wrong"): propose a house rule for the owner to confirm. After the response, never delaying
  // or failing it; proposeRulesFromFeedback never throws, never activates, and is itself gated
  // (memory paused / sensitive opt-out) and excludes private chats again at its own read.
  if (f.rating === 'down' && (conv as { is_incognito?: boolean }).is_incognito !== true) {
    waitUntil(proposeRulesFromFeedback(bid).then(r => { if (r.error) console.error('[ask/feedback] proposals:', r.error) }))
  }
  return NextResponse.json({ ok: true, feedback: row })
}

async function _GET(req: Request, _ctx: unknown, { businessId: bid, userId }: BusinessContext) {
  const url = new URL(req.url)
  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params

  if (searchParams.get('backlog') === '1') {
    const { data: rows, error } = await supabaseAdmin
      .from('aria_message_feedback')
      .select('id, conversation_id, message_ts, reason_code, reason, created_at, updated_at')
      .eq('business_id', bid)
      .eq('rating', 'down')
      .order('updated_at', { ascending: false })
      .limit(100)
    if (error) {
      console.error('[ask/feedback] backlog read failed:', error.message)
      return NextResponse.json({ error: 'The feedback list could not be read.' }, { status: 500 })
    }
    const ids = Array.from(new Set((rows ?? []).map(r => r.conversation_id as string)))
    const threads = new Map<string, { title: string | null; messages: ThreadMessage[] }>()
    if (ids.length > 0) {
      const { data: convs, error: cErr } = await supabaseAdmin
        .from('aria_conversations')
        .select('id, title, messages')
        .eq('business_id', bid)
        .eq('is_incognito', false)
        .is('deleted_at', null)
        .in('id', ids)
      if (cErr) {
        console.error('[ask/feedback] backlog threads read failed:', cErr.message)
        return NextResponse.json({ error: 'The feedback list could not be read.' }, { status: 500 })
      }
      for (const c of convs ?? []) {
        threads.set(c.id as string, { title: (c.title as string | null) ?? null, messages: (Array.isArray(c.messages) ? c.messages : []) as ThreadMessage[] })
      }
    }
    const { count: upCount, error: upErr } = await supabaseAdmin
      .from('aria_message_feedback')
      .select('id', { count: 'exact', head: true })
      .eq('business_id', bid)
      .eq('rating', 'up')
    if (upErr) console.error('[ask/feedback] up-count read failed:', upErr.message)

    const items = (rows ?? []).flatMap(r => {
      const t = threads.get(r.conversation_id as string)
      if (!t) return []           // incognito, deleted, or gone — never listed
      const answer = findRatedAnswer(t.messages, String(r.message_ts))
      return [{
        id: r.id,
        conversation_id: r.conversation_id,
        thread_title: t.title,
        reason_code: r.reason_code,
        reason: r.reason,
        rated_at: r.updated_at ?? r.created_at,
        question: excerpt(answer ? questionBefore(t.messages, answer) : null, 160) || null,
        answer: answer ? excerpt(answer.content) : null,
      }]
    })
    // `up_count` is null (unknown) when its read failed — never 0 standing in for "could not read".
    return NextResponse.json({ items, down_count: items.length, up_count: upErr ? null : (upCount ?? 0) })
  }

  const conversationId = searchParams.get('conversation_id')
  if (!conversationId) return NextResponse.json({ error: 'conversation_id or backlog=1 required' }, { status: 400 })
  const { data, error } = await supabaseAdmin
    .from('aria_message_feedback')
    .select('message_ts, rating, reason_code, reason')
    .eq('business_id', bid)
    .eq('conversation_id', conversationId)
    .eq('user_id', userId)
  if (error) {
    console.error('[ask/feedback] thread ratings read failed:', error.message)
    return NextResponse.json({ error: 'Ratings could not be read.' }, { status: 500 })
  }
  return NextResponse.json({ feedback: data ?? [] })
}

export const POST = withBusinessContext('aria/ask/feedback', _POST)
export const GET = withBusinessContext('aria/ask/feedback', _GET)
