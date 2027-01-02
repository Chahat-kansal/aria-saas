export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 300

/**
 * M17B · PHASE 2 — THE ROUTE IS NOW PARSE → runTurn() → DONE.
 *
 * This file was **2,820 lines** with **28 `return NextResponse` statements**, 22 of them before the
 * council gate. It was a waterfall of guards: whichever condition matched first won, in source
 * order, and a lane could — and every sprint since June did — skip grounding, the council or the
 * verifier by returning early. M12's bathroom answer and M3's 0-of-288 missing provenance tiers
 * were the same fault seen from two ends.
 *
 * ⚠️ THERE IS NO LONGER ANY WAY TO LEAVE THIS FILE EARLY. Not one response is constructed here.
 * `scripts/ask-one-exit-guard.ts` reads this file whole and fails the push on a single
 * `NextResponse.json(…)`, and as of this commit **the grandfather list that exempted it is empty**.
 *
 *     understand → decide → ground → act → verify → render
 *
 * Everything that used to live in these 2,800 lines now lives in
 * `src/lib/aria/ask/pipeline/` (the six stages, admission, persistence) and
 * `src/lib/aria/ask/strategies/` (the twelve lanes). The order the gates run in — which is
 * load-bearing in two places — lives in `runTurn()`, stated once, instead of being implied by where
 * a `return` happened to sit.
 */
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { isValidNoticeId, isValidNoticeSource, type NoticeRef } from '@/lib/aria/notice-context'
import { runTurn, type ParsedTurn } from '@/lib/aria/ask/pipeline/run-turn'
import { parseMentions, type MentionRef } from '@/lib/aria/mentions'
import { pageRecord, withPageRecord } from '@/lib/aria/ask/page-context'
import { STRATEGIES } from '@/lib/aria/ask/strategies'
import { admitBeforeParse, admitBadRequest, admitSpend } from '@/lib/aria/ask/pipeline/admission'
import { savePlanGate } from '@/lib/aria/ask/strategies/save-plan'
import { recordTurn } from '@/lib/aria/ask/pipeline/turn-record'
import { attachTurnExtras } from '@/lib/aria/ask/pipeline/turn-persistence'
import { readAnswerStamp } from '@/lib/aria/ask/answer-stamp'
import { goalFilesBlock } from '@/lib/aria/goals/goal-files'
import { memoryCommandGate } from '@/lib/aria/ask/strategies/memory-command'
import { pageBlock } from '@/lib/aria/ask/page-block'
import { runInTurnScope, markTurnPrivate, markTurnMemoryOff, setTurnPage, setTurnGoal, setTurnFeedback } from '@/lib/aria/privacy/turn-scope'
import { loadPreviousAnswerFeedback } from '@/lib/aria/ask/feedback-learn'
import { loadTurnGoal, linkThreadToGoal } from '@/lib/aria/goals/goals'
import { threadPrivacy, chatMemoryOff } from '@/lib/aria/privacy/incognito'
import { markChat } from '@/lib/aria/privacy/chat-marks'
import { saveTurnAttachments, linkFilesToThread } from '@/lib/aria/files/library'
import { incognitoPurgeAfter, MAX_INCOGNITO_DAYS } from '@/lib/aria/privacy/settings'
import { persistTurnLedger } from '@/lib/aria/evidence/ledger'
import { waitUntil } from '@vercel/functions'
import { z } from 'zod'
import { splitConfirm } from '@/lib/decisions/exact'
import { parseBody } from '@/lib/api/validate'
import { parseTalkStyle, type TalkStyle } from '@/lib/aria/talk-style'
import { parseAnswerDepth, type AnswerDepth } from '@/lib/aria/answer-depth'

/**
 * M21 — the JSON body of a turn, as every in-repo client sends it. `conversation_id` is `null` on
 * the first message of a thread, so it is nullish, not optional. `messages` is only checked to be a
 * list: its entries were never validated here and a strict shape would refuse a turn over a detail
 * of history. `notice_ref` keeps its own validators (isValidNoticeId / isValidNoticeSource).
 *
 * A body that does not match is NOT answered from this file — nothing is (WALL 9). The parse returns
 * an empty message, and the existing bad-request gate answers 400 through the one exit.
 */
