export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 30

import { NextResponse } from 'next/server'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { planAction, isConfirmation, isPlannableAction } from '@/lib/aria/ask/action-planner'
import { executeAction } from '@/lib/aria/ask/action-executor'
import type { PlannedAction } from '@/lib/aria/ask/action-planner'
import { settleConfirmedAction } from '@/lib/aria/ask/settle-confirmed-action'
import { z } from 'zod'
import { validateOptionalBody } from '@/lib/api/validate'

// M21 — the Approve card's body. `intent` is checked against plan / confirm / cancel by the
// handler, which keeps its own 'Unknown intent'.
const ActionBody = z.object({
  message: z.string().nullish(),
  conversation_id: z.string().nullish(),
  intent: z.string().nullish(),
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
    const result = await executeAction(parsedPending, bid, userId, conversationId, message)

    // M20 phase 2 — clears or re-stages the pending action and, when the action did NOT run, puts the
    // reason in a top-level `error` so the Approve card cannot show "approved". See the helper.
    return NextResponse.json(await settleConfirmedAction(supabase, conversationId, parsedPending, result))
  }

  if (intent === 'cancel') {
    if (conversationId) {
      await supabase.from('aria_conversations').update({
        pending_action: null,
        pending_action_expires_at: null,
      }).eq('id', conversationId)
    }
    return NextResponse.json({ status: 'cancelled' })
  }

  return NextResponse.json({ error: 'Unknown intent' }, { status: 400 })
}

export const POST = withBusinessContext('aria/ask/action', _POST)
