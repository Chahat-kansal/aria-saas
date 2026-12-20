/**
 * M17 · BRAIN-1 PHASE 3 — THE `deliverable` LANE, WRAPPED.
 *
 * Moved from `src/app/api/aria/ask/route.ts:962–1004`. The sprint calls this the "artifact" lane. Falls back to a normal text response on a generation error — RULE 0, never break the conversation.
 *
 * ⚠️ MOVED, NOT REWRITTEN. The body below is the lane's own lines. The only edits are the ones the
 * spine requires:
 *   · `return NextResponse.json(X)`  →  `return makeTurnResult('deliverable', X)`
 *   · the lane's locally-declared routing regexes read `understanding.features` instead, because
 *     stage 1 already computed them from byte-identical patterns (see pipeline/features.ts)
 *   · falling off the end is now `return null` — an explicit DECLINE, which is what the original
 *     `try/catch → fall through` and `if (…)` -not-taken did implicitly
 *
 * Nothing else changed: not the order of operations, not an error message, not a comment.
 */
import { makeTurnResult } from '../pipeline/types'
import type { StrategyFn } from '../pipeline/run-turn'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { classifyDeliverableKind, generateDeliverable } from '@/lib/aria/deliverables'
import { validateAndHeal } from '@/lib/aria/response-validator'
import { upsertConversation, provenanceTail } from '../pipeline/turn-persistence'
import { checkLaneDayCounts } from '../pipeline/lane-day-counts'
import { waitUntil } from '@vercel/functions'
import { detectArtifactRequest, provisionalTitle } from '@/lib/artifacts/kinds'
import { generateArtifact, startArtifact } from '@/lib/artifacts/engine'
import { capabilityAllowed } from '@/lib/aria/capabilities'