const TurnBody = z.object({
  message: z.string().nullish(),
  conversation_id: z.string().nullish(),
  messages: z.array(z.unknown()).nullish(),
  regenerate: z.boolean().nullish(),
  edit_live_index: z.number().nullish(),
  // PARITY-2A P4 — the owner's answer length. Any value is accepted here and normalised by
  // parseTalkStyle, so an odd value is 'normal' rather than a refused turn.
  talk_style: z.unknown().optional(),
  // PARITY-2A P5 — Quick / Think it through; normalised by parseAnswerDepth (unknown → quick).
  depth: z.unknown().optional(),
  // PARITY-RESEARCH P2 — the "Search the web" switch. Only a literal true turns it on; anything else
  // (absent, an older client, an odd value) is off and never refuses the turn.
  web_search: z.unknown().optional(),
  notice_ref: z.object({ id: z.unknown(), source: z.unknown() }).passthrough().nullish(),
  // PARITY-FEAT-1 P4 — a NEW chat started inside a goal. Additive; an older client sends none.
  // z.unknown — an odd value must never refuse the turn; only a string is used.
  goal_id: z.unknown().optional(),
  // FEAT-186 (A15) — memory is off for this chat. Only a literal true; an older client sends none.
  memory_off: z.unknown().optional(),
  // PARITY-10 P3 — @-mentioned records: [{ type, id }]. z.unknown — parseMentions drops anything odd.
  mentions: z.unknown().optional(),
  // OTHER-AI-45 P3 — the floating Ask's page ({ route, page_name }). Read only for a record page's id.
  page_context: z.unknown().optional(),
}).passthrough()

/**
 * route.ts:320–368, unchanged. Accepts both JSON and multipart/form-data (for file attachments).
 *
 * ⚠️ The old line 368 — `if (!message) message = 'Please analyse the attached file(s).'` — sat
 * AFTER the 400 check at 366, and it could only ever fire when there WERE attachments, because
 * otherwise 366 had already returned. Guarding it on `attachments.length > 0` here is exactly
 * equivalent and keeps the parse a single step.
 */
