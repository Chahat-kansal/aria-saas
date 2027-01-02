/**
 * M17 · BRAIN-1 PHASE 3 — THE `council` LANE, WRAPPED.
 *
 * ⚠️ THE FILE IS answer-council.ts, NOT council.ts — AND THE SECOND NAME WOULD FAIL THE PUSH.
 * M13B phase 2 retired the bare `council` module specifier and guards it repo-wide
 * (src/lib/aria/council-names.test.ts). Naming this file `council.ts` made the registry import the
 * retired specifier, and that rail fired — correctly: its rule is about the specifier, not the
 * directory it sits in. Renamed rather than loosened, and the new name is the more accurate one:
 * this lane wraps `runAriaCouncil()` from lib/aria/answer-council.ts.
 *
 * ⚠️ It fired a SECOND time on this very comment, because the scan reads raw source and the
 * sentence above originally quoted the forbidden import verbatim. The sentence is reworded; the
 * rail is untouched. (M17's own one-exit guard hit the same class of problem from the other side
 * and was fixed by teaching it about block comments — see pipeline/one-exit-rule.ts. A rule that is
 * not mine to change gets worked with, not around.)
 *
 * Moved from `src/app/api/aria/ask/route.ts:1089–1509` — the largest lane before `main`, and the
 * one the whole sprint turns on. TWO exits: the graceful "not enough data yet" degradation, and the
 * council answer itself.
 *
 * ⚠️ MOVED, NOT REWRITTEN. The only edits are the ones the spine requires:
 *   · `return NextResponse.json(X)`  →  `return makeTurnResult('council', X)`
 *   · the gate reads `understanding.features` instead of four locals stage 1 already computed
 *   · falling off the end is `return null` — the DECLINE that the original expressed by letting the
 *     `catch` log "council failed, falling back to single-model" and simply running on
 *
 * ⚠️ `turnProvenance` MOVED WITH THE LANE, AND THAT IS THE POINT OF S3. It was declared at
 * route.ts:1088, three `try` blocks above the code that fills it, because the anchors were computed
 * deep inside this branch and spent only on the model prompt and the verifier — nothing carried
 * them out, which is why 0 of 288 conversations ever carried a provenance tier. Here it is a local
 * of the lane that produces it, and it still reaches the response and `upsertConversation` exactly
 * as it does today.
 *
 * ⚠️ WHAT THIS SPRINT DOES NOT DO TO THIS FILE: it does not put the constitution on this lane.
 * `answer-council.ts` still contains zero references to it — S6 measured that and M17 is structural.
 * Fixing it here would be a behaviour change in a sprint whose whole claim is that behaviour did not
 * change.
 */
import { waitUntil } from '@vercel/functions'
import { allRows } from '@/lib/pos/read-all'
import { makeTurnResult } from '../pipeline/types'
import type { StrategyFn } from '../pipeline/run-turn'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { getBusinessContext } from '@/lib/aria/get-business-context'
import { buildFactsPacket } from '@/lib/aria/ask/facts-packet'
import { runAriaCouncil } from '@/lib/aria/answer-council'
import { validateAndHeal } from '@/lib/aria/response-validator'
import { buildProvenance } from '@/lib/aria/figure-provenance'
import { formatWindow, inclusiveEnd, type FigureReceipt } from '@/lib/aria/figure-receipt'
import { computeHealthSignals } from '@/lib/aria/health-signals'
import { computeGoalContext } from '@/lib/aria/goal-context'
import { getOpenLoops } from '@/lib/aria/open-loops'
import { computeBenchmarkContext } from '@/lib/aria/benchmark-context'
import { computeHypothesisContext } from '@/lib/aria/hypothesis-context'
import { logAICallSafe } from '@/lib/aria/log-ai-call'
import { formatNoticeContext, type NoticeRecord } from '@/lib/aria/notice-context'
import { dropContentFreeBlocks } from '@/lib/aria/block-content'
import type { AskBlock as AskBlockType } from '@/lib/aria/ask-types'
import { extractAndStoreMemories } from '@/lib/aria/memory/extract'
import { summariseConversation } from '@/lib/aria/memory/summarize'
import { todayAEST, toAESTStart, startOfWeekAEST } from '@/lib/date-au'
import { upsertConversation, provenanceTail } from '../pipeline/turn-persistence'
import { getBusinessLifecycle, type SetupStep } from '@/lib/aria/business-lifecycle'
import { HOW_TO_QUESTION_RE } from '../pipeline/features'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { wallClockReader } from '@/lib/date-au'
import { oneMindOn } from '@/lib/aria/mind'
import { setupCoachBriefing } from '@/lib/aria/briefing-recs'
import { talkStyleFact } from '@/lib/aria/talk-style'
import { turnGoalFact } from '@/lib/aria/goals/goals'
import { turnFeedbackFact } from '@/lib/aria/ask/feedback-learn'
import { isStatusQuestion, periodAsked } from '@/lib/aria/council-advisors'

/**
 * ASK-LATENCY-1 item 4 — "how is my business doing / what should I do next", in the owner's words.
 * Only these overview questions take the setup-coach answer below; any other strategic question
 * from a setup-stage business still goes to the council, unchanged.
 */
//
// FIX-ROUND-3A P5 (audit N7) — + "how did I go this week / last month" and "how has my week been".
// The founder's own test question "How did I go this week?" matched none of the above, so a
// business with no sales ran the full five-model council (~40 s in aria_ai_calls, ~50 s on the phone)
// to tell him there is no trading yet. Deliberately week/month only: "how did I go today?" is a data
// lookup for a trading business and keeps its current lane.
export const SETUP_OVERVIEW_RE = /\b(how('?s| is| are)\s+(my|the|our)\s+(business|shop|store|caf[eé]|venue|restaurant|bar|week|day|month|trade|trading|sales)|how\s+did\s+(i|we)\s+(go|do|track)\s+(this|last|over the)\s+(week|month|fortnight)|how\s+(has|have)\s+(my|the|our)\s+(week|month|business|trading|sales)\s+been|how\s+(am|are)\s+(i|we)\s+(doing|going|tracking|travelling)|how('?s| is)\s+(it|everything)\s+(going|looking)|what should (i|we) (do|focus on|work on|set ?up)|(where|how) (do|should) (i|we) (get started|begin)|where (do|should) (i|we) start|next steps?|analy[sz]e (my|the|our) (business|shop|store|week)|(business|weekly) (review|overview|health)|health check)\b/i

/**
 * ASK-QUALITY-2 P7 — "HOW DO I <DO A SETUP STEP>?" IS ANSWERED WITH THAT STEP'S REAL PAGE.
 *
 * Live 20 Dec: Aria's own setup chip "How do I add my products?" went to the action planner and came
 * back as a fake Approve card. A how-to question (HOW_TO_QUESTION_RE) that names one of the lifecycle's
 * setup steps is matched here to that step's key, so the council lane can answer it for a setup-stage
 * business from the step's own label, reason and page — $0, no model. Any other stage declines to the
 * main lane (full context + tools), never to the context-free general lane.
 */
const SETUP_STEP_PATTERNS: ReadonlyArray<[SetupStep['key'], RegExp]> = [
  ['import_history', /\bimport\b[^?.!]{0,25}\b(history|past sales|old sales|previous sales|sales data)\b/i],
  ['connect_pos', /\b(connect|link|integrate|hook up|sync)\b[^?.!]{0,25}\b(pos|square|shopify|lightspeed|till|point of sale)\b/i],
  ['add_products', /\b(add|upload|import|set ?up|create|load|enter|put in)\b[^?.!]{0,20}\b(products?|items?|menu|catalog(?:ue)?)\b/i],
  ['first_sale', /\b(ring up|make|record|process|take|do)\b[^?.!]{0,20}\b(first\s+)?(sale|transaction|payment)\b/i],
  ['add_staff', /\b(add|invite|set ?up|onboard|put in)\b[^?.!]{0,20}\b(staff|team|employees?|workers?)\b/i],
  ['set_weekly_target', /\b(set|add|change|put in)\b[^?.!]{0,20}\b(weekly\s+)?(sales\s+)?(target|goal)\b/i],
  ['set_hours', /\b(set|add|change|enter|put in)\b[^?.!]{0,20}\b(opening|trading|business)?\s*hours\b/i],
]

