/**
 * M17 · BRAIN-1 PHASE 2 — THE SPINE. Six stages, every turn, no way round any of them.
 *
 *     understand → decide → ground → act → verify → render
 *
 * ⚠️ TWO CORRECTIONS TO THE SPRINT DOCUMENT, BOTH FORCED BY THE CODE.
 *
 * **1 · `ground` and `decide` are the other way round.** The sprint's diagram reads
 * `understand → ground → decide`, but its own phase-2 text says `ground()` "builds whatever context
 * each lane builds today, **keyed by strategy**". Grounding keyed by strategy cannot run before the
 * strategy is known; the two sentences cannot both be obeyed. Measured, every lane condition in
 * `_POST` is a boolean over `intent`, `ariaIntent`, the features and the conversation id — so
 * `decide()` is a pure function and can run first, which is the reading that makes the rest true.
 *
 * **This is the one place M17's structure is honest-but-not-yet-the-goal, and it is worth being
 * plain about**: grounding still depends on the lane, which is flaw 2 of the logic read — "the
 * decision is made before grounding exists". **M18 is the sprint that inverts it**: once a lean
 * envelope is loaded unconditionally, `ground()` stops needing the strategy and moves back in
 * front. Doing it here would be a behaviour change, and a structural sprint that also changes
 * behaviour cannot prove it changed nothing.
 *
 * **2 · `decide()` returns an ORDERED LIST of candidates, not one name.** Five lanes *fall through
 * on failure* today — `inventory_agent` (catch → "fall through to main tool loop"), `multi_domain`
 * (catch → "fall back"), `deliverable` (catch → "fall back to text"), `background_task` (catch →
 * "falling through"), and `council` (catch → "falling back to single-model"). Two more decline
 * without failing: `pending_action` only applies when a pending row exists AND `isConfirmation()`,
 * and `inventory_agent` only when `handleInventoryQuestion()` reports `handled`. A single chosen
 * name cannot express that, and flattening it would change behaviour on every one of those paths.
 * So `act()` walks the candidates in source order until one produces a result — which is exactly
 * what the waterfall does today, with the fall-through made explicit instead of implied by where a
 * `try` block happens to end.
 *
 * ⚠️ WHAT IS NOT HERE, ON PURPOSE: `verify()` is a pass-through stamping `{ ran: false }` (M18),
 * the constitution is not moved onto the council lane, no anchors are added to any turn, and not
 * one of the 25 regexes is deleted or reworded (M19).
 */
import { oneMindOn } from '@/lib/aria/mind'
import type { SupabaseClient } from '@supabase/supabase-js'
import { classifyIntent, detectOutputFormat } from '@/lib/aria/ask/intent'
import { classifyAriaIntent } from '@/lib/aria/ask/aria-intent'
import { isConfirmation } from '@/lib/aria/ask/action-planner'
import { isDietarySafetyQuestion } from '@/lib/aria/verifier'
import { SETUP_OVERVIEW_RE, setupStepAsked } from '@/lib/aria/ask/strategies/answer-council'
import { classifyInventoryIntent } from '@/lib/inventory/owner-agent'
import { classifyDeliverableKind } from '@/lib/aria/deliverables'
import { detectArtifactRequest } from '@/lib/artifacts/kinds'
import { detectWorkshop } from '@/lib/artifacts/workshop/intent'
import { detectDecisionTool, looksLikeToolChange } from '@/lib/artifacts/mini-app/decision-route'
import { isSkillInvocation } from '@/lib/aria/skills/invoke'
import { parseScheduleRequest } from '@/lib/aria/proactive/schedule'
import { parseWatchRequest } from '@/lib/aria/watchers/parse'
import { parseRoleRequest } from '@/lib/aria/agents/roles'
import type { NoticeRef } from '@/lib/aria/notice-context'
import type { TalkStyle } from '@/lib/aria/talk-style'
import type { AnswerDepth } from '@/lib/aria/answer-depth'
import { extractFeatures, firedFeatures, STRATEGIC_QUESTION_RE, MULTI_DOMAIN_TRIGGERS } from './features'
import { render } from './render'
import { ANCHOR_PLAN, emptyAnchorSet, loadAnchorSet } from './anchors'
import { verifyAnswer } from './verify'
import { randomUUID } from 'node:crypto'
import { TurnLedger } from '@/lib/aria/evidence/ledger'
import { buildTurnEvidence, withEvidence } from '@/lib/aria/evidence/turn-evidence'
import {
  makeTurnResult,
  withVerification,
  type FeatureName,
  type LaneName,
  type Strategy,
  type TurnAnchorSet,
  type TurnGrounding,
  type TurnRecord,
  type TurnResult,
  type Understanding,
  type VerifiedResult,
} from './types'

/* ────────────────────────────────────────────────────────────────────────────────────────────────
 * THE TURN
 * ──────────────────────────────────────────────────────────────────────────────────────────────── */

/** Everything `_POST` has after parsing the request, and nothing it derives afterwards. */
export interface TurnInput {
  /** S5-2 — an Approve press: a print of the card it was pressed on. */
  readonly shown?: string
  readonly req: Request
  readonly bid: string
  readonly userId: string
  readonly supabase: SupabaseClient
  readonly message: string
  readonly conversationId: string | null
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  readonly attachments: any[]
  readonly clientMessages: Array<{ role: 'user' | 'assistant'; content: string }>
  readonly noticeRef: NoticeRef | null
  readonly branchIntent: { mode: 'append' | 'regenerate' | 'edit'; editLiveIndex?: number }
  /** PARITY-2A P4 — the owner's chosen answer length. Absent/'normal' changes nothing. */
  readonly talkStyle?: TalkStyle
  /** PARITY-2A P5 — Quick (absent) changes nothing; Think opens the council and the thinking path. */
  readonly depth?: AnswerDepth
  /**
   * PARITY-RESEARCH P2 — the owner's "Search the web" switch. Absent/false changes nothing. True sends
   * the turn to the main tool loop (the council has no web tools) and tells it to search first.
   */
  readonly webMode?: boolean
  /**
   * PARITY-10 P3 — records the owner @-mentioned in the composer: `{ type, id }` only, re-read server-side
   * by id AND business id (src/lib/aria/mentions.ts). Absent/empty changes nothing.
   */
  readonly mentions?: readonly import('@/lib/aria/mentions').MentionRef[]
  /** GAPS-1 — a record is open on the page the question came from (its facts are in the turn scope). */
  readonly pageRecord?: boolean
  /** FILES-1 — the attached files themselves, for the any-file maker and reader. `unread` = Aria has no parser for it. */
  readonly files?: readonly { file: File; unread: boolean }[]
  readonly onToken?: (t: string) => void
  /** ASK-LATENCY-1 item 3 — a progress step for a streaming client (`stage` frame, optional label). */
  readonly onStage?: (stage: string, label?: string) => void
  readonly signal?: AbortSignal
}

/** What a strategy is handed. Phase 3 moves each lane's body behind this. */
export interface StrategyContext {
  readonly input: TurnInput
  readonly understanding: Understanding
  readonly grounding: TurnGrounding
  readonly strategy: Strategy
  /**
   * BRAIN-3 P2 — the turn's evidence ledger. A figure-bearing lane records each tool/query result it
   * showed the model (`ledger.record(...)`); the spine maps the answer's figures to these after verify.
   * Optional so lanes and tests that predate it compile and behave exactly as before.
   */
  readonly ledger?: TurnLedger
}