async function parseTurnInput(req: Request, rawFiles?: File[], extras?: { goalId?: string | null; page?: unknown; memoryOff?: boolean }): Promise<ParsedTurn> {
  const contentType = req.headers.get('content-type') ?? ''
  let message = ''
  let conversationId: string | null = null
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const attachments: any[] = []
  let clientMessages: Array<{ role: 'user' | 'assistant'; content: string }> = []
  let noticeRef: NoticeRef | null = null
  /**
   * S1 PHASES 2 & 3 — regenerate / edit-and-rerun. Supersede, never delete: the previous answer
   * (and, for an edit, everything after the edited question) stays in the database and stops
   * rendering. Default 'append' is the ordinary new-question case.
   */
  let branchIntent: { mode: 'append' | 'regenerate' | 'edit'; editLiveIndex?: number } = { mode: 'append' }
  let talkStyle: TalkStyle = 'normal'
  let depth: AnswerDepth = 'quick'
  let webMode = false
  let mentions: MentionRef[] = []
  const turnFiles: Array<{ file: File; unread: boolean }> = [] // FILES-1

  if (contentType.includes('multipart/form-data')) {
    const formData = await req.formData()
    message = String(formData.get('message') ?? '').trim()
    conversationId = formData.get('conversation_id') ? String(formData.get('conversation_id')) : null
    talkStyle = parseTalkStyle(formData.get('talk_style'))
    depth = parseAnswerDepth(formData.get('depth'))
    webMode = formData.get('web_search') === 'true'
    try { mentions = parseMentions(JSON.parse(String(formData.get('mentions') ?? '[]'))) } catch { mentions = [] /* an unreadable field is no mentions — never a refused turn */ }
    // MS-BRAND — a question about a sale can have a file with it.
    if (extras && formData.get('page_context')) { try { extras.page = JSON.parse(String(formData.get('page_context'))) } catch { /* unreadable is none */ } }
    if (extras && formData.get('goal_id')) extras.goalId = String(formData.get('goal_id'))
    if (extras && formData.get('memory_off') === 'true') extras.memoryOff = true

    const files = formData.getAll('files') as File[]
    // PARITY-FEAT-1 P3 — the raw files go to the library too (saved by the caller, never here).
    rawFiles?.push(...files.slice(0, 5))
    if (files.length > 0) {
      const { parseAttachment } = await import('@/lib/aria/attachments')
      for (const file of files.slice(0, 5)) {
        const parsed = await parseAttachment(file)
        turnFiles.push({ file, unread: 'error' in parsed })
        if (!('error' in parsed)) attachments.push(parsed)
        // GAPS-1 (E1) — an unreadable file used to vanish, and the answer never mentioned it.
        else attachments.push({ kind: 'plain_text', filename: file.name, bytes: file.size, extracted_text: '[Aria could not open this file: ' + parsed.error + ' Tell the owner that, and do not describe its contents.]' })
      }
    }
  } else {
    // S1 phases 2 & 3 — `regenerate` / `edit_live_index` say how this turn joins the thread; absent
    // means a normal new question.
    // S8 PHASE 3 — `notice_ref` is the record a click came from. An id and a source, never content:
    // text from a client would be both an injection point and a second copy of something already in
    // a table.
    const turn = await parseBody(req, TurnBody)
    // M21 — an unreadable or mis-shaped body is an empty turn; admitBadRequest answers it.
    if (!turn.ok) {
      // Field names only, never content (RULE 7 — a refused body must not vanish without a trace).
      console.warn('[aria/ask] body refused:', turn.issues.map(i => i.path.join('.')).join(', ') || 'not JSON')
    }
    const body: z.infer<typeof TurnBody> = turn.ok ? turn.data : {}
    message = (body.message ?? '').trim()
    conversationId = body.conversation_id ?? null
    talkStyle = parseTalkStyle(body.talk_style)
    depth = parseAnswerDepth(body.depth)
    webMode = body.web_search === true
    mentions = parseMentions(body.mentions)
    // OTHER-AI-45 P3 — Ask Aria Anywhere: on a record's own page, that record joins the turn (re-read by id + business).
    mentions = withPageRecord(mentions, body.page_context)
    if (extras && typeof body.goal_id === 'string') extras.goalId = body.goal_id
    if (extras && body.memory_off === true) extras.memoryOff = true
    if (extras && body.page_context) extras.page = body.page_context
    clientMessages = Array.isArray(body.messages) ? (body.messages as typeof clientMessages).slice(-20) : []
    if (isValidNoticeId(body.notice_ref?.id) && isValidNoticeSource(body.notice_ref?.source)) {
      noticeRef = { id: body.notice_ref.id, source: body.notice_ref.source }
    }
    if (body.regenerate) branchIntent = { mode: 'regenerate' }
    else if (typeof body.edit_live_index === 'number') {
      branchIntent = { mode: 'edit', editLiveIndex: body.edit_live_index }
    }
  }

  // route.ts:368 — see the note above.
  if (!message && attachments.length > 0) message = 'Please analyse the attached file(s).'

  const said = splitConfirm(message)
  return { message: said.message, ...(said.shown ? { shown: said.shown } : {}), conversationId, attachments, clientMessages, noticeRef, branchIntent, talkStyle, depth, ...(turnFiles.length ? { files: turnFiles } : {}), ...(webMode ? { webMode } : {}), ...(mentions.length ? { mentions } : {}), ...(pageRecord(extras?.page) ? { pageRecord: true } : {}) }
}

