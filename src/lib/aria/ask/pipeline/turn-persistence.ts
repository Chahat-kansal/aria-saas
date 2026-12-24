/**
 * M17 · BRAIN-1 PHASE 3 — THE HELPERS EVERY LANE SHARES, MOVED OUT OF THE ROUTE.
 *
 * ⚠️ MOVED, NOT REWRITTEN. Every function below is byte-identical to the copy that lived in
 * `src/app/api/aria/ask/route.ts`, minus the module-level `const` keyword changes forced by the new
 * file (there are none — they were already top-level functions). The comments came with them,
 * including the ones recording S1's supersede-never-delete rule, S3's provenance carrier and S9's
 * "non-fatal is not silent" incidents, because those are the reasons the code is shaped this way.
 *
 * They had to move: a strategy cannot import from `route.ts` — the route imports the strategies.
 * Leaving them behind would have meant a second copy, which is failure pattern #4.
 *
 * ⚠️ NOTHING IN THIS FILE CONSTRUCTS A RESPONSE. `scripts/ask-one-exit-guard.ts` reads it whole and
 * fails the push on one.
 */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { isPrivateTurn } from '@/lib/aria/privacy/turn-scope'
import type { Work } from '@/lib/aria/how-worked'
import { incognitoPurgeAfter, MAX_INCOGNITO_DAYS } from '@/lib/aria/privacy/settings'
import { ariaChatWithProvider } from '@/lib/ai-router'
import {
  supersedeLastAssistant, supersedeFrom, liveIndexToAbsolute, type ThreadMessage,
} from '@/lib/aria/conversation-branch'
import {
  buildTitlePrompt, sanitiseTitle, fallbackTitle, shouldGenerateTitle,
} from '@/lib/aria/thread-title'
import { buildProvenance } from '@/lib/aria/figure-provenance'
import type { TurnGrounding, TurnProvenance, TurnResult } from './types'
import type { AskBlock } from '@/lib/aria/ask-types'

/* ── route.ts:72–105 ──────────────────────────────────────────────────────────────────────── */

// ASK-ARIA-CONSOLIDATE-2 (RC3): give the action planner memory — the recent turns + the LAST promotion created
// in this conversation — so an edit ("actually make it 15%") resolves to update_promotion on the existing row
// instead of creating a duplicate or misfiring to a bulk price change.
export async function buildPlanContext(
  bid: string,
  conversationId: string | null,
  clientMessages: Array<{ role: 'user' | 'assistant'; content: string }>,
): Promise<import('@/lib/aria/ask/action-planner').PlanContext> {
  let recentTurns: string[] = []
  if (clientMessages.length > 0) {
    recentTurns = clientMessages.slice(-10).map(m => `${m.role === 'assistant' ? 'Aria' : 'Owner'}: ${String(m.content ?? '').slice(0, 400)}`)
  } else if (conversationId) {
    const { data, error } = await supabaseAdmin.from('aria_conversations').select('messages').eq('id', conversationId).eq('business_id', bid).maybeSingle()
    // WALL 6 — without history the planner cannot resolve "actually make it 15%" to the promotion
    // it edits, and would create a duplicate instead. Non-fatal, no longer silent.
    if (error) console.error('[aria/ask] plan-context history unavailable:', error.message)
    const msgs = Array.isArray((data as { messages?: Array<{ role: string; content: string }> } | null)?.messages) ? (data as { messages: Array<{ role: string; content: string }> }).messages : []
    recentTurns = msgs.slice(-10).map(m => `${m.role === 'assistant' ? 'Aria' : 'Owner'}: ${String(m.content ?? '').slice(0, 400)}`)
  }
  let lastPromotion: import('@/lib/aria/ask/action-planner').PlanContext['lastPromotion'] = null
  if (conversationId) {
    const { data: logRow, error: logErr } = await supabaseAdmin.from('aria_action_log')
      .select('entity_ids, action_type, executed_at')
      .eq('business_id', bid).eq('conversation_id', conversationId)
      .in('action_type', ['create_promotion', 'apply_category_discount', 'update_promotion'])
      .order('executed_at', { ascending: false }).limit(1).maybeSingle()
    // WALL 6 — a lost action log means lastPromotion stays null and an edit misfires as a create.
    if (logErr) console.error('[aria/ask] last-promotion lookup failed:', logErr.message)
    const pid = (logRow?.entity_ids as string[] | undefined)?.[0]
    if (pid) {
      const { data: promo, error: promoErr } = await supabaseAdmin.from('pos_promotions')
        .select('id, name, promotion_type, discount_percent, discount_amount, bundle_price')
        .eq('id', pid).eq('business_id', bid).maybeSingle()
      if (promoErr) console.error('[aria/ask] promotion lookup failed:', promoErr.message)
      if (promo) lastPromotion = { id: promo.id as string, name: promo.name as string, promotion_type: promo.promotion_type as string, value: Number(promo.discount_percent ?? promo.discount_amount ?? promo.bundle_price) || null }
    }
  }
  return { recentTurns, lastPromotion }
}

