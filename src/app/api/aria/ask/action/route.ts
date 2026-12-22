export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 30

import { NextResponse } from 'next/server'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { planAction, isConfirmation, isPlannableAction, isProposeOnly } from '@/lib/aria/ask/action-planner'
import { savePlanGate } from '@/lib/aria/ask/strategies/save-plan'
import { executeAction } from '@/lib/aria/ask/action-executor'
import type { PlannedAction } from '@/lib/aria/ask/action-planner'
import { settleConfirmedAction } from '@/lib/aria/ask/settle-confirmed-action'
import { sendStagedMessage } from '@/lib/aria/ask/send-message'
import { SEND_NEEDS_TAP } from '@/lib/aria/ask/message-draft'
import { z } from 'zod'
import { validateOptionalBody } from '@/lib/api/validate'

// M21 — the Approve card's body. `intent` is checked against plan / confirm / cancel by the
// handler, which keeps its own 'Unknown intent'.
const ActionBody = z.object({
  message: z.string().nullish(),
  conversation_id: z.string().nullish(),
  intent: z.string().nullish(),
  digest: z.string().nullish(),
}).passthrough()

async function _POST(req: Request, _context: unknown, { supabase, userId, businessId: bid }: BusinessContext) {
  const parsed = await validateOptionalBody(req, ActionBody)
  if ('error' in parsed) return parsed.error
  const body = parsed.data
  const message = String(body.message ?? '').trim()
  const conversationId = body.conversation_id ? String(body.conversation_id) : null
  const intent = String(body.intent ?? 'plan')

  if (intent === 'plan') {
    const planned = await planAction(message, bid)
    // ASK-QUALITY-2 P7 — a non-action plan ("… — Not a Supported Action") is not staged; it takes the
    // existing could-not-plan response (same 400 and body the client already handles).
    if (!planned || !isPlannableAction(planned)) {
      return NextResponse.json({ error: 'Could not plan this action. Try rephrasing.' }, { status: 400 })
    }
    if (conversationId) {
      await supabase.from('aria_conversations').update({
        pending_action: planned,
        pending_action_expires_at: new Date(Date.now() + 5 * 60_000).toISOString(),
      }).eq('id', conversationId).eq('business_id', bid)
    }
    return NextResponse.json({ planned_action: planned, status: 'awaiting_confirmation' })
  }

  // GAPS-1 (B3) — the Send tap on a drafted email or text. Carries the card's fingerprint; see send-message.ts.
  if (intent === 'send') {
    if (!conversationId) return NextResponse.json({ error: 'No conversation ID' }, { status: 400 })
    const out = await sendStagedMessage(supabase, bid, userId, conversationId, String(body.digest ?? ''))
    return NextResponse.json(out.ok ? { status: 'sent', response: out.response } : { status: 'not_sent', error: out.error })
  }

  if (intent === 'confirm') {
    if (!conversationId) return NextResponse.json({ error: 'No conversation ID' }, { status: 400 })
    if (!isConfirmation(message)) {
      return NextResponse.json({ error: 'Confirmation not detected', status: 'not_confirmed' })
    }
    const { data: conv } = await supabase.from('aria_conversations')
      .select('pending_action,pending_action_expires_at')
      .eq('id', conversationId).eq('business_id', bid).maybeSingle()

    if (!conv?.pending_action) {
      return NextResponse.json({ error: 'No pending action found', status: 'no_pending_action' })
    }
    if (conv.pending_action_expires_at && new Date(String(conv.pending_action_expires_at)) < new Date()) {
      return NextResponse.json({ error: 'Action expired — please request it again', status: 'expired' })
    }

    const rawPending = conv.pending_action
    const parsedPending: PlannedAction = typeof rawPending === 'string'
      ? JSON.parse(rawPending) as PlannedAction
      : rawPending as PlannedAction
    // GAPS-1 — a message is never sent by a confirmation word, only by its own Send tap.
    if (parsedPending.type === 'send_message') return NextResponse.json({ status: 'needs_tap', executed: false, error: SEND_NEEDS_TAP })
    // ASK-QUALITY-2 P6 — a propose-only action (price change, roster) is never executed on confirm:
    // it is saved as a plan through the existing save-plan path. `error` is set so the card cannot
    // show "approved" (the M20 contract settleConfirmedAction already uses).
    if (isProposeOnly(parsedPending)) {
      const saved = await savePlanGate({ bid, userId, message: '[ARIA_SAVE_PLAN]', conversationId } as never)
      const reply = saved ? String((saved.body as { response?: unknown }).response ?? '') : ''
      return NextResponse.json({
        status: 'saved_as_plan',
        executed: false,
        error: 'This change needs your review before it runs, so it was saved as a plan — not executed.',
        response: reply,
      })
    }
    const result = await executeAction(parsedPending, bid, userId, conversationId, message)

    // M20 phase 2 — clears or re-stages the pending action and, when the action did NOT run, puts the
    // reason in a top-level `error` so the Approve card cannot show "approved". See the helper.
    return NextResponse.json(await settleConfirmedAction(supabase, conversationId, parsedPending, result, bid))
  }

  if (intent === 'cancel') {
    if (conversationId) {
      // ASK-QUALITY-2 P6 — scoped to the caller's business in the query (RULE 7; RLS was the only
      // fence) and the error is checked: a failed clear left the action live while the card said
      // "cancelled", so a later "yes" could still run it.
      const { error: cancelErr } = await supabase.from('aria_conversations').update({
        pending_action: null,
        pending_action_expires_at: null,
      }).eq('id', conversationId).eq('business_id', bid)
      if (cancelErr) {
        console.error('[aria/ask/action] cancel clear FAILED:', cancelErr.message, 'conv', conversationId)
        // Status stays 200 (consumer test, RULE 20: the root app is an installable PWA, so a cached
        // bundle may call this). Additive `error` — every Ask client already treats `error` as failure.
        return NextResponse.json({ error: 'Could not cancel this action — please try again.', status: 'cancel_failed' })
      }
    }
    return NextResponse.json({ status: 'cancelled' })
  }

  return NextResponse.json({ error: 'Unknown intent' }, { status: 400 })
}

export const POST = withBusinessContext('aria/ask/action', _POST)
