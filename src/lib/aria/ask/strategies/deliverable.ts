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
import { detectArtifactRequest, provisionalTitle, type ArtifactAsk } from '@/lib/artifacts/kinds'
import { editArtifact, generateArtifact, startArtifact } from '@/lib/artifacts/engine'
import { confirmDecisionTool, lastToolId } from '@/lib/artifacts/mini-app/decision-route'
import { readHead, updateHead } from '@/lib/artifacts/store'
import { capabilityAllowed } from '@/lib/aria/capabilities'
import { detectWorkshop, workshopTitle } from '@/lib/artifacts/workshop/intent'
import { openAnyFile, runWorkshop } from '@/lib/artifacts/workshop/run'

/** SIM-1 — says what is coming, where the figures are from, and how to get words instead. */
const DECISION_REPLY = 'The answer to this depends on numbers you can change, so I\'m building you a tool to work it out. It starts from your own records, gives a plain answer at the top, and updates as you move each number. '
  + 'Anything I don\'t have on record is left for you to fill in.\n\nTo change it, just tell me what to add. If you\'d rather have it in words, ask again and say "just tell me".'

/** SIM-1 — "add a weekend penalty rate": a new version of the tool in Aria's last reply. Declines when there isn't one. */
const changeTool: StrategyFn = async ({ input, grounding }) => {
  const { bid, userId, message, conversationId } = input
  if (!conversationId) return null
  const { data, error } = await supabaseAdmin.from('aria_conversations').select('messages').eq('id', conversationId).eq('business_id', bid).maybeSingle()
  if (error) { console.error('[aria/ask] tool change: conversation read failed:', error.message); return null }
  const id = lastToolId((data as { messages?: unknown } | null)?.messages)
  if (!id) return null
  try {
    const head = await readHead(bid, id)
    const snap = head?.data_snapshot as { engine?: string; app?: { decision?: unknown } } | null | undefined
    if (!head || snap?.engine !== 'tool_app' || !snap.app?.decision) return null
    if (!(await capabilityAllowed(bid, 'artifacts'))) return null
    const r = await editArtifact({ businessId: bid, userId: userId ?? null, artifactId: id, instruction: message })
    const o = r.ok ? r.outcome : null
    // What happened, not what was asked: a change that failed leaves the tool as it was and says so.
    const said = !r.ok ? r.error : o!.status === 'failed' || o!.status === 'unable' ? 'I couldn\'t make that change, so your tool is as it was. ' + (o!.statusNote ?? '')
      : 'Done. This is version ' + o!.versionNo + ' of "' + o!.title + '", with your change in it. The numbers you filled in are still there.' + (o!.status === 'partial' && o!.statusNote ? '\n\n' + o!.statusNote : '')
    const responseText = (await checkLaneDayCounts('deliverable', bid, said + '\n\n[DELIVERABLE:' + id + ']')).text
    let savedConvId: string | null = conversationId
    try { savedConvId = await upsertConversation(bid, userId, conversationId, message, responseText, 'deliverable', ...provenanceTail(grounding, input.branchIntent)) }
    catch (e) { console.error('[aria/ask] upsertConversation failed (tool change):', (e as Error).message) }
    return makeTurnResult('deliverable', {
      response: responseText, conversation_id: savedConvId ?? conversationId, intent: 'deliverable', action: null,
      cost_usd_cents: o?.spend.cost_cents ?? 0, downloads: null, tool_calls: [], used_council: false,
      deliverable: { id, kind: 'mini_app', title: o?.title ?? head.title, html: '', artifact: true }, served_by: 'deliverable',
    })
  } catch (e) { console.error('[aria/ask] tool change failed:', (e as Error).message); return null }
}