/**
 * MS16 PHASE 4 — `onToken` is threaded in rather than bolted on. It reaches exactly ONE place: the
 * main tool-loop call inside `strategies/main.ts`. Every other lane returns fast and emits its
 * result as the stream's `done` event, so nothing had to be duplicated to get streaming.
 *
 * S1 PHASE 1 — `signal` is the request's abort signal, threaded all the way into the provider call
 * so that pressing Stop CANCELS generation rather than merely closing the browser's ear to it.
 */
async function _POST(
  req: Request,
  _routeCtx: unknown,
  { supabase, userId, businessId }: BusinessContext,
  onToken?: (t: string) => void,
  signal?: AbortSignal,
  onStage?: (stage: string, label?: string) => void,
) {
  // PARITY-FEAT-1 P2 — every turn runs in a privacy scope; the parse marks it private when the
  // thread is incognito, so memory, summaries and the AI-call log all see it (lib/aria/privacy).
  // PARITY-FEAT-1 P3 — a turn's attachments are saved to the owner's file library (private bucket
  // aria-files + aria_tenant_files), time-boxed, never failing the turn; a private chat's files get
  // the chat's purge date and stay out of the library list.
  const rawFiles: File[] = []
  let savedFileIds: string[] = []
  // PARITY-FEAT-1 P4 — the chat's goal: the thread's own, else the one a new chat was started in.
  const turnExtras: { goalId?: string | null; page?: unknown; memoryOff?: boolean } = {}
  let linkGoalId: string | null = null
  let markMemoryOff = false
  return runInTurnScope(() => runTurn(
    { req, bid: businessId, userId, supabase, onToken, signal, onStage },
    {
      registry: STRATEGIES,
      // The order below is route.ts's order. It is load-bearing in two places and both are
      // explained in pipeline/admission.ts: the per-user limit precedes the parse, and the
      // save-plan sentinel precedes the spend gates AND the classifiers.
      beforeParse: admitBeforeParse,                                     // route.ts:316
      parse: async (r: Request) => {                                     // route.ts:320–368
        const p = await parseTurnInput(r, rawFiles, turnExtras)
        // FEEDBACK-LEARN-1 P1 — the previous answer's 👎 (if any) is read beside the privacy read, in
        // parallel; it never fails the turn (feedback-learn.ts) and only a 👎 reaches a prompt.
        const [privacy, prevFeedback, memoryOff] = await Promise.all([
          threadPrivacy(businessId, p.conversationId),
          loadPreviousAnswerFeedback(businessId, p.conversationId),
          chatMemoryOff(businessId, p.conversationId),
        ])
        if (prevFeedback) setTurnFeedback(prevFeedback)
        if (privacy.incognito) markTurnPrivate()
        if (memoryOff || turnExtras.memoryOff) markTurnMemoryOff()
        // A chat that starts with memory off is marked once it exists, so the nightly pass skips it too.
        markMemoryOff = turnExtras.memoryOff === true && !privacy.incognito
        const goal = await loadTurnGoal(businessId, privacy.goalId ?? turnExtras.goalId ?? null)
        if (turnExtras.page) setTurnPage(await pageBlock(businessId, turnExtras.page))
        if (goal) {
          // GAPS-1 (E7) — the goal's own files, the passages this question needs.
          goal.files_block = await goalFilesBlock(businessId, goal.id, p.message)
          setTurnGoal(goal)
          // A thread not yet in a goal joins the one it was asked in (never a private chat).
          if (!privacy.goalId && !privacy.incognito) linkGoalId = goal.id
        }
        if (rawFiles.length > 0) {
          savedFileIds = await saveTurnAttachments(businessId, rawFiles, {
            userId,
            conversationId: p.conversationId,
            purgeAfter: privacy.incognito ? (privacy.purgeAfter ?? incognitoPurgeAfter(new Date(), MAX_INCOGNITO_DAYS)) : null,
          })
        }
        return p
      },
      afterParse: p => admitBadRequest(p.message, p.attachments.length), // route.ts:366
      // GAPS-1 (H4) — "remember that…" / "forget that…" run beside it: both are free and need no classifier.
      savePlanGate: async input => (await savePlanGate(input)) ?? (await memoryCommandGate(input)), // route.ts:372
      spendGates: admitSpend,                                            // route.ts:403–440
      onRecord: recordTurn,
      // PARITY-2A P1 — blocks + follow-ups stored with the answer, so a reopened thread keeps them.
      persistExtras: attachTurnExtras,
      // PARITY-FEAT-1 P1 — the stored answer's `ts`, added to the body as `message_ts` (thumbs key).
      stampAnswer: async (b, cid, started) => {
        // P3 — a new chat's files belong to the thread its first answer created.
        if (cid && savedFileIds.length > 0) await linkFilesToThread(b, savedFileIds, cid)
        // P4 — and the thread joins the goal it was asked in.
        if (cid && linkGoalId) await linkThreadToGoal(b, cid, linkGoalId)
        if (cid && markMemoryOff) {
          const m = await markChat(b, cid, { memoryOff: true }).catch((e: Error) => ({ ok: false as const, reason: e.message }))
          if (!m.ok) console.error('[aria/ask] memory-off mark not saved (sent again with the next question):', m.reason)
        }
        return readAnswerStamp(b, cid, started)
      },
      // BRAIN-3 P2 — the rows behind this turn's figures. waitUntil: never delays or fails the answer;
      // persistTurnLedger never throws and logs every failure. businessId is withBusinessContext's.
      persistEvidence: (bid, conversationId, ledger) => { waitUntil(persistTurnLedger(ledger, bid, conversationId)) },
    },
  ))
}