/**
 * A lane. Returns a `TurnResult`, or **null to decline** — which is how the seven fall-through lanes
 * keep behaving as they do today. Never an HTTP response: `scripts/ask-one-exit-guard.ts` fails the
 * push on one.
 */
export type StrategyFn = (c: StrategyContext) => Promise<TurnResult | null>

export type StrategyRegistry = Readonly<Partial<Record<LaneName, StrategyFn>>>

/* ────────────────────────────────────────────────────────────────────────────────────────────────
 * STAGE 1 — UNDERSTAND
 * ──────────────────────────────────────────────────────────────────────────────────────────────── */

/**
 * The same two classifiers `_POST` runs at line 441, in the same `Promise.all`, with the same
 * arguments — and the 25 regex features, moved out of the middle of the function.
 *
 * ⚠️ BOTH CLASSIFIERS STILL RUN AND NOTHING RECONCILES THEM. That is the point of M17 being
 * structural: `intent.type` and `ariaIntent.intent_type` have different vocabularies and the lane
 * conditions OR them together, so a turn takes the general lane if *either* says so. Two classifiers
 * with an OR is strictly less accurate than one, because every false positive from either fires.
 * **M19 replaces the pair.** Here they are carried side by side, unchanged, so the replacement can
 * be measured against 30 days of real messages rather than argued about.
 */
export async function understand(input: TurnInput): Promise<Understanding> {
  const { message, bid } = input
  const [intent, ariaIntent] = await Promise.all([
    classifyIntent(message, undefined, bid),
    classifyAriaIntent(message, bid),
  ])
  const hasImages = input.attachments.some(a => a?.kind === 'image')
  const features = extractFeatures({
    message,
    intent,
    ariaIntent,
    conversationId: input.conversationId,
    clientMessageCount: input.clientMessages.length,
    attachmentCount: input.attachments.length,
    hasImages,
  })
  return {
    message,
    intent,
    ariaIntent,
    outputFmt: detectOutputFormat(message),
    features,
    firedFeatures: firedFeatures(features),
    hasAttachments: input.attachments.length > 0,
    hasImages,
    hasConversation: !!input.conversationId || input.clientMessages.length > 0,
  }
}

/* ────────────────────────────────────────────────────────────────────────────────────────────────
 * STAGE 3 — DECIDE  (runs before ground; see the header)
 * ──────────────────────────────────────────────────────────────────────────────────────────────── */

function candidate(name: LaneName, reason: string, fired: readonly FeatureName[]): Strategy {
  return { name, reason, firedFeatures: fired }
}

/**
 * ASK-LOOK-1 — the classifier calls any statement without a question "smalltalk", so "I've confirmed Sip's holiday
 * trading hours", said inside a chat about those hours, went to the lane that loads no records and got "I cannot see
 * your business records". Only a real pleasantry takes that lane now; anything else is answered with the records.
 */