/* ── route.ts:107–121 ─────────────────────────────────────────────────────────────────────── */
// BUGFIX-ASKARIA-THREADING: the dashboard client sends only {message, conversation_id} (no messages array), so
// history for the answer call must be REHYDRATED server-side from the conversation row. Returns the last ~10
// user/assistant turns of THIS conversation (or the client-sent messages if a future client provides them).
export async function loadAnswerHistory(
  bid: string,
  conversationId: string | null,
  clientMessages: Array<{ role: 'user' | 'assistant'; content: string }>,
): Promise<Array<{ role: 'user' | 'assistant'; content: string }>> {
  if (clientMessages.length > 0) return clientMessages.slice(-10)
  if (!conversationId) return []
  const { data, error } = await supabaseAdmin.from('aria_conversations').select('messages').eq('id', conversationId).eq('business_id', bid).maybeSingle()
  // WALL 6 — BUGFIX-ASKARIA-THREADING rehydrates this thread's history here. Losing it silently
  // is how a follow-up loses its referent and the answer reads as a non-sequitur.
  if (error) console.error('[aria/ask] answer history unavailable:', error.message)
  const msgs = Array.isArray((data as { messages?: Array<{ role: string; content: string }> } | null)?.messages) ? (data as { messages: Array<{ role: string; content: string }> }).messages : []
  return msgs.filter(m => m.role === 'user' || m.role === 'assistant').slice(-10).map(m => ({ role: m.role as 'user' | 'assistant', content: String(m.content ?? '') }))
}

/* ── route.ts:123–149 ─────────────────────────────────────────────────────────────────────── */
// which resolves the tenant through resolveOwnerBusinessId (the ONE canonical resolver, with the
// stale/foreign active-row re-validation the 16 inline copies never had). Ask Aria was the
// biggest remaining off-rail resolver.

export function extractAction(text: string): Record<string, unknown> | null {
  const match = text.match(/<json>([\s\S]*?)<\/json>/)
  if (!match) return null
  try { return JSON.parse(match[1]) } catch { return null }
}

export function extractBlocks(text: string): import('@/lib/aria/ask-types').AskBlock[] | null {
  const match = text.match(/<json_blocks>([\s\S]*?)<\/json_blocks>/i)
  if (!match) return null
  try {
    const parsed = JSON.parse(match[1].trim())
    return Array.isArray(parsed) ? parsed : null
  } catch { return null }
}

export function stripBlocks(text: string): string {
  return text.replace(/<json_blocks>[\s\S]*?<\/json_blocks>/gi, '').trim()
}

export function stripAction(text: string): string {
  return text.replace(/<json>[\s\S]*?<\/json>/g, '').trim()
}

/* ── route.ts:150–292 ─────────────────────────────────────────────────────────────────────── */
/**
 * M18 · BRAIN-2 PHASE 4 — THE TURN'S PROVENANCE, FROM THE ANCHOR SET STAGE 2 LOADED.
 *
 * ⚠️ MEASURED BEFORE THIS PHASE: of the 22 `upsertConversation` call sites in the ask lane, **ONE**
 * passed provenance — `answer-council.ts:522`. Every other lane stored its assistant message with
 * none, and the live numbers say exactly that:
 *
 *     question        444 turns   79 with provenance   17.8%
 *     ai_outage       150 turns    0                    0.0%
 *     general         130 turns    0                    0.0%
 *     deliverable      26 turns    0                    0.0%
 *     action_request   23 turns    0                    0.0%
 *     …and every other intent                           0.0%
 *
 * That is M3's "0 of 288 conversations carried a tier" with the cause named: not a broken renderer
 * and not a missing column, but twenty-one lanes that never passed the argument.
 *
 * `buildProvenance` is the canonical builder (it dedupes by value and drops any value whose label is
 * ambiguous), and `TurnAnchorSet.figures` is already `{ value, label }[]` — Phase 1 built it in that
 * shape for this.
 */