/** The setup step a how-to question asks about, or null. Pure. */
export function setupStepAsked(message: string): SetupStep['key'] | null {
  if (!HOW_TO_QUESTION_RE.test(message)) return null
  for (const [key, re] of SETUP_STEP_PATTERNS) if (re.test(message)) return key
  return null
}

/**
 * FIX-ROUND-3A P5 (audit N9) — "How do I add my products?" got only a link ("answers where, not how").
 * The HOW, in the labels the pages actually show (checked 20 Dec: /pos/products has "+ Add Product"
 * and "Import CSV"; /pos/import/scan is the barcode scan-to-add page).
 */
const STEP_HOWTO: Partial<Record<SetupStep['key'], string[]>> = {
  add_products: [
    'One at a time: on that page tap **+ Add Product**, enter the name and price, and save.',
    'Many at once: on the same page tap **Import CSV** and upload a spreadsheet (name, SKU, barcode, price, cost, category, stock). You see a preview before anything is saved.',
    'From the shelf: open [Scan to add](/pos/import/scan) and scan each barcode with your phone camera; Aria looks the product up and you confirm the price.',
  ],
}

/** The answer to "how do I <step>?" — the step's own label, reason and real page. Pure. */
export function setupStepAnswer(step: SetupStep, nextSteps: SetupStep[]): string {
  const link = `[${step.label}](${step.href}) — ${step.why}`
  const howto = STEP_HOWTO[step.key]
  const head = (step.done ? `You've already done this one. To add more or make changes: ${link}` : `Here's where to do that: ${link}`)
    + (howto ? `\n\n**How**\n${howto.map((h, i) => `${i + 1}. ${h}`).join('\n')}` : '')
  const after = nextSteps.filter(st => st.key !== step.key && !st.done).slice(0, 2)
  if (after.length === 0) return head
  return `${head}\n\n**After that**\n${after.map((st, i) => `${i + 1}. [${st.label}](${st.href}) — ${st.why}`).join('\n')}`
}

/**
 * ASK-LATENCY-1 item 4 — the setup coach's answer, as Ask Aria prose. The opening sentence is
 * `setupCoachBriefing()` — the Daily Brief's existing wording, not new copy — followed by each
 * missing step with its real page. Deterministic: no model call, no figure but the step count and
 * the account age, both computed by `business-lifecycle.ts`.
 */
export function setupCoachAnswer(businessName: string | null, steps: SetupStep[], daysSinceCreated: number | null): { response: string; blocks: AskBlockType[] } {
  const lead = setupCoachBriefing(businessName, steps, daysSinceCreated)
  /**
   * ⚠️ ASK-SETUP-FIX — NO BLOCKS. The response IS the whole answer and every Ask surface renders it
   * as markdown, links included. The blocks this used to send repeated it underneath: a `lead` with
   * the same paragraph, `action_card`s that the dashboard BlockRenderer (the one /ax and classic
   * use) has no case for — so they fell through to their bare titles — and a `text` block that
   * printed "[Ring up your first sale](/pos/terminal) — …" raw. Live, www.ariaos.site, 19 Dec.
   * The step links were never lost: they are in the markdown list, which is what the owner taps.
   */
  if (steps.length === 0) return { response: lead, blocks: [] }
  const list = steps.map((st, i) => `${i + 1}. [${st.label}](${st.href}) — ${st.why}`).join('\n')
  return {
    response: `${lead}\n\n**Your next steps**\n${list}`,
    blocks: [],
  }
}

/**
 * FIX-ROUND-4A P4 (phone audit 3, T6) — "HOW DID I GO THIS WEEK?" IS ANSWERED ABOUT THE WEEK.
 *
 * Live 20 Dec: for a setup-stage business the question returned the setup checklist word for word —
 * the same answer as "What should I set up first?". Honest, but it never answered the question that
 * was asked. A PERIOD question (this/last week, month, fortnight) now gets: one line about that period
 * from the lifecycle fact (no completed sale ever → $0 in that period, with the account's age), how far
 * setup has got, then ONE next step — not the whole list again. Deterministic, $0, same receipt.
 */