/**
 * MS16 PHASE 4 — SSE when the client asks for it, unchanged JSON when it doesn't.
 *
 * The stream carries three event types: `stage` (what Aria is doing — the avatar column's live
 * status line reads these), `token` (real deltas), and `done` (the full JSON payload the
 * non-streaming client already understands, so blocks, downloads, actions and provenance arrive
 * exactly as before). A client that cannot stream loses nothing.
 *
 * ⚠️ IT WRAPS THE SAME SPINE. `_POST` *is* `runTurn()` now, so the streaming path and the JSON path
 * are the same six stages and the same single `render()`. The `Response` below carries a
 * `ReadableStream`; it is the stream's envelope, not an early exit, and it is the reason the
 * one-exit rule targets `NextResponse` specifically.
 */
function wantsStream(req: Request): boolean {
  return (req.headers.get('accept') ?? '').includes('text/event-stream')
}

const _STREAMING_POST = async (req: Request, routeCtx: unknown, biz: BusinessContext): Promise<Response> => {
  if (!wantsStream(req)) return _POST(req, routeCtx, biz)

  const encoder = new TextEncoder()
  const line = (o: unknown) => encoder.encode(`data: ${JSON.stringify(o)}\n\n`)
  const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>()
  const writer = writable.getWriter()

  void (async () => {
    try {
      await writer.write(line({ type: 'stage', stage: 'thinking' }))
      const res = await _POST(req, routeCtx, biz, (t: string) => {
        void writer.write(line({ type: 'token', text: t }))
      }, req.signal, (stage: string, label?: string) => {
        // ASK-LATENCY-1 item 3 — ADDITIVE: same `stage` event type; `label` is a new optional field.
        // Cached clients read `type` and ignore the rest (ask-sse.ts), and every frame resets their
        // stall watchdog, which a token-less council turn used to run within seconds of tripping.
        void writer.write(line(label ? { type: 'stage', stage, label } : { type: 'stage', stage }))
      })
      const payload = await res.json().catch(() => ({ error: 'unreadable response' }))
      await writer.write(line({ type: 'done', payload }))
    } catch (e) {
      // A failure mid-stream must still tell the client something true.
      await writer.write(line({ type: 'error', message: (e as Error).message })).catch(() => {})
    } finally {
      await writer.close().catch(() => {})
    }
  })()

  return new Response(readable, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  })
}

export const POST = withBusinessContext('aria/ask', _STREAMING_POST)