export function provenanceOf(grounding: TurnGrounding): TurnProvenance | undefined {
  const figures = grounding.anchorSet.figures
  if (figures.length === 0) return undefined
  const built = buildProvenance(figures.map(f => ({ value: f.value, label: f.label, receipt: f.receipt })))
  // `buildProvenance` drops ambiguous and non-finite values, so it can legitimately return nothing
  // from a non-empty input. Undefined then means "captured none", which is what the rule below wants.
  return built.anchors.length > 0 ? built : undefined
}

/**
 * The positional TAIL of `upsertConversation`, so twenty-one call sites cannot get the argument order
 * wrong between them.
 *
 * ⚠️ WHY A TUPLE AND NOT AN OPTIONS OBJECT. `provenance` is the 10th positional parameter, behind
 * `downloads`, `incomplete` and `branch`. Converting the signature to an options object would be the
 * cleaner API and a 22-site refactor — which `aria-minimal-change` forbids, and which would bury this
 * phase's actual change in churn. Spreading a typed tuple gets the same safety from the compiler:
 *
 *     upsertConversation(bid, userId, convId, message, text, 'general', ...provenanceTail(grounding))
 *
 * A lane that needs the middle arguments passes them itself and appends `provenanceOf(grounding)`.
 */
export function provenanceTail(
  grounding: TurnGrounding,
  /**
   * ASK-QUALITY-2 P5 — the turn's branch intent (`input.branchIntent`). Before this only `main.ts`
   * passed it, so "Ask again" on any other lane's answer APPENDED a second question+answer to the
   * stored thread instead of superseding (found PARITY-2A). Optional: omitted → append, as before.
   */
  branch?: { mode: 'append' | 'regenerate' | 'edit'; editLiveIndex?: number },
): [undefined, undefined, { mode: 'append' | 'regenerate' | 'edit'; editLiveIndex?: number } | undefined, TurnProvenance | undefined] {
  return [undefined, undefined, branch, provenanceOf(grounding)]
}