/** FILES-1 — make any file or design, convert what was attached, or open a file Aria has no reader for. */
const workshopTurn: StrategyFn = async ({ input, grounding, strategy }) => {
  const { bid, userId, message, conversationId } = input
  if (!(await capabilityAllowed(bid, 'artifacts'))) return null
  const opening = strategy?.reason === 'OPEN_FILE'
  try {
    const files = await Promise.all((input.files ?? []).filter(f => !opening || f.unread).map(async f => ({ name: f.file.name, bytes: Buffer.from(await f.file.arrayBuffer()), mime: f.file.type || 'application/octet-stream' })))
    let text: string, deliverable: Record<string, unknown> | undefined, cents = 0
    if (opening) {
      input.onStage?.('reading', 'Opening ' + files.map(f => f.name).join(', '))
      const r = await openAnyFile({ businessId: bid, question: message, files })
      text = r.text; cents = r.cost_cents
    } else {
      const ask = detectWorkshop(message, false, files.map(f => f.name))
      const title = workshopTitle(message, ask?.ext ?? null)
      const id = await startArtifact({ businessId: bid, userId: userId ?? null, conversationId: conversationId ?? null, request: message, kind: 'other', title })
      waitUntil(runWorkshop(id, { businessId: bid, userId: userId ?? null, conversationId: conversationId ?? null, request: message, title, inputs: files })
        .catch(async e => {
          console.error('[aria/ask] workshop failed:', (e as Error).message)
          await updateHead(bid, id, { status: 'failed', status_note: 'Something went wrong while making it. Ask again and Aria will start fresh.', error_message: (e as Error).message.slice(0, 500) }).catch(e2 => console.error('[aria/ask] workshop failure not recorded:', (e2 as Error).message))
        }))
      text = 'I’m making that now. It opens here when it’s ready, usually in one to three minutes. You can leave this page and find it later under Made for you.\n\n[DELIVERABLE:' + id + ']'
      deliverable = { id, kind: 'other', title, html: '', artifact: true }
    }
    const responseText = (await checkLaneDayCounts('deliverable', bid, text)).text
    let savedConvId = conversationId
    try { savedConvId = await upsertConversation(bid, userId, conversationId, message, responseText, 'deliverable', ...provenanceTail(grounding, input.branchIntent)) }
    catch (e) { console.error('[aria/ask] upsertConversation failed (workshop):', (e as Error).message) }
    return makeTurnResult('deliverable', {
      response: responseText, conversation_id: savedConvId ?? conversationId, intent: 'deliverable', action: null,
      cost_usd_cents: cents, downloads: null, tool_calls: [], used_council: false, ...(deliverable ? { deliverable } : {}), served_by: 'deliverable',
    })
  } catch (e) { console.error('[aria/ask] workshop not started:', (e as Error).message); return null }
}

export const deliverableStrategy: StrategyFn = async ({ input, understanding, grounding, strategy }) => {
  const { bid, userId, message, conversationId } = input
  const { ariaIntent, features } = understanding

  // BRAIN-8 — the artifact maker. ADDED ahead of the moved lane body below, which is unchanged. The
  // artifact row is created now (status `generating`), the pipeline runs after the response
  // (waitUntil), and the Ask surface's artifact card polls it — so the turn answers in a second, not
  // in the minute a designed, checked document takes. On any error here the lane carries on to its
  // legacy behaviour exactly as before.
  // SIM-1 — the two decision-tool candidates each DECLINE to the lanes below when they do not apply, so an
  // answer in words is always the fallback.
  const reason = strategy?.reason ?? ''
  if (reason === 'OPEN_FILE' || reason.startsWith('WORKSHOP')) return workshopTurn({ input, understanding, grounding, strategy })
  if (reason === 'TOOL_CHANGE') return changeTool({ input, understanding, grounding, strategy })
  const isDecision = reason.startsWith('DECISION_TOOL')
  if (isDecision && !(await capabilityAllowed(bid, 'artifacts'))) return null
  if (reason === 'DECISION_TOOL=maybe' && !(await confirmDecisionTool(bid, message))) return null
  const artifactAsk: ArtifactAsk | null = isDecision ? { kind: 'mini_app', layout: 'tool_app', reason: 'decision' }
    : reason.startsWith('ARTIFACT_REQUEST') ? detectArtifactRequest(message) : null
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
      const title = isDecision ? 'Decision tool' : provisionalTitle(artifactAsk, message)
      const artifactId = await startArtifact({ businessId: bid, userId: userId ?? null, conversationId: conversationId ?? null, request: message, kind: artifactAsk.kind, layout: artifactAsk.layout, title })
      waitUntil(generateArtifact(artifactId, { businessId: bid, userId: userId ?? null, conversationId: conversationId ?? null, request: message, kind: artifactAsk.kind, layout: artifactAsk.layout, ...(isDecision ? { decision: true } : {}) }).then(() => undefined))
      // Same rail as the legacy body: the reply is checked for day counts before the thread is saved.
      const responseText = (await checkLaneDayCounts('deliverable', bid, isDecision ? DECISION_REPLY + '\n\n[DELIVERABLE:' + artifactId + ']' : 'Making your ' + title + ' now. It will appear here when it is ready — every figure in it comes from your own records.\n\n[DELIVERABLE:' + artifactId + ']')).text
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
      if (isDecision) return null // answered in words by the next lane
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