const PLEASANTRY_RE = /^\s*(hi+|hey+|hello|hiya|yo|g['’]?day|morning|thanks?|thank you|thx|ta|cheers|ok(ay)?|cool|great|nice|awesome|perfect|lovely|good (morning|afternoon|evening|night|job|one|stuff|work)|bye|see (you|ya)|goodnight|lol|haha+|no worries|all good|how are (you|things)|how['’]?s it going|are you (there|ok)|you there|who are you|what are you|love (it|this)|you['’]?re (great|awesome|the best|amazing|funny))\b/i
const OWNER_FACT_RE = /\b(my|our|we|we['’]?ve|i['’]?ve|i['’]?m|i (have|just|need|want|changed|updated|confirmed)|shop|store|caf[eé]|staff|stock|sales|customers?|hours|orders?|prices?)\b/i
export function isPleasantry(message: string): boolean {
  const m = message.trim()
  return m.length <= 80 && PLEASANTRY_RE.test(m) && !OWNER_FACT_RE.test(m)
}

const COMPARE_RE = /\b(compar(e|es|ed|ing)|vs\.?|versus|against|up or down|better or worse)\b[^?]*\b(average|usual|normal|yesterday|last (week|month|year|night|\w+day|christmas)|(week|month|year) before)\b/i
const WANTS_ADVICE_RE = /\b(should|recommend|best|strateg\w*|improve|why|how can|what would|advice|suggest\w*|analy[sz]e|forecast|plan|opportunit\w*|risks?|growth|optimi[sz]e|competitors?|industry|market|other (shops|stores|caf[eé]s))\b/i
export function isFigureComparison(message: string): boolean {
  return COMPARE_RE.test(message) && !WANTS_ADVICE_RE.test(message)
}

/**
 * ASK-QUALITY-2 P3 — BUSINESS INTENT, READ FROM THE WORDS. The classifiers call "Tidy up before the
 * weekend" (M17B; answered once with advice to make his bed) and "How do I start using Aria?" 'general',
 * and the general lane has no business context. Three shapes, each needing a business anchor so a real
 * general question ("What is the capital of France?", "How do I boil an egg?") matches none:
 *   1. a chore verb + a trading moment ("tidy up before the weekend", "prep for the lunch rush")
 *   2. the owner's own business noun ("my staff", "our menu", "the till")
 *   3. Aria / the app + using it ("start using Aria", "how does Aria work")
 * Biased on purpose: a general question misread as business costs a richer answer; a business
 * question misread as general costs a context-free one.
 */
export const BUSINESS_INTENT_RE = new RegExp([
  String.raw`\b(tidy|clean|clear|sort|organi[sz]e|prep|prepare|get ready|ready|restock|stock up|set ?up|wrap)(\s+(up|out|down))?\b[^.?!]{0,40}\b(before|ahead of|for)\b[^.?!]{0,20}\b(the\s+)?(weekend|tomorrow|tonight|today|monday|tuesday|wednesday|thursday|friday|saturday|sunday|rush|service|shift|close|closing|open|opening|trade|trading|christmas|boxing day|new year|easter|long weekend|holidays?|public holiday|lunch|breakfast|dinner|brunch)\b`,
  String.raw`\b(my|our)\s+(shop|store|caf[eé]|venue|restaurant|bar|business|staff|team|roster|stock|inventory|menu|customers?|sales|takings|till|pos|suppliers?|products?|regulars|kitchen|floor|counter|shelves|stockroom|back ?room)\b`,
  String.raw`\bthe\s+(shop|store|caf[eé]|venue|till|roster|stockroom|back ?room)\b`,
  String.raw`\b(start|begin|get started|use|using|set ?up|learn)\b[^.?!]{0,30}\b(aria|this app|the app)\b`,
  String.raw`\b(aria|this app)\b[^.?!]{0,20}\b(work|works|help me|do for me)\b`,
  // ASK-QUALITY-2 P7 — a how-to question about something the business runs ("How do I change a price?").
  String.raw`^\s*(how\s+(do|can|should)\s+(i|we)|how\s+to|can\s+(i|we)|where\s+(do|can)\s+(i|we))\b[^?]{0,60}\b(products?|stock|inventory|staff|roster|prices?|promotions?|promos?|discounts?|customers?|loyalty|menu|categor(y|ies)|suppliers?|invoices?|bookings?|reports?|pos|till|orders?|refunds?|gift cards?|timesheets?)\b`,
  // BRAIN-2B P5 — the bench's owner questions the classifiers call 'general'/'smalltalk', each anchored
  // to THIS business (controls "What is GST in Australia?", "Will it rain tomorrow?", "Tell me a joke"
  // match none):
  //   the owner's own money/compliance ("my BAS", "my super", "our wages")
  String.raw`\b(my|our)\s+(bas|gst|super|tax|wages|payroll|award|margins?|profit|numbers|figures|takings|rates?)\b`,
  //   MS-MONEY — what the business made ("how much did I make today", "are we making money")
  String.raw`\b(did|have|are|am)\s+(i|we)\s+(make|made|making)\b[^?.!]{0,20}\b(today|yesterday|this week|last week|so far|money|a profit|a loss)\b|\bsafe to spend\b|\bhow long (will|does|can) (my|our|the) cash\b`,
  //   the venue's own hours ("are we open", "what time do we close")
  String.raw`\b(we|i)\s+(open|opening|closed|close|closing|trading)\b`,
  //   holidays and countdowns that depend on the venue's state and clock
  String.raw`\bpublic holidays?\b|\b(days|long|weeks)\b[^?.!]{0,20}\b(until|till|til|to)\b[^?.!]{0,20}\b(christmas|boxing day|new year|easter|eofy|end of (the )?financial year)\b`,
  //   a scam aimed at the business
  String.raw`\bscam\b[^?.!]{0,40}\b(email|invoice|call|text|sms|supplier|ato|bank)\b|\b(email|invoice|call|text|sms|supplier|ato|bank)\b[^?.!]{0,40}\b(scam|legit|genuine|phishing)\b`,
  //   the Australian "how we going?" about the business
  String.raw`^\s*how('?s| is| are)?\s+(we|things|biz|business|trade|trading)\s+(going|goin|travelling|tracking)\b|^\s*(the\s+)?numbers\s*\??\s*$`,
  // PARITY-10 P5 (found by PARITY-9) — two owner questions the classifiers call 'general', which then got a
  // context-free answer. Each is anchored to a trading PERIOD or the owner's own CUSTOMERS, so "How did the
  // 1966 World Cup go?", "How was your week?" and "Have you been back to Paris?" match none.
  //   a period-against-period question ("How did last week go compared with the week before?")
  String.raw`^\s*how\s+(did|was|were|has|have)\s+(last|this|yesterday|today|the\s+last|the\s+past)\b[^?.!]{0,30}\b(week|weekend|fortnight|month|quarter|year|day|days|weeks|months)\b[^?.!]{0,20}\b(go|gone|going|compare|compared|stack up|look)\b`,
  String.raw`\b(compared?|vs\.?|versus|against)\s+(with\s+|to\s+)?(the\s+)?(week|weekend|fortnight|month|quarter|year|day)\s+(before|prior|earlier)\b|\b(last|this)\s+(week|weekend|month|quarter|year)\s+(vs\.?|versus|compared\s+(with|to)|against)\s+(last|this|the)\b`,
  //   the owner's own customers by their habits ("my regular customers", "regulars who haven't been back")
  String.raw`\b(my|our)\s+(regular|loyal|best|top|repeat|usual|lapsed|biggest|new)\s+(customers?|guests?|clients?|members?|shoppers?)\b`,
  String.raw`\b(customers?|regulars?|guests?|members?)\b[^?.!]{0,40}\b(haven'?t|have\s+not|hasn'?t|has\s+not|stopped|not)\s+(been\s+)?(back|returned|visited|come\s+back|coming(\s+back|\s+in)?|in\s+lately)\b`,
].join('|'), 'i')

/**
 * REPRODUCES `_POST`'s LANE SELECTION EXACTLY, IN THE SAME ORDER.
 *
 * Read this against route.ts top to bottom: every entry is the same condition at the same point in
 * the waterfall. The admission gates (rate limits, cost guard, ceiling) are not here because they
 * are decided by live state rather than by the message — `runTurn` runs them as stage 0 and their
 * results still pass through `verify()` and `render()`, so they are lanes, not exceptions.
 *
 * ⚠️ THE ORDER IS THE BEHAVIOUR. Moving an entry up or down this list changes which lane answers a
 * message, which is the single most dangerous edit anyone can make in this file.
 */
export function decide(u: Understanding, input: TurnInput): Strategy[] {
  const f = u.features
  const fired = u.firedFeatures
  const out: Strategy[] = []

  // ⚠️ `save_plan` IS NOT OFFERED HERE. route.ts:372 puts it BEFORE the classifiers and before the
  // spend gates, so it runs as `RunTurnOptions.savePlanGate` — see the note there. Deciding it needs
  // a string compare, not an `Understanding`, and offering it here would mean a UI sentinel paid for
  // two classifier calls and could be refused by a budget it never spends.
  // `features.isSavePlan` still exists and still fires; nothing reads it at this point.

  // route.ts:457 — `convPending?.pending_action && isConfirmation(message)`. The message half is a
  // pure function and is tested here; the DB half needs a read, so the lane DECLINES when no
  // pending row exists. Splitting it this way is what keeps the lane off every turn that merely
  // has a conversation id.
  if (input.conversationId && isConfirmation(u.message)) {
    out.push(candidate('pending_action', 'conversationId && isConfirmation()', fired))
  }

  // PARITY-10 P1 — `/bas`, `/order`, `/roster`, `/menu`, `/close`, `/reviews`: a job skill's code runner.
  // Offered right after a pending confirmation, before anything that could answer the request with
  // prose. Pure (a regex on the message); the lane DECLINES a slash it does not know, so an owner's
  // taught skill or an unknown `/word` falls through to the lanes below exactly as before.
  if (isSkillInvocation(u.message)) out.push(candidate('skill', 'SKILL_SLASH', fired))

  // BRAIN-8 — "make me a menu / a deck / a letter / a PDF report": the ARTIFACT MAKER, which runs inside
  // the existing `deliverable` lane (same lane identity, so the anchor plan, turn record and registry are
  // unchanged). Offered right after a pending confirmation so the planner, inventory agent and general
  // lane cannot answer a request to MAKE something with prose. detectArtifactRequest() is pure and strict
  // (imperative lead + a named document noun; how-to questions, spreadsheet exports and the legacy
  // dashboard/ranking views are excluded — see src/lib/artifacts/kinds.ts). The lane falls through to its
  // legacy behaviour, then declines, if the artifact cannot be started.
  const templateAsk = detectArtifactRequest(u.message)
  // FILES-1 — any other file or design, a conversion, or a file Aria has no reader for. Ahead of every lane that
  // could only describe it. An allergy question about a file keeps main's guard.
  const attached = input.files ?? []
  const workshop = detectWorkshop(u.message, !!templateAsk, attached.map(f => f.file.name))
  const artifactAsk = workshop ? null : templateAsk
  if (workshop) out.push(candidate('deliverable', 'WORKSHOP=' + workshop.reason, fired))
  else if (attached.some(f => f.unread) && !isDietarySafetyQuestion(u.message)) out.push(candidate('deliverable', 'OPEN_FILE', fired))
  // SIM-1 — a decision that turns on numbers ("is it worth opening Sundays?") is answered with an interactive
  // tool, made in the same lane. Pure and strict (decision-route.ts); words stay the default. Not offered when
  // the owner chose another way of answering (Think, web search, an @-mention, an attachment) or asked for a file.
  const plainAsk = input.webMode !== true && input.depth !== 'think' && !(input.mentions?.length) && !u.hasAttachments
  // MIND-1 — "should I…?" is thought through in words; a calculator is made when the owner asks for one (the mind
  // offers it when the amounts are worth playing with). It used to be the fixed form for every such question.
  const asksForTool = /\b(calculator|tool|simulator|model|slider|planner)\b/i.test(u.message)
  const decision = plainAsk && !workshop && (asksForTool || !oneMindOn()) ? detectDecisionTool(u.message) : null
  if (artifactAsk && !(decision === 'tool' && (artifactAsk.layout === 'tool_app' || artifactAsk.layout === 'mini_app'))) out.push(candidate('deliverable', 'ARTIFACT_REQUEST=' + artifactAsk.reason, fired))
  // "add a weekend penalty rate" right after a tool: the lane declines unless Aria's last reply WAS one.
  if (!artifactAsk && !workshop && input.conversationId && plainAsk && looksLikeToolChange(u.message, f.planTrigger)) out.push(candidate('deliverable', 'TOOL_CHANGE', fired))

  // PARITY-12 P2 — "/schedule": "every Monday 7am send me takings vs last week" is a STANDING JOB, not a
  // question to answer now. Offered to the existing background_task lane (same lane identity — no new lane
  // name, no registry change), which creates the schedule and says so. parseScheduleRequest() is pure and
  // strict: it needs a cadence AND a doing-word, refuses questions and unsupported cadences ("fortnightly").
  // OTHER-AI-45 P4 — "hire a closer" / "set up a buyer agent": a NAMED ROLE (a job skill on a standing schedule),
  // made by the same lane. Checked first so "set up a closer agent every night at 10pm" is a role, not a bare job.
  if (!artifactAsk && parseRoleRequest(u.message)) out.push(candidate('background_task', 'ROLE_REQUEST', fired))
  else if (!artifactAsk && parseScheduleRequest(u.message)) out.push(candidate('background_task', 'SCHEDULE_REQUEST', fired))
  // OTHER-AI-45 P2 — "when oat milk drops below par, tell me": a WATCHER on the ledger, made by the same lane.
  else if (!artifactAsk && parseWatchRequest(u.message)) out.push(candidate('background_task', 'WATCH_REQUEST', fired))

  // SIM-1 — after a standing job or a watcher (they carry a cadence), before anything that would act on it.
  if (decision && !out.some(c => c.name === 'background_task' || c.reason.startsWith('ARTIFACT_REQUEST'))) out.push(candidate('deliverable', 'DECISION_TOOL=' + decision, fired))

  // route.ts:618
  if (f.isAgentCompose) out.push(candidate('agent_composer', 'AGENT_COMPOSE_RE', fired))

  // route.ts:679
  if (f.planTrigger) out.push(candidate('action_planner', 'planTrigger', fired))

  // route.ts:743 — `classifyInventoryIntent(message) !== 'none'`. Pure and synchronous, so it is
  // called HERE rather than the lane being offered every turn. The lane still DECLINES when
  // handleInventoryQuestion() reports handled:false, and falls through on a thrown error.
  // MIND-1 — with one mind on, a stock QUESTION is thought about by the main lane, which has the same reads as
  // tools; the fixed inventory replies answered every one the same way. Approving an order keeps this lane.
  const mind = oneMindOn()
  const invIntent = classifyInventoryIntent(u.message)
  if (invIntent !== 'none' && (!mind || invIntent === 'approve_po')) {
    out.push(candidate('inventory_agent', 'classifyInventoryIntent=' + invIntent, fired))
  }

  // route.ts:798 — NAV_FASTPATH is env-gated OFF in production. The gate is a ROUTING decision, so
  // it lives here rather than in feature extraction; with the flag unset this never runs, exactly
  // as today.
  if (process.env.NAV_FASTPATH === '1' && f.isNavQuestion) {
    out.push(candidate('nav_fastpath', 'NAV_FASTPATH=1 && NAV_PATTERN', fired))
  }

  // ASK-SETUP-ROUTE — "What should I set up first?" is Aria's OWN setup chip (chip-text.ts), yet the
  // intent classifier calls it 'general', so the general lane answered it with no business context
  // and asked the owner "what's your situation?" (seen live 20 Dec). An overview/setup question is
  // about THIS business: it skips the general lane and is offered to the council lane, whose setup
  // coach answers it from the lifecycle for $0 (and which runs the normal council otherwise).
  const setupOverview = SETUP_OVERVIEW_RE.test(u.message)
  // ASK-QUALITY-2 P3 — the same approach, one step wider: a message about running THIS business (a
  // chore before a trading moment, the owner's own shop/staff/stock, or using Aria itself) also skips
  // the context-free lane even when a classifier says 'general'. It is NOT sent to the council — it
  // falls through to whichever lane the rest of decide() picks (normally `main`, with full context and
  // tools). Real general-knowledge questions match none of it and keep the general lane.
  const businessIntent = BUSINESS_INTENT_RE.test(u.message)
  // ASK-QUALITY-2 P7 — "How do I add my products?" (Aria's own setup chip): offered to the council
  // lane, whose setup-step branch answers it with the step's real page for a setup-stage business and
  // DECLINES to main otherwise. Never the general lane; never the planner (features.ts HOW_TO).
  const setupStep = setupStepAsked(u.message)

  // BRAIN-2B P5 — an allergen / dietary-SAFETY question never takes the general lane: that lane has no
  // allergen guard, so "Is the brownie gluten free?" classified 'general' was answered by the model,
  // unchecked (RULE 6 ALLERGEN HARD RULE). It falls through to `main`, whose guard refuses it.
  const dietarySafety = isDietarySafetyQuestion(u.message)

  // PARITY-10 P3 — a question that @-mentions a record is about THIS business by definition, and only the
  // main lane is handed the mentioned records (strategies/main.ts) — so it skips the general lane and the
  // council, and is answered by main with the records and the tools.
  const hasMentions = (input.mentions?.length ?? 0) > 0
  // ASK-SMART-1 (22 Dec, founder's phone: tapping the welcome card "Optimise Inventory System Configuration"
  // got "I don't have access to your business records") — a turn opened from one of Aria's own notices is
  // about THIS business by definition: it carries the notice's row. It never takes the context-free lane.
  const fromNotice = !!input.noticeRef
  // GAPS-1 (L4) — "is this one worth it?" asked with an invoice, sale or CRM customer open is about that record.
  const onRecord = !!input.pageRecord

  // route.ts:824 — THE GENERAL LANE. Runs before any business context exists (M12).
  // MIND-1 — it cannot see the business, so a misread question here came back "I cannot see your business
  // records". With one mind on it keeps only a plain hello or thanks.
  if ((!mind || isPleasantry(u.message)) && !f.isCoreferentialFollowup && !setupOverview && !businessIntent && !setupStep && !dietarySafety && !hasMentions && !fromNotice && !onRecord
      && (u.intent.type === 'general' || u.ariaIntent.intent_type === 'general' || (u.ariaIntent.intent_type === 'smalltalk' && isPleasantry(u.message)))) {
    out.push(candidate(
      'general',
      u.intent.type === 'general' ? 'classifyIntent=general'
        : u.ariaIntent.intent_type === 'general' ? 'classifyAriaIntent=general'
        : 'classifyAriaIntent=smalltalk',
      fired,
    ))
  }

  // route.ts:930 — falls through on error.
  if (f.isMultiDomain && !mind) out.push(candidate('multi_domain', 'MULTI_DOMAIN_TRIGGERS', fired))

  // route.ts:964 — `deliverableKind && !isMultiDomain && ariaIntent==='artifact_request' &&
  // !SPREADSHEET_RE`. classifyDeliverableKind() is pure, so the full condition is evaluated here.
  // The lane falls through to text on a generation error.
  const deliverableKind = classifyDeliverableKind(u.message)
  if (!artifactAsk && deliverableKind && !f.isMultiDomain && u.ariaIntent.intent_type === 'artifact_request' && !f.isSpreadsheetRequest) {
    out.push(candidate('deliverable', 'classifyDeliverableKind=' + deliverableKind + ' && ariaIntent=artifact_request', fired))
  }

  // route.ts:1009 — falls through on error.
  if (f.isBackgroundTask) out.push(candidate('background_task', 'complex && BACKGROUND_TRIGGERS', fired))

  // route.ts:1091 — THE COUNCIL GATE. Falls through to the main loop when the council fails or
  // returns no briefing.
  // PARITY-2A P5 — "Think it through" OPENS this existing gate to any business question that is not a
  // plain lookup or a keep-it-brief question. Quick (and every client that sends nothing) leaves the
  // gate exactly as it was.
  const thinkCouncil = input.depth === 'think' && u.intent.type === 'question'
  // MIND-1 — with one mind on, Quick never opens the four advisers: only "Think it through" does, plus the $0
  // setup coach, which declines to main once the business is trading (answer-council.ts).
  // PARITY-RESEARCH P2 — "Search the web" on: the council has no web tools, so a web-mode turn skips
  // it and is answered by the main tool loop, which searches. Off (every existing client) → unchanged.
  // ASK-LOOK-1 — "How does today compare to my average?" took 52 s and four advisors because it contains
  // "compare". Putting two of the owner's own figures side by side is a lookup: the main lane reads them with
  // its tools. Asking what to DO about it, or "Think it through", still opens the council.
  if (input.webMode === true || hasMentions || onRecord || (isFigureComparison(u.message) && !thinkCouncil && !setupStep && !setupOverview)) {
    // no council candidate; fall through to the remaining lanes (PARITY-10 P3: nor for an @-mention)
  } else if (setupStep && !setupOverview) {
    out.push(candidate('council', 'SETUP_STEP_HOWTO=' + setupStep, fired))
  } else if (setupOverview || (!f.isBrevityQuestion && !f.isDataLookup && (((f.isStrategicQuestion || u.ariaIntent.intent_type === 'analytical') && !mind) || thinkCouncil))) {
    out.push(candidate(
      'council',
      setupOverview ? 'SETUP_OVERVIEW_RE' : f.isStrategicQuestion ? 'isStrategicQuestion' : u.ariaIntent.intent_type === 'analytical' ? 'ariaIntent=analytical' : 'depth=think',
      fired,
    ))
  }

  // ⚠️ `image`, `stopped` and `total_outage` ARE NOT CANDIDATES. They are SUB-EXITS OF `main`, and
  // getting this wrong would have been a silent behaviour change of exactly the kind this sprint
  // exists to avoid making.
  //
  // The image fast-path is at route.ts:2362 — AFTER `buildAskAriaContext()` at 1517, which is 19 DB
  // queries. It never reads `ctx` (checked: zero references between 2358 and 2392), so offering it
  // as a candidate ahead of `main` would render a byte-identical body while skipping those 19
  // queries. Phase 6 compares rendered JSON and would have called that "no diff". It is still a
  // change, and "behaviour identical" is this sprint's whole standard.
  //
  // `stopped` (2470, the owner pressed Stop) and `total_outage` (2536, every provider down) are
  // unambiguously inside the main lane's flow for the same reason. All three are reachable only
  // once `main` is running, so `main` returns a TurnResult whose `lane` names whichever exit it
  // actually took.

  // route.ts:2746 — the main tool loop. ALWAYS LAST, AND ALWAYS PRESENT: it is the only lane that
  // never declines, which is what makes the waterfall total.
  out.push(candidate('main', 'no earlier lane claimed the turn', fired))
  return out
}

/* ────────────────────────────────────────────────────────────────────────────────────────────────
 * STAGE 2 — GROUND
 * ──────────────────────────────────────────────────────────────────────────────────────────────── */

/**
 * WHAT THIS LANE LOADS BEFORE IT ANSWERS.
 *
 * ⚠️ M18 PHASE 1 — THIS FUNCTION HAD AN EMPTY BODY AND THAT WAS THE WHOLE DEFECT.
 *
 * M17 built the stage and nothing could get past it, which was its job. What it returned was
 * `{ kind: 'council', bizCtx: '', augCtx: '', anchors: [], provenance: null }` and
 * `{ kind: 'full', ctx: undefined as never }` — every field present, every field empty, on every
 * turn, for seven weeks. A stage that runs unconditionally and returns nothing is the repo's #1
 * failure pattern wearing the spine's clothes.
 *
 * It now returns a REAL ANCHOR SET: the lean ground-truth figures the answer will be checked
 * against, with a per-query record of which ran, which returned rows and which returned none, and
 * for a lane with nothing to ground, an EMPTY-BUT-PRESENT set carrying the reason. See
 * `./anchors.ts` for why that set is lean rather than the council's own eighteen queries, and
 * `ANCHOR_PLAN` for the lane-by-lane decision, which the compiler keeps total.
 *
 * ⚠️ `kind` IS UNCHANGED, DELIBERATELY. It still means "what business CONTEXT this lane loads" —
 * `none` / `council` / `full` — and `'none'` still accurately describes the general lane, which
 * loads no business context at all. The anchor set is a SEPARATE axis, so `kind: 'none'` with a
 * loaded anchor set is coherent, the turn record's `groundingKind` distribution stays comparable
 * with M17B's, and phase 5's replay can diff it like-for-like. M17's forecast that `'none'` would
 * disappear here would have cost that comparison for no behavioural gain.
 *
 * ⚠️ STILL NOT HOISTED: `getBusinessContext()` and `buildAskAriaContext()` stay inside their lanes.
 * Both sit in a `try` whose `catch` falls back, and moving them in front of the lane changes what
 * happens when they throw. The brief is explicit — do not re-order the stages, do not re-architect
 * reachability. The diff is this function's body and its type.
 */
export async function ground(
  input: TurnInput,
  _u: Understanding,
  strategy: Strategy,
  /**
   * ⚠️ ONE LOAD PER TURN, NOT ONE PER CANDIDATE. `act()` passes a memoised loader because five lanes
   * decline and fall through; without it a council turn that falls through to `main` would run the
   * ground-truth queries twice, on exactly the turns that are already the slowest.
   */
  load: () => Promise<TurnAnchorSet> = () => loadAnchorSet(input.bid),
): Promise<TurnGrounding> {
  const emptyReason = ANCHOR_PLAN[strategy.name]
  const anchorSet = emptyReason === null ? await load() : emptyAnchorSet(emptyReason)

  switch (strategy.name) {
    case 'council':
      // getBusinessContext + buildFactsPacket + the council's own wider anchor block, in the lane.
      return { kind: 'council', bizCtx: '', augCtx: '', anchors: [], provenance: null, anchorSet }
    case 'main':
    case 'image':
      // buildAskAriaContext at the scope the intent asked for, built in the lane — hence `ctx: null`
      // here, which is the truth M17's `undefined as never` cast was hiding from the compiler.
      return { kind: 'full', ctx: null, anchorSet }
    default:
      // ⚠️ NOT AN ASPIRATION — AN ACCURATE DESCRIPTION. The general lane and the fast paths load no
      // business CONTEXT at all. That is flaw 2 of the logic read, stated in a value instead of
      // being implied by where a `return` happens to sit. The anchor set beside it is now present
      // either way, which is what M18 changes.
      return { kind: 'none', anchorSet }
  }
}

/* ────────────────────────────────────────────────────────────────────────────────────────────────
 * STAGE 4 — ACT
 * ──────────────────────────────────────────────────────────────────────────────────────────────── */

export interface ActOutcome {
  readonly result: TurnResult
  readonly chosen: Strategy
  /**
   * ⚠️ M18 PHASE 1 — THE GROUNDING THE WINNING LANE WAS ACTUALLY HANDED, RETURNED RATHER THAN
   * REBUILT. `runTurn` used to call `ground()` a SECOND time to fill in the turn record. With M17's
   * empty body that was free; with a body in it, it would have doubled every ground-truth query on
   * every answered turn — invisible in the response, visible only on the database bill.
   */
  readonly grounding: TurnGrounding
  /** Lanes that were offered the turn and declined, in order. The waterfall, as a value. */
  readonly declined: readonly LaneName[]
}

/**
 * Walks the candidates until one produces a result. A lane that returns `null` has DECLINED — the
 * `try/catch → fall through` shape `_POST` uses seven times over, made explicit.
 *
 * A lane that THROWS is not the same as one that declines: today five lanes catch their own errors
 * and fall through, and they keep doing that inside their own bodies. An exception that escapes a
 * strategy escapes `runTurn` too, so `withBusinessContext` still handles it exactly as it does now.
 */
export async function act(
  candidates: readonly Strategy[],
  registry: StrategyRegistry,
  input: TurnInput,
  u: Understanding,
  /**
   * ASK-LATENCY-1 item 1 — an anchor load ALREADY IN FLIGHT. `runTurn` starts it beside the two
   * classifiers so the ~6 ground-truth reads overlap the ~1.5 s Haiku calls instead of queueing
   * behind them. Omitted (tests, other callers) → loaded lazily exactly as before.
   */
  prefetched?: Promise<TurnAnchorSet>,
  /** BRAIN-3 P2 — handed to every lane offered the turn. */
  ledger?: TurnLedger,
): Promise<ActOutcome> {
  const declined: LaneName[] = []
  // ⚠️ MEMOISED FOR THE WHOLE TURN. See `ground()`'s `load` parameter: the anchor set is identical
  // for every candidate in one turn, and five lanes decline and fall through to the next one.
  let once: Promise<TurnAnchorSet> | null = prefetched ?? null
  const load = () => (once ??= loadAnchorSet(input.bid))

  for (const strategy of candidates) {
    const fn = registry[strategy.name]
    if (!fn) {
      throw new Error(
        `[ask/pipeline] no strategy registered for lane "${strategy.name}". `
        + 'Every lane in LANE_NAMES must be registered before runTurn() is wired to the route — '
        + 'see assertRegistryComplete().',
      )
    }
    const grounding = await ground(input, u, strategy, load)
    const result = await fn({ input, understanding: u, grounding, strategy, ...(ledger ? { ledger } : {}) })
    if (result) return { result, chosen: strategy, grounding, declined }
    declined.push(strategy.name)
  }
  // Unreachable while 'main' is always last and never declines — but a silent undefined here would
  // be a blank answer to a paying owner, so it is loud.
  throw new Error(
    '[ask/pipeline] every lane declined, including main. Candidates: '
    + candidates.map(c => c.name).join(' → '),
  )
}

/**
 * ⚠️ ANTI-VACUITY FOR THE REGISTRY. Phase 4 calls this at the wiring point so a missing lane is a
 * startup error rather than a 500 on the one message that happens to route to it.
 */
export function assertRegistryComplete(registry: StrategyRegistry, lanes: readonly LaneName[]): string[] {
  return lanes.filter(l => typeof registry[l] !== 'function')
}

/* ────────────────────────────────────────────────────────────────────────────────────────────────
 * STAGE 5 — VERIFY
 * ──────────────────────────────────────────────────────────────────────────────────────────────── */

/**
 * ⚠️ M18 PHASE 2 — NO LONGER A PASS-THROUGH. THIS IS DECISION 10, SETTLED.
 *
 * The verifier exists (route.ts:2567, now `strategies/main.ts:1147`) behind five booleans, positioned
 * after the council exit that carries every request it was written for. M9 measured it running about
 * once in three months. Nobody broke it; it was never reachable. M17 put a stage here that nothing
 * can get past and stamped `{ ran: false }` with a reason. This is where that stops.
 *
 * **Decision 10 — where does the verifier live? — is settled here: INSIDE THE SPINE, AT STAGE 5,
 * BEFORE `render()`.** Not behind a lane's booleans, not after an early return, not conditional on
 * complexity or on which model served the turn. Every result passes through `verifyAnswer()`,
 * including the 429s, and every one comes out with `ran: true` — because "ran and found nothing to
 * check" is a result and `{ ran: false }` is an absence.
 *
 * `{ ran: false }` is NOT deleted from the type. It stays legal for a caller that genuinely did not
 * run a check, and the type still forces it to carry a reason. What changes is that this stage never
 * produces it.
 *
 * ⚠️ THE GROUNDING IS A PARAMETER NOW, AND IT HAS TO BE: the check is "does this figure match an
 * anchor stage 2 loaded", so a verifier without the anchor set is the M9 verifier again — present,
 * reachable, and unable to answer. No model call, no query: see `./verify.ts`.
 */
export function verify(result: TurnResult, grounding: TurnGrounding, question = ''): VerifiedResult {
  return withVerification(result, verifyAnswer(result, grounding, question))
}

/**
 * ASK-LATENCY-1 item 1 — does this message, on its words alone, look like a turn for the council or
 * the multi-domain lane (the two that wait longest before the first model call)? The same two regexes
 * `extractFeatures()` uses for `isStrategicQuestion` and `isMultiDomain`, read before the classifiers
 * so the anchor reads can overlap them. A prediction only: `decide()` is unchanged and still decides.
 */
export function shouldPrefetchAnchors(message: string): boolean {
  return STRATEGIC_QUESTION_RE.test(message) || MULTI_DOMAIN_TRIGGERS.test(message)
}

/* ────────────────────────────────────────────────────────────────────────────────────────────────
 * runTurn
 * ──────────────────────────────────────────────────────────────────────────────────────────────── */

/** What the route's parser hands back. Everything `_POST` used to read off the request inline. */
export interface ParsedTurn {
  readonly shown?: string // S5-2
  readonly message: string
  readonly conversationId: string | null
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  readonly attachments: any[]
  readonly clientMessages: Array<{ role: 'user' | 'assistant'; content: string }>
  readonly noticeRef: NoticeRef | null
  readonly branchIntent: { mode: 'append' | 'regenerate' | 'edit'; editLiveIndex?: number }
  readonly talkStyle?: TalkStyle
  readonly depth?: AnswerDepth
  /** PARITY-RESEARCH P2 — see TurnInput.webMode. */
  readonly webMode?: boolean
  /** PARITY-10 P3 — see TurnInput.mentions. */
  readonly mentions?: readonly import('@/lib/aria/mentions').MentionRef[]
  /** GAPS-1 — a record is open on the page the question came from (its facts are in the turn scope). */
  readonly pageRecord?: boolean
  /** FILES-1 — the attached files themselves, for the any-file maker and reader. `unread` = Aria has no parser for it. */
  readonly files?: readonly { file: File; unread: boolean }[]
}

/** What the route knows before it has read the body. */
export interface TurnEnvelope {
  readonly req: Request
  readonly bid: string
  readonly userId: string
  readonly supabase: SupabaseClient
  readonly onToken?: (t: string) => void
  readonly onStage?: (stage: string, label?: string) => void
  readonly signal?: AbortSignal
}

export interface RunTurnOptions {
  readonly registry: StrategyRegistry

  /**
   * ⚠️ THE ORDERING LIVES HERE, AND THAT IS THE WHOLE POINT OF A SPINE.
   *
   * `_POST` interleaved its gates with its parse and with one lane. Reproducing that order inside
   * one function is what lets the route become a single call without changing what happens:
   *
   *     route.ts:316   beforeParse   the per-user limit — BEFORE the body is read
   *     route.ts:330   parse
   *     route.ts:366   afterParse    needs the parsed message
   *     route.ts:372   savePlanGate  a LANE, run here because it precedes the spend gates AND the
   *                                  classifiers — see its own note below
   *     route.ts:403   spendGates    cost guard · per-minute · daily ceiling
   *     route.ts:447   understand …  the six stages
   *
   * Every one of these returns a `TurnResult` or null, and a `TurnResult` from any of them still
   * passes `verify()` and leaves through `render()`.
   */
  readonly beforeParse?: (userId: string) => Promise<TurnResult | null>
  readonly parse: (req: Request) => Promise<ParsedTurn>
  readonly afterParse?: (p: ParsedTurn) => TurnResult | null
  /**
   * ⚠️ A LANE RUN AS A GATE, ON PURPOSE.
   *
   * `[ARIA_SAVE_PLAN]` is a UI sentinel at route.ts:372 that makes NO model call and costs nothing.
   * It sits before the spend gates and before the classifiers, and both matter:
   *   · an owner who has exhausted the daily AI budget can still save a plan;
   *   · a sentinel never pays for two classifier calls.
   * Deciding it needs a string compare, not an `Understanding`, so it runs here rather than in
   * `decide()` — which is also why `decide()` no longer offers it.
   */
  readonly savePlanGate?: (input: TurnInput) => Promise<TurnResult | null>
  readonly spendGates?: (bid: string, message?: string) => Promise<TurnResult | null>
  readonly onRecord?: (record: TurnRecord) => void
  /**
   * PARITY-2A PHASE 1 — store the turn's blocks and follow-ups with the answer the lane just saved,
   * so a reopened thread shows its charts and chips. Supplied by the route (`attachTurnExtras`), the
   * same way `onRecord` is, so the spine stays free of a database import in its own tests. AWAITED
   * before render on purpose: the owner's next question does a read-modify-write of the same JSONB
   * array, and a write still in flight when it lands would lose one of the two.
   * Answered turns only — an admission gate stores no answer, so there is nothing to attach to.
   */
  readonly persistExtras?: (bid: string, result: TurnResult, turnStartedIso: string) => Promise<unknown>
  /**
   * PARITY-FEAT-1 P1 — read back the stored `ts` of the answer this turn saved, so the client can
   * rate it (aria_message_feedback is keyed on it). Supplied by the route (`readAnswerStamp`), like
   * persistExtras, so the spine stays DB-free in its own tests. The stamp is ADDED to the body as
   * `message_ts` — additive, every consumer is in this repo, an older client ignores it. Null (no
   * stored answer this turn, or a failed read) adds nothing: no stamp → no thumbs, never a wrong one.
   */
  readonly stampAnswer?: (bid: string, conversationId: string | null, turnStartedIso: string) => Promise<string | null>
  /**
   * BRAIN-3 P2 — store the turn's evidence ledger. Supplied by the route, which runs it from
   * `waitUntil` so it can never delay or fail the answer. Called (not awaited) only when the turn
   * recorded something.
   */
  readonly persistEvidence?: (bid: string, conversationId: string | null, ledger: TurnLedger) => void
}

/** The spine. The only function the route calls, and the only path to `render()`. */
export async function runTurn(envelope: TurnEnvelope, opts: RunTurnOptions) {
  const t0 = Date.now()
  const stageMs: Record<string, number> = {}
  const mark = (name: string, from: number) => { stageMs[name] = Date.now() - from }

  // ⚠️ READ LAZILY. `leave()` is defined before the body is parsed and is also called AFTER it, so
  // the question is fetched at call time: '' at a pre-parse gate, the real message at a later one.
  let parsedMessage = ''
  const gateQuestion = () => parsedMessage

  const leave = (r: TurnResult, lane: string) => {
    // ⚠️ A GATE GETS A GROUNDING TOO — EMPTY, PRESENT, AND EXPLAINED. It answered before the
    // classifiers ran, so it must never pay for an anchor query; but an absent anchor set here would
    // be the one shape the type exists to forbid. `ANCHOR_PLAN` holds the reason for each gate lane.
    const gateGrounding: TurnGrounding = {
      kind: 'none',
      anchorSet: emptyAnchorSet(
        ANCHOR_PLAN[r.lane]
        ?? 'answered at an admission gate, before the classifiers and before grounding ran',
      ),
    }
    // No question text at a pre-parse gate — the body has not been read yet. The allergen rule
    // therefore cannot fire there, which is correct: nothing was answered.
    const verified = verify(r, gateGrounding, gateQuestion())
    opts.onRecord?.(recordOf(envelope.bid, r, null, gateGrounding, verified, stageMs, t0, undefined, undefined, lane))
    return render(verified)
  }

  // ── stage 0a · before the body is read (route.ts:316) ────────────────────────────────────────
  let t = Date.now()
  const early = opts.beforeParse ? await opts.beforeParse(envelope.userId) : null
  mark('admit_pre', t)
  if (early) return leave(early, 'admission (pre-parse)')

  // ── parse (route.ts:320-367) ─────────────────────────────────────────────────────────────────
  t = Date.now()
  const parsed = await opts.parse(envelope.req)
  mark('parse', t)
  const input: TurnInput = { ...envelope, ...parsed }
  parsedMessage = parsed.message

  // ── stage 0b · needs the parsed body (route.ts:366) ──────────────────────────────────────────
  const bad = opts.afterParse ? opts.afterParse(parsed) : null
  if (bad) return leave(bad, 'admission (bad request)')

  // ── the save-plan sentinel (route.ts:372) — before the spend gates AND the classifiers ───────
  t = Date.now()
  const saved = opts.savePlanGate ? await opts.savePlanGate(input) : null
  mark('save_plan_gate', t)
  if (saved) return leave(saved, 'save_plan sentinel')

  // ── stage 0c · the spend gates (route.ts:403-440) ────────────────────────────────────────────
  t = Date.now()
  const spend = opts.spendGates ? await opts.spendGates(envelope.bid, parsed.message) : null
  mark('admit_spend', t)
  if (spend) return leave(spend, 'admission (spend)')

  // ── stage 1 · understand ─────────────────────────────────────────────────────────────────────
  // ASK-LATENCY-1 item 1 — for a message that LOOKS like the slow lanes (council / multi_domain), the
  // ground-truth anchor reads start NOW, beside the two classifier calls, rather than after them.
  // They need only the business id. `act()` awaits exactly this promise, so it is still one load per
  // turn. Gated on the message-only predictor so the general lane keeps its rule — a "tidy up before
  // the weekend" turn runs not one anchor query (ground.test.ts). When the predictor fires and the
  // classifiers then send the turn to a lane with nothing to ground, six read-only queries were spent
  // for nothing; that is the price of not queueing them behind ~1.5 s of Haiku on every strategic
  // turn. The no-op catch only stops an unhandled-rejection warning on such a turn: a lane that DOES
  // await it still sees the rejection, exactly as when it was loaded lazily.
  const anchorPrefetch = shouldPrefetchAnchors(input.message) ? loadAnchorSet(input.bid) : undefined
  anchorPrefetch?.catch(() => {})
  t = Date.now()
  const understanding = await understand(input)
  mark('understand', t)

  // ── stage 3 · decide (see the header — it precedes ground in M17) ────────────────────────────
  const tDecide = Date.now()
  const candidates = decide(understanding, input)
  mark('decide', tDecide)

  // ── stages 2 + 4 · ground, then act ──────────────────────────────────────────────────────────
  const tAct = Date.now()
  const ledger = new TurnLedger(randomUUID())
  const outcome = await act(candidates, opts.registry, input, understanding, anchorPrefetch, ledger)
  mark('act', tAct)

  // ── stage 5 · verify ─────────────────────────────────────────────────────────────────────────
  const tVerify = Date.now()
  const verifiedRaw = verify(outcome.result, outcome.grounding, input.message)
  // BRAIN-3 P2 — the evidence ledger. The spine records what EVERY lane was grounded on (each anchor
  // query that ran, and the lane's own stored provenance); the lane has already recorded its tool
  // results. Then every figure in the answer is mapped to the rows behind it and carried, additively,
  // as `provenance.evidence`. Never fails the turn: any error here ships the verified result unchanged.
  let verified = verifiedRaw
  try {
    recordGrounding(ledger, outcome.grounding, outcome.result)
    const evidence = buildTurnEvidence(ledger, outcome.result.text, input.message)
    if (evidence) verified = { ...verifiedRaw, result: withEvidence(verifiedRaw.result, evidence) }
  } catch (e) {
    console.error('[aria/ask] evidence mapping failed (answer unaffected):', (e as Error).message)
  }
  mark('verify', tVerify)

  // ── PARITY-2A P1 · the answer's charts and chips go into the stored thread ─────────────────
  const hasEvidence = !!(verified.result.body.provenance as { evidence?: unknown } | undefined)?.evidence
  if (opts.persistExtras && (outcome.result.blocks?.length || outcome.result.followups?.length || hasEvidence || outcome.result.toolCalls.length || outcome.result.usedCouncil)) {
    const tPersist = Date.now()
    try {
      await opts.persistExtras(envelope.bid, verified.result, new Date(t0).toISOString())
    } catch (e) {
      // Non-fatal, never silent: the answer still renders; only the reopen loses its charts.
      console.error('[aria/ask] persist extras failed:', (e as Error).message)
    }
    mark('persist_extras', tPersist)
  }

  // ⚠️ `outcome.grounding`, NOT A SECOND `ground()` CALL. See ActOutcome.grounding — re-grounding here
  // would double every ground-truth query on every answered turn now that the stage has a body.
  opts.onRecord?.(
    recordOf(envelope.bid, outcome.result, outcome.chosen, outcome.grounding, verified, stageMs, t0, understanding, outcome.declined),
  )

  // BRAIN-3 P2 — the rows behind this turn's figures, stored off the answer path (route: waitUntil).
  // Only a turn whose answer stated figures has anything to show behind them; a figure-free turn writes no rows.
  if (opts.persistEvidence && ledger.size > 0 && hasEvidence) {
    try { opts.persistEvidence(envelope.bid, verified.result.conversationId ?? input.conversationId ?? null, ledger) }
    catch (e) { console.error('[aria/ask] evidence persist hand-off failed (answer unaffected):', (e as Error).message) }
  }

  // ── PARITY-FEAT-1 P1 · the stored answer's stamp, so it can be rated ─────────────────────────
  if (opts.stampAnswer && outcome.result.status === 200 && outcome.result.conversationId) {
    let messageTs: string | null = null
    try {
      messageTs = await opts.stampAnswer(envelope.bid, outcome.result.conversationId, new Date(t0).toISOString())
    } catch (e) {
      // Non-fatal, never silent: the answer renders; only its thumbs are missing.
      console.error('[aria/ask] answer stamp failed:', (e as Error).message)
    }
    if (messageTs) {
      return render({ ...verified, result: { ...verified.result, body: { ...verified.result.body, message_ts: messageTs } } })
    }
  }

  // ── stage 6 · render — THE ONLY EXIT ─────────────────────────────────────────────────────────
  return render(verified)
}

/**
 * BRAIN-3 P2 — what every lane was grounded on, into the ledger: one row per anchor query that RAN
 * (its figures, row count and receipt time), and one for the lane's own provenance when it carried one
 * (the council's wider anchor block). A query that failed is not a source — it returned nothing.
 */
export function recordGrounding(ledger: TurnLedger, grounding: TurnGrounding, result: TurnResult): void {
  for (const q of grounding.anchorSet.queries) {
    if (!q.ran) continue
    ledger.record({
      sourceId: 'anchor:' + q.name,
      toolName: 'anchor_query',
      params: { query: q.name },
      result: { figures: q.anchors.map(a => ({ value: a.value, label: a.label, ...(a.receipt ? { receipt: a.receipt } : {}) })), ...(q.note ? { note: q.note } : {}) },
      rowCount: q.rows,
      computedAt: q.anchors.find(a => a.receipt)?.receipt?.computedAt,
    })
  }
  if (result.provenance && result.provenance.anchors.length > 0) {
    ledger.record({
      sourceId: result.lane + ':provenance',
      toolName: 'lane_provenance',
      params: { lane: result.lane },
      result: { anchors: result.provenance.anchors, anchorLabels: result.provenance.anchorLabels, ...(result.provenance.receipts ? { receipts: result.provenance.receipts } : {}) },
      rowCount: result.provenance.anchors.length,
    })
  }
}

function recordOf(
  bid: string,
  result: TurnResult,
  chosen: Strategy | null,
  grounding: TurnGrounding,
  verified: VerifiedResult,
  stageMs: Record<string, number>,
  t0: number,
  u?: Understanding,
  declined?: readonly LaneName[],
  gate?: string,
): TurnRecord {
  return {
    businessId: bid,
    lane: result.lane,
    reason: chosen?.reason ?? (gate ? gate + ' — decided before the classifiers ran' : 'admission gate — decided before the classifiers ran'),
    firedFeatures: u?.firedFeatures ?? [],
    declined: declined ?? [],
    intentType: u?.intent.type ?? 'n/a',
    ariaIntentType: u?.ariaIntent.intent_type ?? 'n/a',
    complexity: u?.intent.complexity ?? 'n/a',
    groundingKind: grounding.kind,
    verified: verified.verified,
    status: result.status,
    stageMs: { ...stageMs },
    totalMs: Date.now() - t0,
  }
}

/** Re-exported so the route imports one module. */
export { makeTurnResult }