export async function upsertConversation(
  businessId: string,
  userId: string,
  conversationId: string | null,
  userMsg: string,
  assistantMsg: string,
  intentType: string,
  downloads?: Array<{ filename: string; download_url: string; rows: number; format: string }>,
  /**
   * S1 PHASE 1 — the owner pressed Stop, so this assistant turn is a PARTIAL answer.
   * It is stored, not discarded: a half-answer the owner watched arrive is real, and silently
   * dropping it would lose work they saw. It is marked so nothing downstream — the UI, the
   * history route, a later regenerate — can mistake it for a finished answer.
   */
  incomplete?: boolean,
  /**
   * S1 PHASES 2 & 3 — how this turn joins the thread.
   *
   *   'append'    the normal case: a new question and its answer.
   *   'regenerate' re-running the last answer. The previous answer is SUPERSEDED, not overwritten,
   *               and no duplicate copy of the question is added.
   *   'edit'      an earlier question was changed. That message and everything after it are
   *               superseded, then the new question and answer are appended.
   *
   * Nothing is ever spliced out of the array. See lib/aria/conversation-branch.ts.
   */
  branch?: { mode: 'append' | 'regenerate' | 'edit'; editLiveIndex?: number },
  /**
   * S3 PHASE 1 — the turn's provenance, STORED WITH THE MESSAGE.
   *
   * This is the link the chain was missing. Anchors were computed per turn and thrown away at the
   * end of it, so a reloaded thread could never show a tier no matter how good the renderer was:
   * the ground truth for that turn no longer existed anywhere. Persisting it here is what makes
   * provenance survive a reload and a search hit rather than living only in the live response.
   *
   * Omitted on every path that computed no anchors — the field is absent, not an empty object, so
   * "we never captured this" and "we captured nothing" stay distinguishable in the JSONB.
   */
  provenance?: { anchors: number[]; anchorLabels?: Record<string, string> },
): Promise<string> {
  console.log('[upsertConversation] called for biz:', businessId, 'user:', userId, 'existing:', conversationId)
  const pair: ThreadMessage[] = [
    { role: 'user', content: userMsg, ts: new Date().toISOString() },
    {
      role: 'assistant', content: assistantMsg, ts: new Date().toISOString(), downloads: downloads ?? [],
      ...(incomplete ? { incomplete: true, stopped_by: 'user' } : {}),
      ...(provenance && provenance.anchors.length > 0 ? { provenance } : {}),
    },
  ]

  if (conversationId) {
    const { data: existing, error: existingErr } = await supabaseAdmin
      .from('aria_conversations')
      .select('messages, message_count')
      .eq('id', conversationId)
      .eq('business_id', businessId)
      .maybeSingle()
    // WALL 6 — a failed READ here falls through to the INSERT branch below and creates a SECOND
    // conversation instead of appending to the existing one. Silent until now.
    if (existingErr) console.error('[upsertConversation] existing-thread read failed:', existingErr.message)

    if (existing) {
      const msgs = (Array.isArray(existing.messages) ? existing.messages : []) as ThreadMessage[]
      const mode = branch?.mode ?? 'append'
      const stamp = new Date().toISOString()
      const newAssistantId = 'a:' + stamp

      // SUPERSEDE, NEVER DELETE. The array only ever grows; renderPath() decides what is shown.
      let base: ThreadMessage[] = msgs
      let toAppend = pair
      if (mode === 'regenerate') {
        base = supersedeLastAssistant(msgs, newAssistantId, stamp).messages
        // no second copy of the question — the owner asked once
        toAppend = [{ ...pair[1]!, id: newAssistantId }]
      } else if (mode === 'edit') {
        const abs = liveIndexToAbsolute(msgs, branch?.editLiveIndex ?? -1)
        if (abs >= 0) base = supersedeFrom(msgs, abs, newAssistantId, stamp).messages
        toAppend = [
          { ...pair[0]!, id: 'u:' + stamp, edited_from: String(abs) },
          { ...pair[1]!, id: newAssistantId },
        ]
      }

      const { error: updateErr } = await supabaseAdmin.from('aria_conversations').update({
        messages: [...base, ...toAppend],
        message_count: (Number(existing.message_count) || 0) + toAppend.length,
        last_message_at: new Date().toISOString(),
        last_intent: intentType,
      }).eq('id', conversationId)
      if (updateErr) {
        console.error('[upsertConversation] UPDATE FAILED:', updateErr.message)
        throw new Error('Failed to update conversation: ' + updateErr.message)
      }
      console.log('[upsertConversation] UPDATED:', conversationId)
      return conversationId
    }
  }

  /**
   * S1 PHASE 6 — THE TITLE IS WRITTEN EXACTLY ONCE, HERE, AT CREATION.
   *
   * There is no title UPDATE anywhere in this route, which is what guarantees both sprint rules
   * without needing a `title_edited` column: one call per thread ever, and a rename can never be
   * clobbered by code that never writes the field again.
   *
   * Generation is best-effort and time-boxed. A thread with a crude title is fine; a thread whose
   * first answer was delayed by titling is not, so a failure falls straight back to the question.
   */
  let title = fallbackTitle(userMsg)
  // PARITY-FEAT-1 P2 — a private chat is never sent to a titling model; it is "Private chat".
  if (!isPrivateTurn() && shouldGenerateTitle({ isNewConversation: true, question: userMsg })) {
    try {
      const generated = await Promise.race([
        ariaChatWithProvider('insight', buildTitlePrompt(userMsg, assistantMsg), 24, {
          businessId, agentKey: 'thread_title',
        }).then(r => r.text),
        new Promise<string>((_, rej) => setTimeout(() => rej(new Error('title timeout')), 6_000)),
      ])
      title = sanitiseTitle(generated, userMsg)
    } catch (e) {
      console.warn('[thread-title] falling back to the question:', (e as Error).message)
    }
  }

  // PARITY-FEAT-1 P2 — a PRIVATE turn that reaches this INSERT (its thread's read failed above, so
  // it falls through to creating one) must create a private thread, never an ordinary one that would
  // put its words in history, search and memory. Normally a private chat's row already exists.
  const privateTurn = isPrivateTurn()
  const { data: created, error: insertErr } = await supabaseAdmin.from('aria_conversations').insert({
    business_id: businessId,
    user_id: userId,
    title: privateTurn ? 'Private chat' : title,
    messages: pair,
    message_count: 2,
    last_intent: intentType,
    last_message_at: new Date().toISOString(),
    ...(privateTurn ? { is_incognito: true, purge_after: incognitoPurgeAfter(new Date(), MAX_INCOGNITO_DAYS) } : {}),
  }).select('id').single()

  if (insertErr) {
    console.error('[upsertConversation] INSERT FAILED:', insertErr.message, 'code:', insertErr.code, 'details:', insertErr.details)
    throw new Error('Failed to save conversation: ' + insertErr.message)
  }
  console.log('[upsertConversation] INSERTED:', created?.id)
  return (created as { id: string }).id
}

