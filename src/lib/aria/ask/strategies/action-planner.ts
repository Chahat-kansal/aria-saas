/**
 * M17 · BRAIN-1 PHASE 3 — THE `action_planner` LANE, WRAPPED.
 *
 * Moved from `src/app/api/aria/ask/route.ts:676–737`. THREE exits: stage-error, the fork card, and the clarify fallback when planAction() returns null. That last one exists so a failed plan does not fall into the main model and loop forever asking clarifying questions. (FIX-SWEEP-A P4: the clarify exit is retired — a null plan now DECLINES to the next lane; see the note at the bottom.)
 *
 * ⚠️ MOVED, NOT REWRITTEN. The body below is the lane's own lines. The only edits are the ones the
 * spine requires:
 *   · `return NextResponse.json(X)`  →  `return makeTurnResult('action_planner', X)`
 *   · the lane's locally-declared routing regexes read `understanding.features` instead, because
 *     stage 1 already computed them from byte-identical patterns (see pipeline/features.ts)
 *   · falling off the end is now `return null` — an explicit DECLINE, which is what the original
 *     `try/catch → fall through` and `if (…)` -not-taken did implicitly
 *
 * Nothing else changed: not the order of operations, not an error message, not a comment.
 */
import { makeTurnResult } from '../pipeline/types'
import type { StrategyFn } from '../pipeline/run-turn'
import { planAction, isPlannableAction, PROPOSE_ONLY_ACTION_TYPES } from '@/lib/aria/ask/action-planner'
import { buildPlanContext, upsertConversation, provenanceTail } from '../pipeline/turn-persistence'
import { checkLaneDayCounts } from '../pipeline/lane-day-counts'

export const actionPlannerStrategy: StrategyFn = async ({ input, understanding, grounding }) => {
  const { bid, userId, supabase, message, conversationId, clientMessages } = input
  const { features } = understanding
  // route.ts:655-656 — declared just above the lane and used only inside it, so it moves with it.
  // Actions that are too risky to execute immediately — propose-only (save plan, don't execute)
  // ASK-QUALITY-2 P6 — now the shared set the server's execute paths also enforce.
  const PROPOSE_ONLY_TYPES = PROPOSE_ONLY_ACTION_TYPES
  // Action-intent takes precedence over the data-lookup / coref / general lanes below. A strong create command
  // routes to the planner even if the classifier mislabels it analytical; the looser request keeps the guards.
  if (features.planTrigger) {
    const planCtx = await buildPlanContext(bid, conversationId, clientMessages)
    const planned = await planAction(message, bid, planCtx)
    // ASK-QUALITY-2 P7 — a plan that is not a real, supported action stages NOTHING: no
    // pending_action, no Approve card, no stored "I can …" reply. DECLINE, and the next lane answers.
    if (planned && !isPlannableAction(planned)) {
      console.warn('[aria/ask] planner returned a non-action — declining, nothing staged:', JSON.stringify({ type: planned.type, title: String(planned.title ?? '').slice(0, 80) }))
      return null
    }
    if (planned) {
      const propose_only = PROPOSE_ONLY_TYPES.has(planned.type)
      // FIX-SWEEP-A P3 — the title is model text; its day counts are checked before save.
      const previewText = (await checkLaneDayCounts('action_planner', bid, propose_only
        ? `I've drafted a plan: ${planned.title}. This type of change needs your review before execution — I'll save it to your Actions dashboard.`
        : `I can ${planned.title.toLowerCase()}. Choose how to proceed:`)).text

      // BUG 2 FIX: create/update the conversation FIRST so we always have an ID,
      // then attach pending_action to it — even for brand-new conversations (conversationId=null).
      let forkConvId = conversationId
      try {
        forkConvId = await upsertConversation(bid, userId, conversationId, message, previewText, 'action_request', ...provenanceTail(grounding, input.branchIntent))
      } catch (e) {
        console.error('[aria/ask] upsertConversation failed (action_request):', (e as Error).message, 'conv_id:', conversationId)
      }
      if (forkConvId) {
        const { error: pendingWriteErr } = await supabase.from('aria_conversations').update({
          pending_action: planned,
          pending_action_expires_at: new Date(Date.now() + 30 * 60_000).toISOString(),
        }).eq('id', forkConvId).eq('business_id', bid)

        if (pendingWriteErr) {
          console.error('[aria/ask] pending_action write failed:', pendingWriteErr.message, 'conv_id:', forkConvId)
          const stageErrText = "Couldn't stage the action — please try again."
          return makeTurnResult('action_planner', {
            response: stageErrText,
            conversation_id: forkConvId,
            intent: 'action_request',
            action: null,
            cost_usd_cents: 0,
          })
        }
      }
      return makeTurnResult('action_planner', {
        response: previewText,
        conversation_id: forkConvId ?? conversationId,
        intent: 'action_request',
        action: { action: 'fork', planned, propose_only },
        cost_usd_cents: 0,
      })
    }
    // FIX-SWEEP-A P4 — planAction() returned null (API failure or an unresolvable request).
    //
    // SUPERSEDED (kept visible): "BUG 1 FALLBACK" answered every such turn with a fixed
    // "what type of promotion (e.g. 10% off …) and when should it start?" — so "add a roster for
    // Friday" or "mark the milk as out of stock" was asked about a promotion the owner never
    // mentioned. Its reason (the main model looping on clarifying questions) predates the main lane's
    // business context and tools. Now: stage nothing, store nothing, DECLINE — the next lane
    // (normally `main`, full context + tools) answers the request as asked.
    console.warn('[aria/ask] planner returned no plan — declining to the next lane:', JSON.stringify({ bid, message: message.slice(0, 80) }))
    return null
  }

  // Nothing in this lane claimed the turn — DECLINE, and the spine offers the next
  // candidate. This is the `fall through` the original expressed by simply running on.
  return null
}