export const SETUP_PERIOD_RE = /\b(?:how\s+did\s+(?:i|we)\s+(?:go|do|track)\s+((?:this|last|over the)\s+(?:week|month|fortnight))|how\s+(?:has|have)\s+(?:my|the|our)\s+(week|month|fortnight)\s+been|how(?:'s|\s+is|\s+was)\s+(?:my|the|our)\s+(week|month|fortnight))\b/i

/** The period a "how did I go …" question asks about ("this week", "last month"…), or null. Pure. */
export function setupPeriodAsked(message: string): string | null {
  const m = SETUP_PERIOD_RE.exec(message)
  if (!m) return null
  const raw = (m[1] ?? (m[2] ? 'this ' + m[2] : null) ?? (m[3] ? 'this ' + m[3] : null) ?? '').toLowerCase().replace(/^over the /, 'the last ')
  return raw || null
}

/** The setup-stage answer to a period question. `steps` is the FULL list (done flags included). Pure. */
export function setupPeriodAnswer(period: string, steps: SetupStep[], daysSinceCreated: number | null): string {
  const label = period.charAt(0).toUpperCase() + period.slice(1)
  const age = daysSinceCreated == null ? '' : daysSinceCreated === 0 ? ' — your account opened today' : ` since your account opened ${daysSinceCreated === 1 ? 'yesterday' : daysSinceCreated + ' days ago'}`
  const done = steps.filter(st => st.done).length
  const next = steps.find(st => !st.done)
  const head = `**${label}:** $0 in takings — no completed sale has been recorded in Aria yet${age}. Setup: ${done} of ${steps.length} steps done.`
  if (!next) return `${head}

Everything is set up. Your next completed sale starts your trading history, and from then on Aria can tell you how each week went.`
  return `${head}

**Your next step**
[${next.label}](${next.href}) — ${next.why}`
}

/**
 * ASK-SETUP-FIX bug 2 — THE SETUP COACH'S "$0" IS A COMPUTED FACT, SO IT CARRIES ITS RECEIPT.
 *
 * `setupCoachBriefing()` says "a $0 day is expected right now". That $0 is not a guess: stage
 * 'setup' means `readLifecycleCounts()` counted `pos_sales` rows with `status = 'completed'` for
 * this business, over all time, and found none. The answer shipped with `provenance: null`, so the
 * TRUST-1 renderer (move 7) correctly flagged it "not traced to your records" — a true statement
 * about the payload and a false one about the number. This builds the anchor from the lifecycle
 * read itself, through the canonical `buildProvenance`, with the read's own timestamp.
 *
 * Null when the answer states no dollar figure (no steps left → no "$0" sentence) or the stage is
 * not 'setup'. Never built from anything but the count the stage was derived from.
 */
export function setupCoachProvenance(
  lc: { stage: string; completed_sales_total?: number; counts_read_at?: string },
  response: string,
): { anchors: number[]; anchorLabels: Record<string, string>; receipts?: Record<string, FigureReceipt> } | null {
  if (lc.stage !== 'setup' || !/\$0(?![\d.,])/.test(response)) return null
  // 'setup' is defined as completed_sales_total <= 0; a count that says otherwise is not vouched for.
  if (typeof lc.completed_sales_total === 'number' && lc.completed_sales_total > 0) return null
  const built = buildProvenance([{
    value: 0,
    label: 'No completed sale has ever been recorded in Aria for this business, so takings so far are $0.',
    receipt: lc.counts_read_at
      ? { source: 'pos_sales · status completed · count of all rows = 0 (none ever)', window: 'all time', computedAt: lc.counts_read_at, kind: 'money' }
      : undefined,
  }])
  return built.anchors.length > 0 ? built : null
}

/**
 * M18 PHASE 3 — "the queries already reported this".
 *
 * Narrowing the anchor region's single 245-line catch into two means the outer handler must be able
 * to tell a failure IT is seeing for the first time from one the inner `.catch()` has already logged.
 * Without this, narrowing would produce two log lines for one outage — which reads, to whoever greps
 * next, as two separate faults.
 */
class AnchorsAlreadyReported extends Error {
  constructor() { super('council ground-truth queries failed; already reported'); this.name = 'AnchorsAlreadyReported' }
}

export const councilStrategy: StrategyFn = async ({ input, understanding, grounding }) => {
  const { bid, userId, message, conversationId, clientMessages, noticeRef } = input
  const { intent, ariaIntent, features } = understanding

  // ASK-QUALITY-2 P7 — "How do I add my products?" and the other setup-step how-tos. Setup stage →
  // the step's real page, $0. Any other stage, or a failed lifecycle read → DECLINE to the main lane
  // (an overview question carries on to the setup coach / council below exactly as before).
  const stepKey = setupStepAsked(message)
  if (stepKey) {
    try {
      const lc = await getBusinessLifecycle(bid, await resolveBusinessTimezone(bid))
      const step = lc.setup_steps.find(st => st.key === stepKey)
      if (lc.stage === 'setup' && step) {
        const response = setupStepAnswer(step, lc.next_steps)
        let savedConvId = conversationId
        try { savedConvId = await upsertConversation(bid, userId, conversationId, message, response, intent.type, undefined, undefined, input.branchIntent, provenanceTail(grounding)[3]) }
        catch (e) { console.error('[aria/ask] setup-step conversation NOT saved:', (e as Error).message) }
        void logAICallSafe({
          business_id: bid, agent_key: 'council_setup_coach', role: 'other', provider: 'other', success: true,
          request_summary: message.slice(0, 100),
          response_summary: JSON.stringify({ stage: lc.stage, step: stepKey, done: step.done }).slice(0, 200),
          learning_signal: 'setup_step_howto',
        })
        return makeTurnResult('council', {
          response,
          blocks: [],
          followups: [],
          conversation_id: savedConvId ?? conversationId,
          intent: intent.type, action: null, cost_usd_cents: 0, downloads: null, tool_calls: [],
          used_council: false,
          advisors_lost: [],
          anchors_degraded: [],
          provenance: null,
          served_by: 'setup_coach',
        })
      }
    } catch (e) {
      console.error('[aria/ask] setup-step check failed — declining to the main lane:', (e as Error).message)
    }
    if (!SETUP_OVERVIEW_RE.test(message)) return null
  }

  // route.ts:1088 — S3 PHASE 1's PROVENANCE CARRIER, moved with the lane that fills it.
  let turnProvenance: { anchors: number[]; anchorLabels: Record<string, string> } | null = null

  // 2b. Strategic council path — skip buildAskAriaContext (19 DB queries wasted) for council requests.
  // RC5: a clear data-lookup never enters the council (answers in the tool-loop instead).
  if (!features.isBrevityQuestion && !features.isDataLookup && (features.isStrategicQuestion || ariaIntent.intent_type === 'analytical')) {
    /**
     * ⚠️ ASK-LATENCY-1 item 2 — EVERYTHING THIS LANE READS BEFORE THE ADVISORS NOW STARTS AT ONCE.
     *
     * It used to be a staircase: `[getBusinessContext, buildFactsPacket]` → the eighteen ground-truth
     * reads → conversation history → the notice → (inside runAriaCouncil) epoch → cache → five reads
     * that included `computeHealthSignals()` A SECOND TIME → skills. Measured 19 Dec: 11.5 s from the
     * classifiers returning to the health-signal log line, before a single advisor started. None of
     * these reads depends on another's result, so each is started here and awaited exactly where its
     * result was used before — same values, same error handling, same order of use.
     *
     * The eighteen reads keep their own `.catch()` (M18 phase 3) and still report into
     * `anchorsDegraded`; on the rare "not enough data" exit they have run for nothing. One health-signal
     * computation now serves both the anchors and the council (passed in, not recomputed).
     */
    /**
     * ⚠️ ASK-LATENCY-1 item 4 — A BUSINESS THAT HAS NEVER SOLD GETS THE SETUP COACH, NOT FIVE MODELS.
     *
     * Measured 19 Dec: "How is my business doing this week and what should I do next?" from a
     * business with 0 completed sales ran the full council — ~12 s of reads, four Haiku advisors and
     * a Haiku synthesis, ~42 s — to tell the owner there is no trading yet. `business_lifecycle.stage`
     * already says so ('setup' = no completed sale ever), and the Daily Brief already answers that
     * case deterministically (BRAIN-QUALITY-3 P3). For an overview question this lane now does the
     * same: one cached lifecycle read, $0, the brief's own words plus the real pages.
     *
     * Only overview questions (SETUP_OVERVIEW_RE), only stage 'setup'. A failed lifecycle read
     * falls through to the council exactly as before — never a guessed stage.
     */
    // FIX-ROUND-4A P4 — a period question that reached this lane by another route ("How was my week?")
    // takes the setup answer too; routing is unchanged (SETUP_PERIOD_RE does not send anything here).
    if (SETUP_OVERVIEW_RE.test(message) || SETUP_PERIOD_RE.test(message)) {
      try {
        const tz = await resolveBusinessTimezone(bid)
        const [lc, bizRow] = await Promise.all([
          getBusinessLifecycle(bid, tz),
          supabaseAdmin.from('businesses').select('trading_name, name').eq('id', bid).maybeSingle(),
        ])
        if (bizRow.error) console.error('[aria/ask] setup coach: business name unavailable:', bizRow.error.message)
        if (lc.stage === 'setup') {
          const b = bizRow.data as { trading_name?: string | null; name?: string | null } | null
          // FIX-ROUND-4A P4 — a period question is answered about the period, then ONE next step.
          const period = setupPeriodAsked(message)
          const coach = period
            ? { response: setupPeriodAnswer(period, lc.setup_steps, lc.days_since_created), blocks: [] as AskBlockType[] }
            : setupCoachAnswer(b?.trading_name ?? b?.name ?? null, lc.next_steps, lc.days_since_created)
          // ASK-SETUP-FIX bug 2 — the "$0" is the lifecycle count, so it travels with its receipt, to
          // the client AND into the stored turn (a reopened thread must not flag it either).
          const coachProvenance = setupCoachProvenance(lc, coach.response)
          let savedConvId = conversationId
          try { savedConvId = await upsertConversation(bid, userId, conversationId, message, coach.response, intent.type, undefined, undefined, input.branchIntent, coachProvenance ?? provenanceTail(grounding)[3]) }
          catch (e) { console.error('[aria/ask] setup-coach conversation NOT saved:', (e as Error).message) }
          void logAICallSafe({
            business_id: bid, agent_key: 'council_setup_coach', role: 'other', provider: 'other', success: true,
            request_summary: message.slice(0, 100),
            response_summary: JSON.stringify({ stage: lc.stage, next_steps: lc.next_steps.map(st => st.key) }).slice(0, 200),
            learning_signal: period ? 'setup_period_answer' : 'council_skipped_setup_stage',
          })
          return makeTurnResult('council', {
            response: coach.response,
            blocks: coach.blocks,
            followups: [],
            conversation_id: savedConvId ?? conversationId,
            intent: intent.type, action: null, cost_usd_cents: 0, downloads: null, tool_calls: [],
            used_council: false,
            advisors_lost: [],
            anchors_degraded: [],
            provenance: coachProvenance,
            served_by: 'setup_coach',
          })
        }
      } catch (e) {
        console.error('[aria/ask] setup-stage check failed — answering with the council:', (e as Error).message)
      }
    }

    // MIND-1 — past the setup stage a Quick overview belongs to the one mind, which looks and answers freely.
    if (oneMindOn() && input.depth !== 'think') return null

    // ASK-LATENCY-1 item 3 — tell a streaming client what is happening now. Additive `stage` frames
    // (the label is a new optional field old bundles ignore — they read only `type`), and each one
    // also resets the client's 45 s stall watchdog on a lane that streams no tokens.
    input.onStage?.('reading', 'Looking at your sales, stock and staff…')
    try {
      const anchorsDegraded: string[] = []
      const healthP = computeHealthSignals(bid).catch(() => null)
      // FIX-ROSTER-TZ P3 — "today" and "this Monday" are the VENUE's (cached resolver; Melbourne only as
      // its fallback). They were Melbourne's for every business, so a Perth venue's "today" started 3 h early.
      const gtTz = await resolveBusinessTimezone(bid)
      const gtTodayStart = toAESTStart(todayAEST(gtTz), gtTz)
      const gtThisMon = new Date(toAESTStart(startOfWeekAEST(gtTz).toISOString().slice(0, 10), gtTz))
      const gtWeekStart = gtThisMon.toISOString()
      const gtWeekAgo = new Date(Date.now() - 7 * 86400000).toISOString()
      // GROUNDING-TEETH-V2 Part 3: calendar windows for last-week + same-week-last-month anchors
      const gtLastWeekStart = new Date(gtThisMon.getTime() - 7 * 86400000).toISOString()
      const gtSwlmStart = new Date(gtThisMon.getTime() - 28 * 86400000).toISOString()
      const gtSwlmEnd = new Date(gtThisMon.getTime() - 21 * 86400000).toISOString()
      const gt56dAgo = new Date(Date.now() - 56 * 86400000).toISOString()
      const gt30dAgo = new Date(Date.now() - 30 * 86400000).toISOString()
      const gtAllP = Promise.all([
        allRows(supabaseAdmin.from('pos_sales').select('total_amount').eq('business_id', bid).gte('created_at', gtTodayStart).eq('status', 'completed').order('id')),
        allRows(supabaseAdmin.from('pos_sales').select('total_amount').eq('business_id', bid).gte('created_at', gtWeekStart).eq('status', 'completed').order('id')),
        supabaseAdmin.from('pos_customers').select('id', { count: 'exact', head: true }).eq('business_id', bid).eq('marketing_consent', true),
        // AUTOPILOT-FIX-1 PART 1: payment-coverage DENOMINATOR is completed sales only — draft/pending/
        // cancelled legitimately have no payment record. The old neq('voided') denominator counted them,
        // producing the fabricated "19% reconciliation / 6 of 32" anchor fed to the council as fact.
        supabaseAdmin.from('pos_sales').select('id', { count: 'exact', head: true }).eq('business_id', bid).gte('created_at', gtWeekAgo).eq('status', 'completed'),
        // numerator: payments on COMPLETED sales only (matches the denominator)
        allRows(supabaseAdmin.from('pos_sale_payments').select('sale_id, pos_sales!inner(business_id, created_at, status)').eq('pos_sales.business_id', bid).gte('pos_sales.created_at', gtWeekAgo).eq('pos_sales.status', 'completed').order('id')),
        // V2 Part 3 new anchors
        allRows(supabaseAdmin.from('pos_sales').select('total_amount').eq('business_id', bid).gte('created_at', gtLastWeekStart).lt('created_at', gtWeekStart).eq('status', 'completed').order('id')),
        allRows(supabaseAdmin.from('pos_sales').select('total_amount').eq('business_id', bid).gte('created_at', gtSwlmStart).lt('created_at', gtSwlmEnd).eq('status', 'completed').order('id')),
        allRows(supabaseAdmin.from('pos_sales').select('total_amount, created_at').eq('business_id', bid).gte('created_at', gt56dAgo).eq('status', 'completed').order('id')),
        supabaseAdmin.from('pos_customers').select('id', { count: 'exact', head: true }).eq('business_id', bid),
        supabaseAdmin.from('pos_customers').select('total_spent').eq('business_id', bid).order('total_spent', { ascending: false }).limit(5),
        supabaseAdmin.from('businesses').select('weekly_revenue_target').eq('id', bid).maybeSingle(),
        supabaseAdmin.from('aria_actions').select('id', { count: 'exact', head: true }).eq('business_id', bid).eq('status', 'completed').gte('created_at', gt30dAgo).ilike('category', '%promo%'),
        // HEALTH-SIGNALS-1 Part 2: diagnostic facts (POS health, day-of-week baseline, freshness, known-unknowns)
        healthP,
        // GOAL-AWARE-1 (I2): weekly target trajectory (projection, pace, on-track status)
        computeGoalContext(bid).catch(() => null),
        // OUTCOME-LOOP-1 (I4) Part 4: learned advice weights — how past recommendations per
        // category actually turned out (outcome-check cron → adjustAdviceWeight). Surfaces the
        // per-category confidence so the council can hedge categories that historically backfired.
        supabaseAdmin.from('aria_advice_weights').select('category,weight,positive_outcomes,negative_outcomes,neutral_outcomes').eq('business_id', bid),
        // PLAN-PERSISTENCE-1 (I5) Part 2: actions the owner executed but Aria never followed up on
        getOpenLoops(bid).catch(() => []),
        // I10 BENCHMARK Part 3: where this business sits vs anonymized industry peers (only when
        // its industry has passed the >=5-business privacy floor; otherwise available:false).
        computeBenchmarkContext(bid).catch(() => null),
        // I11 COUNTERFACTUAL Part 1: top open hypotheses the nightly engine generated (so the
        // council can proactively surface testable ideas the owner has not seen).
        computeHypothesisContext(bid).catch(() => null),
      ]).catch((queryErr: unknown) => {
        // Narrow, named, and COUNTABLE — `console.error` alone is a line nobody greps. This
        // writes the failure where `health_signals` and `open_loops` already write theirs, so
        // "how often do the council's anchors fail" becomes a query instead of a guess.
        anchorsDegraded.push('ground_truth_queries')
        const msg = queryErr instanceof Error ? queryErr.message : String(queryErr)
        console.error('[aria/ask] council ground-truth QUERIES failed — no anchors, no provenance:', msg)
        void logAICallSafe({
          business_id: bid, agent_key: 'council_anchors', role: 'analysis', provider: 'other',
          success: false, error_message: msg.slice(0, 500), request_summary: bid,
          response_summary: 'ground_truth_queries failed — answering with no anchors and no provenance',
        })
        return null
      })
      const historyP: Promise<string> = (async () => {
        let recentHistoryBlock = ''
        try {
          let turns: Array<{ role: string; content: string }> = []
          if (clientMessages.length > 0) {
            turns = clientMessages.slice(-10)
          } else if (conversationId) {
            const { data: convRow, error: convErr } = await supabaseAdmin.from('aria_conversations')
              .select('messages').eq('id', conversationId).eq('business_id', bid).maybeSingle()
            // WALL 6 — RC4: without these turns the council cannot resolve "she"/"that" against the
            // previous turn, and the answer reads as a non-sequitur. Non-fatal, no longer silent.
            if (convErr) console.error('[aria/ask] council history unavailable:', convErr.message)
            const msgs = Array.isArray((convRow as { messages?: Array<{ role: string; content: string }> } | null)?.messages)
              ? (convRow as { messages: Array<{ role: string; content: string }> }).messages : []
            turns = msgs.slice(-10)
          }
          if (turns.length > 0) {
            recentHistoryBlock = '\n\nRECENT_CONVERSATION (resolve pronouns/"she"/"that" against this — most recent last):\n' +
              turns.map(m => `${m.role === 'assistant' ? 'Aria' : 'Owner'}: ${String(m.content ?? '').slice(0, 600)}`).join('\n')
          }
        } catch (e) {
          // S9 PHASE 6 (#7) — without history the council cannot resolve "she"/"that" against the
          // previous turn (RC4). The answer will look like a non-sequitur to the owner and like a
          // model failure to whoever reads it. It is neither.
          console.error('[aria/ask] conversation history unavailable — pronouns will not resolve:', (e as Error).message)
        }
        return recentHistoryBlock
      })()
      const noticeP: Promise<string> = (async () => {
        let noticeBlock = ''
        if (noticeRef) {
          try {
            const table = noticeRef.source === 'aria_action' ? 'aria_actions' : 'aria_task_outputs'
            const cols = noticeRef.source === 'aria_action'
              ? 'id, title, category, priority, status, source, recommendation, reason, expected_impact, confidence, payload, created_at'
              : 'id, title, output_kind, status, created_at'
            const { data: noticeRow, error: noticeErr } = await supabaseAdmin
              .from(table).select(cols)
              .eq('id', noticeRef.id).eq('business_id', bid).maybeSingle()
            // RULE 7 — the error is checked, never discarded into an empty result. A notice that
            // cannot be read means the turn proceeds WITHOUT it, which is the old behaviour, rather
            // than the turn inventing what the notice might have said.
            if (noticeErr) console.error('[aria/ask] notice lookup failed:', noticeErr.message)
            else noticeBlock = formatNoticeContext(noticeRow as NoticeRecord | null, noticeRef.source)
          } catch (e) {
            console.error('[aria/ask] notice lookup threw:', (e as Error).message)
          }
        }
        return noticeBlock
      })()
      const [bizCtx, factsPacket] = await Promise.all([
        getBusinessContext(bid),
        buildFactsPacket(bid, periodAsked(message, ariaIntent.comparison_period)),
      ])
      // GROUNDING-TEETH Part 3: no grounded inputs → no strategic synthesis (graceful degradation)
      if (!bizCtx || bizCtx.length < 50) {
        const noDataMsg = "I don't have enough data yet for a strategic read — try a specific question."
        let savedConvId = conversationId
        // S9 PHASE 6 (#7) — same class as the mass-confirm save above: still non-fatal, no longer
        // silent. The owner asked something and the answer is real; losing the record of it is not
        // a reason to fail the request, but it is a reason to be able to find out.
        try { savedConvId = await upsertConversation(bid, userId, conversationId, message, noDataMsg, intent.type, ...provenanceTail(grounding, input.branchIntent)) }
        catch (e) { console.error('[aria/ask] no-data conversation NOT saved:', (e as Error).message) }
        return makeTurnResult('council', {
          response: noDataMsg,
          blocks: [{ type: 'lead', content: noDataMsg }],
          conversation_id: savedConvId ?? conversationId,
          intent: intent.type, action: null, cost_usd_cents: 0, downloads: null, tool_calls: [], used_council: false,
        })
      }
      /**
       * ⚠️ M18 PHASE 3 — WHICH PART OF THE GROUNDING FELL OVER, in the shape `advisors_lost` already
       * established in this file: an EMPTY ARRAY means complete, and the field is never omitted, so a
       * client cannot read "absent" as "fine". Same reasoning one layer down — S8 phase 2 did it for
       * lost advisors so the owner is told the answer is narrower rather than handed a
       * confident-looking partial. An answer with no anchors is narrower in exactly that way.
       */
      let augCtx = bizCtx
      try {
        const ctxParsed = JSON.parse(bizCtx) as Record<string, unknown>
        ctxParsed.aria_facts_packet = factsPacket
        // GROUNDING-TEETH Part 2: positive anchors — live-queried values that ARE safe to cite
        try {
          // ASK-LATENCY-1 item 2 — the windows (gtTodayStart … gt30dAgo) and the eighteen reads below
          // are now built ABOVE, before `getBusinessContext()`, and only awaited here. See there.
          // INTEL-COMPUTE-3 — the 4 pos_sales queries below (today/week/last-week/same-week-last-
          // month, feeding available_ground_truth — the block the model is told is "SAFE TO CITE")
          // used neq('voided'), admitting draft/refunded rows. status='completed' matches
          // getRevenueSnapshot()'s canonical rule (gt56d just below already used it correctly).
          /**
           * ⚠️ M18 PHASE 3 — THE SEVENTH SILENT CATCH, NARROWED TO THE ONE STATEMENT THAT CAN FAIL.
           *
           * These eighteen reads are the only thing in this ~245-line region that depends on live
           * state. Everything after the destructuring is arithmetic over what they returned. Until
           * now BOTH shared one `catch (anchorErr)` 230 lines below, so a Supabase outage and a
           * `.toFixed()` on an unexpected shape produced the identical log line and the identical
           * outcome — no anchors, `provenance: null`, and no way to tell which had happened.
           *
           * The `.catch()` goes HERE, on the promise, rather than the block being re-wrapped: the
           * query lines stay byte-identical, which matters because a file move of byte-identical
           * lines has tripped the canon rail in this repo before and cost a whole phase.
           */
          const gtAll = await gtAllP
          // Reported already, so the `catch (anchorErr)` below must not report it a second time.
          if (!gtAll) throw new AnchorsAlreadyReported()
          const [gtToday, gtWeek, gtConsent, gtCompleted7, gtPaid7, gtLastWeek, gtSwlm, gt56d, gtTotalCust, gtTopCust, gtBiz, gtPromoActions, gtHealth, gtGoal, gtWeights, gtOpenLoops, gtBenchmark, gtHypotheses] = gtAll
          const gtSum = (rows: Array<{ total_amount: number | null }> | null) => (rows ?? []).reduce((s, r) => s + Number(r.total_amount ?? 0), 0)
          const paidSaleIds = new Set(((gtPaid7.data ?? []) as Array<{ sale_id: string }>).map(r => r.sale_id))
          const completedSales7 = gtCompleted7.count ?? 0
          // AUTOPILOT-FIX-1 PART 2: a coverage % from a tiny sample is meaningless. Small cafes do ~5-15
          // sales/day; <10 completed in 7d cannot support a "POS failure" conclusion. Emit null + a note
          // so the council never receives a scary low % it would echo as a crisis.
          const coveragePct = completedSales7 >= 10
            ? +((Math.min(paidSaleIds.size, completedSales7) / completedSales7) * 100).toFixed(1)
            : null
          // V2 Part 3: Tuesday avg + overall daily avg → the real "Tuesday gap" a "$480 leak" must match.
          // M138 (TZ-2-LIB-FIX) — by the shop's own clock: UTC + 10 put the last hour of a summer evening on the next day.
          const wall = wallClockReader(await resolveBusinessTimezone(bid))
          const rows56 = (gt56d.data ?? []) as Array<{ total_amount: number | null; created_at: string }>
          const dayAgg = new Map<string, { tot: number; dow: number }>()
          for (const r of rows56) {
            const aest = wall(r.created_at)
            const key = aest.toISOString().slice(0, 10)
            const cur = dayAgg.get(key) ?? { tot: 0, dow: aest.getUTCDay() }
            cur.tot += Number(r.total_amount ?? 0); dayAgg.set(key, cur)
          }
          const days = [...dayAgg.values()]
          const tueDays = days.filter(d => d.dow === 2)
          const tuesdayAvg = tueDays.length ? +(tueDays.reduce((s, d) => s + d.tot, 0) / tueDays.length).toFixed(2) : null
          const overallDailyAvg = days.length ? days.reduce((s, d) => s + d.tot, 0) / days.length : null
          const tuesdayGap = (tuesdayAvg != null && overallDailyAvg != null) ? +(tuesdayAvg - overallDailyAvg).toFixed(2) : null
          const topCustLTVs = ((gtTopCust.data ?? []) as Array<{ total_spent: number | null }>).map(c => +Number(c.total_spent ?? 0).toFixed(2)).filter(n => n > 0)
          const targetWeekly = (gtBiz.data as { weekly_revenue_target?: number | null } | null)?.weekly_revenue_target
            ? +Number((gtBiz.data as { weekly_revenue_target: number }).weekly_revenue_target).toFixed(2) : null
          const revToday = +gtSum(gtToday.data as Array<{ total_amount: number | null }>).toFixed(2)
          const revWeekCal = +gtSum(gtWeek.data as Array<{ total_amount: number | null }>).toFixed(2)
          const revLastWeekCal = +gtSum(gtLastWeek.data as Array<{ total_amount: number | null }>).toFixed(2)
          const revSwlm = +gtSum(gtSwlm.data as Array<{ total_amount: number | null }>).toFixed(2)
          // HEALTH-SIGNALS-1 / I1: every numeric the health signals expose becomes an anchor so V2
          // Check 6 can validate any figure Aria derives from the diagnostic facts.
          const healthAnchors = gtHealth?._anchor_numbers ?? []
          // GOAL-AWARE-1 (I2): goal-trajectory numerics → anchors (so Check 6 validates target/projection figures)
          const goalAnchors = gtGoal
            ? [gtGoal.weekly_target, gtGoal.projected_eow_revenue, gtGoal.gap_to_target, gtGoal.pace_required, gtGoal.on_track_pct, gtGoal.revenue_this_week, gtGoal.yesterday_actual]
              .filter((n): n is number => typeof n === 'number' && isFinite(n))
            : []
          // I10 BENCHMARK: industry percentile figures (p25/p50/p75 + own values) → anchors
          const benchmarkAnchors = gtBenchmark?.available ? gtBenchmark._anchor_numbers : []
          // I11 COUNTERFACTUAL: predicted-impact dollars of surfaced hypotheses → anchors
          const hypothesisAnchors = gtHypotheses?.available ? gtHypotheses._anchor_numbers : []
          // _anchor_values: the CLEAN numeric set Check 6 + the advisor cleaner validate against
          const anchorValues = [
            revToday, revWeekCal, revLastWeekCal, revSwlm, coveragePct,
            gtConsent.count ?? 0, gtTotalCust.count ?? 0, tuesdayAvg, tuesdayGap, targetWeekly, gtPromoActions.count ?? 0,
            // SPEED-2 — the period the owner asked about. It was given to the writer and then stripped as unproven.
            factsPacket.current_period_revenue, factsPacket.comparison_revenue,
            ...topCustLTVs, ...healthAnchors, ...goalAnchors, ...benchmarkAnchors, ...hypothesisAnchors,
          ].filter((n): n is number => typeof n === 'number' && isFinite(n))

          // S6 PHASE 2 — THE STORED PROVENANCE IS THE LABELLED SET ONLY.
          //
          // `anchorValues` above still goes to the VERIFIER unchanged (Check 6 validates against as
          // wide a corpus as possible — dropping values there would weaken grounding). What changes
          // is what gets STORED as clickable sources: a live turn kept 33 anchors against 4 labels,
          // so 29 numbers were underlined and said nothing when clicked.
          //
          // The four spread sets — healthAnchors, goalAnchors, benchmarkAnchors, hypothesisAnchors —
          // are bare number[] with no per-value provenance, and they are where the junk came from:
          // -800, -600, -100, 100. A chart axis is not a source. They are not listed below, so they
          // are validated against but never offered as one.
          //
          // buildProvenance also drops AMBIGUOUS values. Labels were keyed by String(value), so on a
          // quiet day revenue-today, the weekly target and a promo count are all 0 and collapse to
          // one key with last-write-wins — the owner would click 0 and read whichever label landed
          // last. That is a coin-flip presented as a fact.
          //
          // TRUST-1 — each anchor now carries its RECEIPT: the table and filter, the window built
          // from the exact bounds the query above used (`gte` start; `lt` ends are made inclusive
          // with inclusiveEnd), and when it was computed. Values and labels are unchanged, except
          // one: coveragePct was labelled "Share of sales with a customer attached." but it is
          // computed from pos_sale_payments ÷ completed pos_sales over 7 days (gtPaid7/gtCompleted7).
          // A receipt naming the payments table under a customer label would contradict itself in
          // front of the owner, so the label now says what the number is.
          const gtAt = new Date().toISOString()
          const gtNow = gtAt
          const sales = 'pos_sales · status completed · sum of total_amount'
          const rcpt = (source: string, kind: 'money' | 'count' | 'percent', from?: string, to?: string, toNow?: boolean) => {
            const window = from && to ? formatWindow(from, to, { toNow }) : null
            return { source, ...(window ? { window } : {}), computedAt: gtAt, kind }
          }
          turnProvenance = buildProvenance([
            { value: revToday,               label: 'Completed sales, today.', receipt: rcpt(sales, 'money', gtTodayStart, gtNow, true) },
            { value: revWeekCal,             label: 'Completed sales, this week to date.', receipt: rcpt(sales, 'money', gtWeekStart, gtNow, true) },
            { value: revLastWeekCal,         label: 'Completed sales, last week.', receipt: rcpt(sales, 'money', gtLastWeekStart, inclusiveEnd(gtWeekStart)) },
            { value: revSwlm,                label: 'Completed sales, the same week last month.', receipt: rcpt(sales, 'money', gtSwlmStart, inclusiveEnd(gtSwlmEnd)) },
            { value: gtConsent.count ?? 0,   label: 'Customers who have consented to marketing.', receipt: rcpt('pos_customers · marketing_consent = true', 'count') },
            { value: gtTotalCust.count ?? 0, label: 'Customers on record.', receipt: rcpt('pos_customers · all records for this business', 'count') },
            { value: targetWeekly,           label: 'Your weekly revenue target.', receipt: rcpt('businesses · weekly_revenue_target (set by you)', 'money') },
            { value: tuesdayAvg,             label: 'Average takings on a Tuesday.', receipt: rcpt('pos_sales · status completed · mean of Tuesday daily totals (days bucketed at UTC+10)', 'money', gt56dAgo, gtNow, true) },
            { value: coveragePct,            label: 'Share of completed sales with a payment recorded, last 7 days.', receipt: rcpt('pos_sale_payments on completed pos_sales', 'percent', gtWeekAgo, gtNow, true) },
          ])
          // OUTCOME-LOOP-1 (I4) Part 4: shape advice weights for the council. `weight` is the stored
          // [0.3,2.0] multiplier (unchanged — 4 downstream consumers depend on that frame). `success_rate`
          // is a Laplace-smoothed (positive+1)/(total+3) read-side view so a category with few/poor
          // outcomes reads as low-confidence rather than spuriously certain. Meta-confidence, not a
          // citeable dollar/% figure → deliberately NOT added to _anchor_values.
          const adviceWeightsGT = ((gtWeights.data ?? []) as Array<{ category: string; weight: number; positive_outcomes: number; negative_outcomes: number; neutral_outcomes: number }>)
            .map(w => {
              const pos = Number(w.positive_outcomes) || 0
              const neg = Number(w.negative_outcomes) || 0
              const neu = Number(w.neutral_outcomes)  || 0
              const total = pos + neg + neu
              return {
                category: w.category,
                weight: +Number(w.weight).toFixed(3),
                total_outcomes: total,
                success_rate: +((pos + 1) / (total + 3)).toFixed(3),
              }
            })
            .filter(w => w.total_outcomes > 0)
          // PLAN-PERSISTENCE-1 (I5) Part 2: only surface loops past the 7-day statistical floor
          // (DO-NOT push 'too_soon'). 5 most recent. getOpenLoops already orders by executed_at desc.
          const openLoopsGT = ((gtOpenLoops ?? []) as Array<{ outcome_status: string }>)
            .filter(l => l.outcome_status === 'ready_to_review')
            .slice(0, 5)
          ctxParsed.available_ground_truth = {
            note: 'VERIFIED LIVE QUERIES THIS TURN — these numbers are SAFE TO CITE. Any other specific figure must come from VERIFIED FIGURES or INTENT-GROUNDED FACTS.',
            revenue_today: revToday,
            revenue_this_week_calendar: revWeekCal,
            revenue_last_week_calendar: revLastWeekCal,
            same_week_last_month: revSwlm,
            payment_coverage_real_pct: coveragePct,
            payment_coverage_note: completedSales7 < 10
              ? `Only ${completedSales7} completed sales in the last 7 days — too small a sample to assess payment coverage. Do NOT claim a coverage %, "data loss", or "POS failure" from this.`
              : `${paidSaleIds.size} of ${completedSales7} completed sales have payment records (${coveragePct}% — healthy unless <95%).`,
            customer_count_with_consent: gtConsent.count ?? 0,
            total_customer_count: gtTotalCust.count ?? 0,
            top_customer_lifetime_values: topCustLTVs,
            tuesday_avg_revenue: tuesdayAvg,
            tuesday_vs_average_gap_dollars: tuesdayGap,
            target_weekly_revenue: targetWeekly,
            recent_promotion_actions: gtPromoActions.count ?? 0,
            // HEALTH-SIGNALS-1 Part 2+4: verifiable system state + what CANNOT be verified
            business_health: gtHealth ?? undefined,
            diagnostic_facts_note: 'business_health describes verifiable system state (POS health, day-of-week baseline, data freshness). known_unknowns lists what CANNOT be verified — ask the owner about those rather than asserting them. Any asserted cause (e.g. "POS broken") must be consistent with pos_health.status.',
            // GOAL-AWARE-1 (I2): weekly target trajectory — frame recommendations against the gap/pace
            goal_context: gtGoal ?? undefined,
            // OUTCOME-LOOP-1 (I4): learned per-category advice confidence from real outcomes
            advice_weights: adviceWeightsGT.length ? adviceWeightsGT : undefined,
            advice_weights_note: adviceWeightsGT.length
              ? 'advice_weights reflect how past recommendations per category actually performed. weight is a 0.3–2.0 confidence multiplier (1.0 = neutral); success_rate is Laplace-smoothed. LOWER weight / success_rate = be more cautious recommending that category again.'
              : undefined,
            // PLAN-PERSISTENCE-1 (I5): executed actions awaiting follow-up (≥7d, not yet outcome-tracked)
            open_loops: openLoopsGT.length ? openLoopsGT : undefined,
            open_loops_note: openLoopsGT.length
              ? 'open_loops are things the owner ACTED ON but you have not asked about. observed_delta is an early revenue read (not a verdict). If relevant, ask naturally how one went — do NOT assert it worked/failed from observed_delta alone.'
              : undefined,
            // I10 BENCHMARK Part 3+4: anonymized peer comparison (only present when the industry has ≥5 peers)
            industry_benchmarks: gtBenchmark?.available ? gtBenchmark.comparisons : undefined,
            industry_benchmarks_note: gtBenchmark?.available
              ? 'INDUSTRY_BENCHMARKS: industry_benchmarks compares this business to anonymized industry peers (aggregates only). Cite these when relevant. ALWAYS include sample_size when citing a benchmark.'
              : undefined,
            // I11 COUNTERFACTUAL Part 1: open hypotheses the owner has not acted on yet
            live_hypotheses: gtHypotheses?.available ? gtHypotheses.live_hypotheses : undefined,
            live_hypotheses_note: gtHypotheses?.available
              ? 'live_hypotheses are testable ideas Aria generated from this week\'s data that the owner has NOT yet seen/accepted. If relevant, proactively surface one or two with their predicted_impact_dollars. If the owner asks a "what if I do X" question, call counterfactual_simulate to run a fresh grounded prediction.'
              : undefined,
            _anchor_values: anchorValues,
          }
          // HEALTH-SIGNALS-1 Part 5: audit what diagnostic facts Aria saw this turn
          if (gtHealth) {
            void logAICallSafe({
              business_id: bid, agent_key: 'health_signals', role: 'analysis', provider: 'other', success: true,
              request_summary: bid,
              response_summary: JSON.stringify({ pos: gtHealth.pos_health.status, dow_baseline: gtHealth.day_of_week_context.today_baseline_revenue, weather_avail: gtHealth.weather_context.available }).slice(0, 200),
            })
          }
          // GOAL-AWARE-1 (I2) Part 4: audit the goal trajectory Aria saw this turn
          if (gtGoal) {
            void logAICallSafe({
              business_id: bid, agent_key: 'goal_context', role: 'analysis', provider: 'other', success: true,
              request_summary: bid,
              response_summary: JSON.stringify({ status: gtGoal.status, on_track_pct: gtGoal.on_track_pct, gap_to_target: gtGoal.gap_to_target }).slice(0, 200),
            })
          }
          // I11 COUNTERFACTUAL Part 5: audit the open hypotheses Aria surfaced this turn
          if (gtHypotheses?.available) {
            void logAICallSafe({
              business_id: bid, agent_key: 'hypothesis_surface', role: 'analysis', provider: 'other', success: true,
              request_summary: bid,
              response_summary: JSON.stringify({ count: gtHypotheses.live_hypotheses.length, top: gtHypotheses.live_hypotheses.map(h => `${h.category}:${h.predicted_impact_dollars}`) }).slice(0, 200),
            })
          }
          // I10 BENCHMARK Part 5: audit the industry comparison Aria saw this turn
          if (gtBenchmark?.available) {
            void logAICallSafe({
              business_id: bid, agent_key: 'industry_benchmark', role: 'analysis', provider: 'other', success: true,
              request_summary: bid,
              response_summary: JSON.stringify({ industry: gtBenchmark.industry, metrics: gtBenchmark.comparisons.map(c => `${c.metric_name}:${c.percentile_position}`), sample_size: gtBenchmark.comparisons[0]?.sample_size }).slice(0, 200),
            })
          }
          // OUTCOME-LOOP-1 (I4) Part 4: audit which learned advice weights Aria saw this turn
          if (adviceWeightsGT.length) {
            void logAICallSafe({
              business_id: bid, agent_key: 'advice_weights', role: 'analysis', provider: 'other', success: true,
              request_summary: bid,
              response_summary: JSON.stringify({ categories: adviceWeightsGT.length, weights: adviceWeightsGT.map(w => `${w.category}:${w.weight}`) }).slice(0, 200),
            })
          }
          // PLAN-PERSISTENCE-1 (I5) Part 6: audit the open loops Aria saw this turn
          {
            const totalOpen = (gtOpenLoops ?? []).length
            if (totalOpen > 0) {
              void logAICallSafe({
                business_id: bid, agent_key: 'open_loops', role: 'analysis', provider: 'other', success: true,
                request_summary: bid,
                response_summary: JSON.stringify({ open_count: totalOpen, ready_to_review_count: openLoopsGT.length }).slice(0, 200),
              })
            }
          }
        } catch (anchorErr) {
          /**
           * ⚠️ M18 PHASE 3 — THIS HANDLER NOW HAS ONE JOB, AND THE HISTORY IS WORTH KEEPING.
           *
           * It began as a BARE `catch { }` — no binding, no log — wrapping ~245 lines: all eighteen
           * ground-truth queries, `anchorValues`, and `turnProvenance = buildProvenance(...)`. When
           * anything in there threw, the council answered with no `available_ground_truth` and
           * `turnProvenance` stayed null, so the response carried `provenance: null` and not one figure
           * could be tiered. That is M3's 0-of-288 missing tiers and S6's live finding that a real
           * business turn carried no provenance — with a plausible cause nothing anywhere recorded.
           * S9 phase 6 fixed the OUTER catch below, its comment noting "until now nothing recorded that
           * it had happened", and left this inner one silent. M17B phase 2 gave it a binding and a log.
           *
           * It still covered both halves, which is what M18 changes. **The queries now carry their own
           * `.catch()`**, so anything arriving here is a failure in the ARITHMETIC over results that
           * came back fine — a different fault with a different fix, and for the first time it says so.
           * A `.toFixed()` on an unexpected shape no longer looks like a Supabase outage.
           *
           * Still non-fatal, exactly as before: the council proceeds without anchors. No control flow
           * changed for either half — only who reports what.
           */
          if (anchorErr instanceof AnchorsAlreadyReported) {
            // The queries failed and their own handler logged it. Reporting again here would read as
            // two faults; the degradation is already recorded in `anchorsDegraded`.
          } else {
            anchorsDegraded.push('anchor_derivation')
            const msg = anchorErr instanceof Error ? anchorErr.message : String(anchorErr)
            console.error('[aria/ask] council anchor DERIVATION failed (the queries returned fine) — no anchors, no provenance:', msg)
            void logAICallSafe({
              business_id: bid, agent_key: 'council_anchors', role: 'analysis', provider: 'other',
              success: false, error_message: msg.slice(0, 500), request_summary: bid,
              response_summary: 'anchor_derivation failed — queries returned, arithmetic over them threw',
            })
          }
        }
        augCtx = JSON.stringify(ctxParsed)
      } catch (e) {
        // S9 PHASE 6 (#7) — the council still answers, but WITHOUT the facts packet and the
        // ground-truth anchors. That is a quieter, more grounded answer than it should have been,
        // and until now nothing recorded that it had happened.
        console.error('[aria/ask] augmented council context FAILED — answering on raw bizCtx only:', (e as Error).message)
      }
      // RC4: COREFERENCE — the council path previously received zero conversation history, so pronouns in a
      // follow-up ("what does SHE buy") had no referent. Rehydrate the last ~10 turns (client-sent messages
      // first, else from aria_conversations by id) and inject them so the council resolves references.
      // ASK-LATENCY-1 item 2 — started before the context build; awaited where it always was.
      const recentHistoryBlock = await historyP
      // ── S8 PHASE 3 — THE NOTICE THIS QUESTION CAME FROM ────────────────────────────────────
      // Re-read server-side and SCOPED TO THIS BUSINESS. The client sent an id; it did not send
      // the content, and it is not trusted to. The .eq('business_id', bid) is the whole security
      // story: three production rows share the title this bug was reported against, one per
      // business, so an unscoped lookup by id would be a cross-business read waiting to happen.
      const noticeBlock = await noticeP
      // SPEED-2 — "How are we tracking this month?" reads the figures; "Think it through" still asks the four advisers.
      const status = input.depth !== 'think' && isStatusQuestion(message)
      if (!status) input.onStage?.('weighing', 'Weighing it up from four angles…')
      // PARITY-2A P4 — the owner's answer length rides in the council's context ('' when Normal).
      const council = await runAriaCouncil(augCtx + recentHistoryBlock + noticeBlock + talkStyleFact(input.talkStyle) + turnGoalFact() /* PARITY-FEAT-1 P4 */ + turnFeedbackFact() /* FEEDBACK-LEARN-1 P1 */ + '\n\nOWNER_QUESTION: ' + message, bid, 'ask_aria', message, { healthSignals: await healthP, onStage: input.onStage, status })
      // COUNCIL-PORT-1 Parts 6+7: run council synthesis through the HEAL-1/GROUND-1 validator.
      // Council brains make zero LLM tool calls — their grounding is the pre-fetched context
      // (getBusinessContext + facts packet). toolsUsed=1 when that context loaded (mirrors the
      // deliverable path's grounded-source convention); 0 if it failed, arming Check 4.
      let councilText = council?.final_briefing ?? ''
      let councilBlocks = council?.ask_blocks ?? null
      if (council?.final_briefing) {
        try {
          const councilToolCallCount = bizCtx && bizCtx.length > 50 ? 1 : 0
          const councilValidated = await validateAndHeal({
            userMessage: message,
            blocks: councilBlocks,
            rawResponse: councilText,
            pipelinePath: 'council',
            businessId: bid,
            toolsUsed: councilToolCallCount,
            // GROUNDING-TEETH Check 5 corpus: full context + advisor outputs — any number the
            // synthesis cites must trace to this text (verbatim or ±2%)
            groundTruth: augCtx + '\n' + JSON.stringify(council.raw_brain_outputs ?? []),
            // GROUNDING-TEETH-V2 Check 6: CLEAN anchor values ONLY (not advisor outputs) — catches
            // numbers an advisor invented and the synthesis repeated (the V1 self-grounding escape).
            groundTruthAnchors: (() => {
              try { return JSON.stringify((JSON.parse(augCtx).available_ground_truth?._anchor_values) ?? []) }
              catch { return '[]' }
            })(),
          })
          if (councilValidated.healed) {
            councilBlocks = councilValidated.blocks
            if (councilValidated.healedText) councilText = councilValidated.healedText
          }
        } catch (e) { console.error('[aria/ask] council heal non-fatal:', (e as Error).message) }
      }
      if (council?.final_briefing) {
        let savedConvId = conversationId
        try {
          savedConvId = await upsertConversation(bid, userId, conversationId, message, councilText, intent.type, undefined, undefined, input.branchIntent, turnProvenance ?? undefined)
        } catch (e) {
          console.error('[aria/ask] upsertConversation failed (council):', (e as Error).message)
        }
        // Fire-and-forget memory extraction + conversation summarisation for council responses
        // FEAT-186 — held open with waitUntil, for the reason given in main.ts.
        waitUntil(extractAndStoreMemories(bid, message, councilText, savedConvId).catch(e => { console.error('[aria/ask] council memory extraction failed:', (e as Error)?.message) }))
        if (savedConvId) {
          const _cid = savedConvId
          waitUntil(Promise.resolve(supabaseAdmin.from('aria_conversations').select('messages').eq('id', _cid).eq('business_id', bid).maybeSingle())
            .then(({ data: conv }) => {
              const msgs = Array.isArray((conv as { messages?: Array<{ role: string; content: string }> } | null)?.messages)
                ? (conv as { messages: Array<{ role: string; content: string }> }).messages
                : []
              // SUMMARIZER-FIX-1 Part 4: augCtx carries the AVAILABLE_GROUND_TRUTH anchors +
              // verified business numbers — the summarizer's numeric-grounding corpus
              return summariseConversation(bid, msgs, _cid, augCtx)
            }).catch(e => { console.error('[aria/ask] council summary failed:', (e as Error)?.message) }))
        }
        return makeTurnResult('council', {
          // S6 PHASE 1 — drop any block that would render its header with nothing under it. The
          // council IS meant to return sections (council.ts:457-461 asks for them); when the model
          // returns one paragraph instead, `ask_blocks` can still carry an empty brain_readouts,
          // and the renderer would print COUNCIL READ + four role labels over nothing.
          blocks: (() => {
            const kept = dropContentFreeBlocks(councilBlocks as AskBlockType[] | null)
            return kept.length > 0 ? kept : [{ type: 'lead', content: councilText }]
          })(),
          followups: council.ask_followups ?? [],
          used_council: !status, // SPEED-2 — a status answer asked no advisers, so it does not say it did
          // S8 PHASE 2 — WHICH advisors were lost, so the owner is told the answer is narrower
          // rather than being handed a confident-looking partial. `meta.brains_failed` already
          // counted them, but that count only ever reached the council_runs table and the agents
          // dashboard. Empty array = a complete council; the field is never omitted, so a client
          // cannot read "absent" as "fine".
          advisors_lost: (council.advisors_lost ?? []).map(a => a.role),
          // M18 PHASE 3 — the same contract as `advisors_lost` directly above: [] means the grounding
          // was complete, and the field is never omitted, so "absent" cannot be read as "fine".
          // 'ground_truth_queries' = the eighteen reads threw; 'anchor_derivation' = they returned and
          // the arithmetic over them threw. Either way `provenance` below is null and the renderer must
          // not tier anything. ADDITIVE — no existing field changes name, type or presence.
          anchors_degraded: anchorsDegraded,
          // S3 PHASE 1 — the anchors travel to the client so the renderer can tier the figures it
          // is about to draw. Null on paths that computed none; never fabricated to fill the field.
          provenance: turnProvenance,
          response: councilText,
          conversation_id: savedConvId ?? conversationId,
          intent: intent.type,
          action: null,
          cost_usd_cents: 0,
          downloads: null,
          tool_calls: [],
          // LOGGING-FIX-1 Part 3: serving-path observability (debug-only)
          served_by: council.served_from_cache ? 'council_cache' : 'council_fresh',
        })
      }
    } catch (e) {
      console.error('[aria/ask] council failed, falling back to single-model:', (e as Error).message)
    }
  }

  // The council failed, returned no briefing, or the gate did not open — DECLINE, and the spine
  // offers `main`. route.ts expressed this by logging "falling back to single-model" and running on.
  return null
}