/* ── PARITY-2A PHASE 1 — BLOCKS AND FOLLOW-UPS ARE STORED WITH THE ANSWER ─────────────────────────
 *
 * MEASURED BEFORE THIS PHASE (live, 20 Dec 2026): 920 stored assistant messages, **0** with
 * `blocks`, **0** with `followups`. `upsertConversation` writes content, downloads, incomplete and
 * provenance; no lane ever passed charts or chips to it, so a reopened thread could not show them on
 * EITHER surface — the client had nothing to restore (RUN-ASK-PARITY-1, "Discovered").
 *
 * ⚠️ WHY ONE STEP IN THE SPINE AND NOT 22 CALL SITES. Blocks and follow-ups are produced by the lanes
 * AFTER they persist (main.ts extracts and self-heals blocks after its `upsertConversation`), and
 * there are 22 call sites. Threading two more positional arguments through all of them would be the
 * same 22-site refactor `provenanceTail` exists to avoid — and every lane added later would be one
 * more place to forget. `TurnResult` already projects `blocks` and `followups` out of every lane's
 * body (types.ts `makeTurnResult`), so the spine can attach them once, for every lane, after `act()`.
 *
 * ⚠️ WHICH MESSAGE. The last LIVE assistant message whose `ts` is at or after the turn started. Every
 * lane's `upsertConversation` stamps `ts` during the turn, so a message older than the turn is by
 * definition not this turn's answer — that is what stops a chart from a lane that persisted nothing
 * (a gate, a failure) being pinned onto the PREVIOUS answer. Content equality was rejected as the
 * key: main.ts stores `historyContent`, which is not the `response` the client receives.
 *
 * NO DDL: `aria_conversations.messages` is JSONB (verified live via information_schema, 20 Dec 2026).
 * Forward-only — historical rows are not backfilled (STANDING DECISION TABLE).
 */

/** A stored chart/table set larger than this is not written: the row is re-sent on every reopen. */
export const MAX_STORED_BLOCKS_BYTES = 96_000
/** The surfaces render three; a few more are kept so a future surface can choose. */
export const MAX_STORED_FOLLOWUPS = 6

export interface TurnExtras {
  blocks?: AskBlock[]
  followups?: string[]
  /** BRAIN-3 P2 — the turn's figure→ledger map, stored inside the message's `provenance`. */
  evidence?: unknown
  /** FEAT-186 (B3) — what was read and how long it took, so a reopened chat still has "How I worked it out". */
  work?: Work
}

/** What the answer did, or null for one that looked nothing up and asked no advisers. Pure. */
export function workOf(result: { toolCalls?: TurnResult['toolCalls']; usedCouncil?: boolean }, startedIso: string, now = Date.now()): Work | null {
  const tools = (result.toolCalls ?? []).slice(0, 40).map(t => ({ name: String(t.name).slice(0, 60), ms: Math.max(0, Math.round(Number((t as { ms?: unknown }).ms) || 0)) }))
  if (tools.length === 0 && !result.usedCouncil) return null
  return { secs: Math.max(0, Math.round((now - Date.parse(startedIso)) / 100) / 10), tools, council: result.usedCouncil === true, figures: 0 }
}