export const deliverableStrategy: StrategyFn = async ({ input, understanding, grounding, strategy }) => {
  const { bid, userId, message, conversationId } = input
  const { ariaIntent, features } = understanding

  // BRAIN-8 — the artifact maker. ADDED ahead of the moved lane body below, which is unchanged. The
  // artifact row is created now (status `generating`), the pipeline runs after the response
  // (waitUntil), and the Ask surface's artifact card polls it — so the turn answers in a second, not
  // in the minute a designed, checked document takes. On any error here the lane carries on to its
  // legacy behaviour exactly as before.
  const artifactAsk = strategy?.reason?.startsWith('ARTIFACT_REQUEST') ? detectArtifactRequest(message) : null
  // PARITY-14+15 P2 — the owner's Documents & files switch. Off → this lane says so in plain words and
  // makes nothing (no artifact row, no legacy deliverable, no model call). Only a turn that would have
  // made a document reaches here, so an ordinary question is unaffected.
  const wouldMake = !!artifactAsk || (!!classifyDeliverableKind(message) && !features.isMultiDomain && ariaIntent.intent_type === 'artifact_request' && !features.isSpreadsheetRequest)
  if (wouldMake && !(await capabilityAllowed(bid, 'artifacts'))) {
    // Same rail as every lane: the reply is checked for day counts before the thread is saved.
    const responseText = (await checkLaneDayCounts('deliverable', bid, 'Making documents and files is switched off for this business, so I haven\'t made one. '
      + 'You can turn it back on in Settings › Aria capabilities — or ask me the question and I\'ll answer it here instead.')).text
    let savedConvId = conversationId
    try {
      savedConvId = await upsertConversation(bid, userId, conversationId, message, responseText, 'deliverable', ...provenanceTail(grounding, input.branchIntent))
    } catch (e) {
      console.error('[aria/ask] upsertConversation failed (artifacts off):', (e as Error).message)
    }
    return makeTurnResult('deliverable', {
      response: responseText, conversation_id: savedConvId ?? conversationId, intent: 'deliverable', action: null,
      cost_usd_cents: 0, downloads: null, tool_calls: [], used_council: false, served_by: 'deliverable',
    })
  }
  if (artifactAsk) {
    try {
      const title = provisionalTitle(artifactAsk, message)
      const artifactId = await startArtifact({ businessId: bid, userId: userId ?? null, conversationId: conversationId ?? null, request: message, kind: artifactAsk.kind, layout: artifactAsk.layout, title })
      waitUntil(generateArtifact(artifactId, { businessId: bid, userId: userId ?? null, conversationId: conversationId ?? null, request: message, kind: artifactAsk.kind, layout: artifactAsk.layout }).then(() => undefined))
      // Same rail as the legacy body: the reply is checked for day counts before the thread is saved.
      const responseText = (await checkLaneDayCounts('deliverable', bid, 'Making your ' + title + ' now. It will appear here when it is ready — every figure in it comes from your own records.\n\n[DELIVERABLE:' + artifactId + ']')).text
      let savedConvId = conversationId
      try {
        savedConvId = await upsertConversation(bid, userId, conversationId, message, responseText, 'deliverable', ...provenanceTail(grounding, input.branchIntent))
      } catch (e) {
        console.error('[aria/ask] upsertConversation failed (artifact):', (e as Error).message)
      }
      return makeTurnResult('deliverable', {
        response: responseText,
        conversation_id: savedConvId ?? conversationId,
        intent: 'deliverable',
        action: null,
        cost_usd_cents: 0,
        downloads: null,
        tool_calls: [],
        used_council: false,
        deliverable: { id: artifactId, kind: artifactAsk.kind, title, html: '', artifact: true },
        served_by: 'deliverable',
      })
    } catch (err) {
      console.error('[aria/ask] artifact start failed, falling back to the legacy lane:', (err as Error).message)
    }
  }
  const deliverableKind = classifyDeliverableKind(message)
  if (deliverableKind && !features.isMultiDomain && ariaIntent.intent_type === 'artifact_request' && !features.isSpreadsheetRequest) {
    try {
      const { data: bizInfoD, error: bizErr } = await supabaseAdmin.from('businesses').select('industry').eq('id', bid).maybeSingle()
      // WALL 6 — losing this silently makes every deliverable default to 'retail' styling.
      if (bizErr) console.error('[aria/ask] deliverable industry lookup failed:', bizErr.message)
      const result = await generateDeliverable(bid, conversationId ?? null, message, deliverableKind, (bizInfoD as { industry?: string } | null)?.industry ?? 'retail')
      // FIX-SWEEP-A P3 — the title is model text; its day counts are checked before save. The
      // deliverable body was already stored by generateDeliverable and is not rewritten here.
      const responseText = (await checkLaneDayCounts('deliverable', bid, 'Here\'s your ' + result.title + ':\n\n[DELIVERABLE:' + result.outputId + ']')).text
      let savedConvId = conversationId
      try {
        savedConvId = await upsertConversation(bid, userId, conversationId, message, responseText, 'deliverable', ...provenanceTail(grounding, input.branchIntent))
      } catch (e) {
        console.error('[aria/ask] upsertConversation failed (deliverable):', (e as Error).message)
      }
      // HEAL-1: validate deliverable output — catches spreadsheet-class mismatches not caught by SPREADSHEET_RE gate
      // GROUND-1: toolsUsed=1 — generateDeliverable fetches live DB data, so it counts as a grounded path
      const delivValidated = await validateAndHeal({
        userMessage: message,
        blocks: [],
        rawResponse: result.html ?? '',
        pipelinePath: 'deliverable',
        businessId: bid,
        toolsUsed: 1,
      })
      return makeTurnResult('deliverable', {
        response: responseText,
        conversation_id: savedConvId ?? conversationId,
        intent: 'deliverable',
        action: null,
        cost_usd_cents: 1,
        downloads: null,
        tool_calls: [],
        used_council: false,
        deliverable: { id: result.outputId, kind: result.kind, title: result.title, html: result.html },
        blocks: delivValidated.blocks.length > 0 ? delivValidated.blocks : undefined,
        healed: delivValidated.healed || undefined,
        heal_reason: delivValidated.healReason,
        served_by: 'deliverable', // LOGGING-FIX-1 Part 3: serving-path observability (debug-only)
      })
    } catch (err) {
      console.error('[aria/ask] deliverable generation failed, falling back to text:', (err as Error).message)
      // RULE 0: fall through to normal text response — never break the conversation
    }
  }

  // Nothing in this lane claimed the turn — DECLINE, and the spine offers the next
  // candidate. This is the `fall through` the original expressed by simply running on.
  return null
}