/** What is worth storing from a turn, or null when there is nothing. Pure. */
export function extrasOf(result: Pick<TurnResult, 'blocks' | 'followups'> & { provenance?: TurnResult['provenance'] }): TurnExtras | null {
  const out: TurnExtras = {}
  const blocks = Array.isArray(result.blocks) ? result.blocks.filter(b => b && typeof b === 'object') : []
  if (blocks.length > 0) {
    // A size cap, not a silent drop: attachTurnExtras logs that the blocks were too large to keep.
    if (JSON.stringify(blocks).length <= MAX_STORED_BLOCKS_BYTES) out.blocks = blocks
  }
  const followups = Array.isArray(result.followups)
    ? result.followups.filter((f): f is string => typeof f === 'string' && f.trim().length > 0).slice(0, MAX_STORED_FOLLOWUPS)
    : []
  if (followups.length > 0) out.followups = followups
  const evidence = (result.provenance as { evidence?: unknown } | null | undefined)?.evidence
  if (evidence && typeof evidence === 'object') out.evidence = evidence
  return out.blocks || out.followups || out.evidence ? out : null
}

/**
 * Pure: the thread with this turn's extras attached to this turn's answer, or null when this turn
 * stored no answer (nothing to attach to — never the previous one). An answer that already carries
 * extras is left alone: the first write wins and nothing is overwritten.
 */
export function withTurnExtras(
  messages: ThreadMessage[],
  extras: TurnExtras,
  turnStartedIso: string,
): { messages: ThreadMessage[]; index: number } | null {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i]!
    if (m.role !== 'assistant' || m.superseded_at) continue
    if (typeof m.ts !== 'string' || m.ts < turnStartedIso) return null
    if (m.blocks !== undefined || m.followups !== undefined) return null
    const next = messages.slice()
    // BRAIN-3 P2 — evidence goes INSIDE the stored provenance (what a reopened thread hands the
    // renderer), never as a top-level key; blocks/followups as before.
    const { evidence, ...rest } = extras
    const prov = m.provenance ?? { anchors: [], anchorLabels: {} }
    next[i] = evidence
      ? { ...m, ...rest, provenance: { ...prov, evidence } as typeof prov }
      : { ...m, ...rest }
    return { messages: next, index: i }
  }
  return null
}

export type AttachOutcome = 'attached' | 'nothing_to_store' | 'too_large' | 'no_answer_this_turn' | 'failed'

/**
 * Attach this turn's blocks and follow-ups to the answer it stored. NEVER throws — a failure here
 * must not cost the owner the answer they are waiting for — but it is never silent either (WALL 6):
 * every failure is logged with its reason.
 */
export async function attachTurnExtras(
  businessId: string,
  result: Pick<TurnResult, 'blocks' | 'followups' | 'conversationId'> & { provenance?: TurnResult['provenance']; toolCalls?: TurnResult['toolCalls']; usedCouncil?: boolean },
  turnStartedIso: string,
): Promise<AttachOutcome> {
  const conversationId = result.conversationId
  const work = workOf(result, turnStartedIso)
  const kept = extrasOf(result)
  const extras: TurnExtras | null = kept || work ? { ...(kept ?? {}), ...(work ? { work } : {}) } : null
  if (!extras) {
    if (Array.isArray(result.blocks) && result.blocks.length > 0) {
      console.warn('[attachTurnExtras] blocks too large to store:', JSON.stringify(result.blocks).length, 'bytes')
      return 'too_large'
    }
    return 'nothing_to_store'
  }
  if (!conversationId) return 'no_answer_this_turn'
  try {
    const { data, error } = await supabaseAdmin
      .from('aria_conversations')
      .select('messages')
      .eq('id', conversationId)
      .eq('business_id', businessId)
      .maybeSingle()
    if (error) { console.error('[attachTurnExtras] read failed:', error.message); return 'failed' }
    const msgs = (Array.isArray((data as { messages?: unknown } | null)?.messages)
      ? (data as { messages: ThreadMessage[] }).messages : []) as ThreadMessage[]
    const patched = withTurnExtras(msgs, extras, turnStartedIso)
    if (!patched) return 'no_answer_this_turn'
    const { error: upErr } = await supabaseAdmin
      .from('aria_conversations')
      .update({ messages: patched.messages })
      .eq('id', conversationId)
      .eq('business_id', businessId)
    if (upErr) { console.error('[attachTurnExtras] write failed:', upErr.message); return 'failed' }
    return 'attached'
  } catch (e) {
    console.error('[attachTurnExtras] failed:', (e as Error).message)
    return 'failed'
  }
}
