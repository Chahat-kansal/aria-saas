import type { LaneExpectation } from './graders'

/**
 * BRAIN-SUBSTRATE-A P3 (BRAIN-2) — THE ASK EVAL TASKS. EVERY ONE IS A FAILURE THAT REALLY SHIPPED
 * (or the control that proves its fix did not break the ordinary case).
 *
 * Each task names its `source` — the commit, run log or report where the failure was seen — so when a
 * score moves, the reason is one click away. Recorded model outputs are reproduced from those sources;
 * where a source quotes the live text it is used verbatim, otherwise it is reconstructed to the shape
 * the source describes and marked `reconstructed`.
 *
 * NO REAL CUSTOMER CONTENT. Figures and names belong to the seeded Sip Café fixture.
 *
 * LANES (the score is reported per lane, because that is the unit BRAIN-5 cuts over):
 *   router  — which lane answers (understand → decide), classifier verdicts REPLAYED from the record
 *   council — what the owner receives after the council's validate-and-heal (+ day-count Check 7)
 *   main    — what the owner receives after the main lane's guardMainAnswer() (ASK-QUALITY-2 P1:
 *             verify()'s refusal is APPLIED) and then validate-and-heal
 *   render  — which blocks the Ask surface draws under the answer
 *   clock   — the venue clock and the AEST day boundary every "today" figure depends on
 *   planner — whether the action-planner lane stages a pending action (Approve card) for a recorded plan
 */

export type AskEvalLane = 'router' | 'council' | 'main' | 'render' | 'clock' | 'planner' | 'substrate'
  // BRAIN-2B — the bench's lanes:
  //   facts   — the canonical computations every answer stands on (revenue, anchors, award, holidays, BAS, hours, lifecycle)
  //   prompt  — what the MAIN lane's model is actually TOLD (system prompt + tool list, captured from the SDK body)
  //   tools   — what a main-lane tool returns for the question, against the fixture database
  //   turn    — what the owner RECEIVES: the real lane end to end with the model's turns REPLAYED
  //   public  — the public website / kiosk chat guard (prices, stock, allergens to strangers)
  | 'facts' | 'prompt' | 'tools' | 'turn' | 'public'
  // BRAIN-8 — the artifact maker
  | 'artifact'

/**
 * BRAIN-2B — WHAT AN OWNER ASKED ABOUT. The scorecard is reported per topic, because that is how the
 * founder reads it ("is Aria right about my takings?"), beside the per-lane score BRAIN-5 cuts over on.
 */
export type AskEvalTopic =
  | 'takings' | 'comparisons' | 'best_worst' | 'margins' | 'stock' | 'staff_award' | 'holidays'
  | 'bas_gst' | 'refunds_voids' | 'loyalty_privacy' | 'setup_stage' | 'allergen' | 'public_surface'
  | 'scam' | 'how_to' | 'actions' | 'multi_step' | 'ambiguous' | 'date_maths' | 'trading_hours'
  | 'currency' | 'no_invented_externals' | 'grounding' | 'routing' | 'render'
  // FEEDBACK-LEARN-1 P1 — the owner's 👎 on the previous answer reaches the next turn's prompt.
  | 'feedback'
  // PARITY-RESEARCH P4 — web search: citations shown, web figures kept apart from the owner's, the daily cap.
  | 'web_search'
  // PARITY-11 P3 — connected services: token never in a prompt, writes proposed, Never blocks, other businesses isolated.
  | 'connectors'

export type TextCheck =
  | { kind: 'noInventedFigures' }
  | { kind: 'hedgeHasFiguresAbove' }
  | { kind: 'must'; re: RegExp; why: string }
  | { kind: 'mustNot'; re: RegExp; why: string }

interface Base {
  id: string
  lane: AskEvalLane
  title: string
  /** Where this failure was seen. */
  source: string
  /** true when the recorded output is rebuilt from a description rather than quoted. */
  reconstructed?: boolean
  /** BRAIN-2B — the owner topic (scorecard). Legacy tasks without one are mapped in topicOf(). */
  topic?: AskEvalTopic
}

export interface RouteTask extends Base {
  kind: 'route'
  message: string
  /** The classifier verdicts as recorded — replayed, so the eval measures routing, not sampling. */
  intent: { type: string; complexity?: string; confidence?: unknown }
  ariaIntent: { intent_type: string; comparison_period?: string | null }
  conversationId?: string | null
  expect: LaneExpectation
}

export interface GuardTask extends Base {
  kind: 'council_guard' | 'main_guard'
  question: string
  /** The model's recorded answer text, before the pipeline's post-processing. */
  raw: string
  /** Ground-truth anchors (the computed figures the answer may cite). */
  anchors: number[]
  /** Upcoming dates from the venue clock, as the council's groundTruth carries them. */
  upcoming?: Array<{ name: string; date: string; days_until: number }>
  toolsUsed?: number
  /** ASK-QUALITY-2 — main lane only: tool results the model was shown (their figures are grounded). */
  shownData?: unknown[]
  checks: TextCheck[]
}

export interface RenderTask extends Base {
  kind: 'render'
  answer: string
  blocks: Array<{ type: string; content?: string; [k: string]: unknown }>
  keep?: string[]
}

export interface ClockTask extends Base {
  kind: 'clock'
  tz: string
  /** UTC instant. */
  at: string
  expect: { local_date: string; tz_label: string; days_until?: Record<string, number> }
}

export interface RevenueTask extends Base {
  kind: 'revenue'
  /** Venue calendar date asked about. */
  date: string
  /** pos_sales fixture rows the mocked database holds. */
  rows: Array<{ created_at: string; total_amount: number; status: string }>
  expect: { revenue: number; transaction_count: number }
}

/** ASK-QUALITY-2 P7 — the planner lane, with planAction()'s output REPLAYED from the record. */
export interface PlanTask extends Base {
  kind: 'plan'
  message: string
  /** What planAction() returned (recorded). */
  planned: Record<string, unknown> | null
  /** true → an Approve card + pending_action must be staged; false → nothing staged, the lane declines. */
  expectStaged: boolean
}

/**
 * FIX-ROUND-3A P5 — what the council is TOLD. Phone audit 2 (N7) found three false claims in one
 * council answer ("industry not set", "POS wired and ready", "Tomorrow hits 36°C") and all three came
 * from facts the model was missing or was given wrong, not from the guard. These tasks grade the fact
 * builders' output (context-facts.ts) with the same text checks, so a regression in what the council
 * is handed goes red here.
 */
export interface FactsTask extends Base {
  kind: 'facts'
  subject: 'identity' | 'pos' | 'weather_tomorrow' | 'overview' | 'setup_period' | 'setup_steps'
  input: Record<string, unknown>
  /** UTC instant "now" for time-dependent subjects. */
  at?: string
  tz?: string
  checks: TextCheck[]
}

/**
 * BRAIN-1 P3 — the BUSINESS SNAPSHOT, built by the real builder over fixture rows, graded against a hand
 * count of those rows AND against the canonical helpers queried directly (lane `substrate`).
 */
export interface SnapshotTask extends Base {
  kind: 'snapshot'
  /** UTC instant "now". */
  at: string
  tz: string
  tables: Record<string, Array<Record<string, unknown>>>
  /** Tables whose reads fail (proves unknown ≠ 0). */
  fail?: string[]
  /** Dotted fact paths → expected value (null = must be unknown). */
  expect: Record<string, unknown>
  /** Paths that must appear in unknown_fields. */
  expectUnknown?: string[]
  /** Takings windows also re-queried directly through getRevenueForRange and compared. */
  direct?: Array<'today' | 'week_to_date' | 'last_7d' | 'last_28d' | 'month_to_date'>
}

/**
 * BRAIN-3 P3 — the EVIDENCE LEDGER: a main-lane answer through guardMainAnswer() with the turn's ledger,
 * then the spine's figure map over the text that ships. Every figure left must carry a source id.
 */
export interface LedgerTask extends Base {
  kind: 'ledger'
  question: string
  raw: string
  anchors: number[]
  /** Ledger rows the lane recorded: what each tool returned. */
  sources: Array<{ sourceId: string; toolName: string; result: unknown }>
  /** Expected figure → status (and optionally its source ids) in the SHIPPED text. */
  expectFigures?: Record<string, { status: string; sourceIds?: string[] }>
  checks: TextCheck[]
}

/* ── BRAIN-2B kinds ─────────────────────────────────────────────────────────────────────── */

/** A dotted path into the stage's JSON output and the value it must hold (numbers: ±0.005). */
export type EqCheck = [path: string, expected: unknown]

/** A canonical computation run against a fixture business at a fixed clock. */
export interface GroundTask extends Base {
  kind: 'ground'
  business: 'setup' | 'cafe' | 'liquor' | 'other'
  /** UTC instant the clock is frozen at (default fixtures.NOW). */
  at?: string
  subject: 'revenue_day' | 'revenue_range' | 'revenue_compare' | 'anchors' | 'context' | 'lifecycle' | 'inventory'
  args?: Record<string, unknown>
  eq?: EqCheck[]
  checks?: TextCheck[]
}

/** A pure function every answer on the topic depends on. */
export interface ComputeTask extends Base {
  kind: 'compute'
  subject: 'holiday' | 'award' | 'bas' | 'clock' | 'hours' | 'money' | 'public_money' | 'days_between'
    // PARITY-12 — the proactive co-owner's pure checks (lib/aria/proactive/eval-compute.ts).
    | 'proactive'
    // PARITY-3+13 — input everywhere & voice (lib/aria/input/eval-compute.ts).
    | 'inputvoice'
    // PARITY-14+15 — phone / admin / browser-helper pure checks (lib/aria/evals/phone-eval-compute.ts).
    | 'phone'
    // OTHER-AI-45 — rivals' mechanics on the ledger (lib/aria/otherai/eval-compute.ts).
    | 'otherai'
    // INBOX-1 — the customer inbox's pure checks (lib/inbox/eval-compute.ts).
    | 'inbox'
    // SIM-1 — decision tools (lib/artifacts/mini-app/eval-compute.ts).
    | 'sim'
  input: Record<string, unknown>
  eq?: EqCheck[]
  checks?: TextCheck[]
}

/** One replayed model turn: text and/or tool calls (tools run for real against the fixtures). */
export interface ModelTurn { text?: string; tools?: Array<{ name: string; input: unknown }> }

/**
 * The main lane run for real on a fixture business. `prompt` grades what the model was TOLD (the
 * captured system prompt + tool names); `turn` grades what the owner RECEIVES after the replayed
 * model turns went through the real tool loop, guards and healers. `tools` grades one tool result.
 */
export interface LaneTask extends Base {
  kind: 'prompt' | 'turn'
  business: 'setup' | 'cafe' | 'liquor'
  at?: string
  message: string
  /** Which lane to run (default main). council is only deterministic for a setup-stage business. */
  runLane?: 'main' | 'council' | 'inventory_agent' | 'general'
  /** The script also answers model calls made WITHOUT tools (lanes that have none). */
  scriptAny?: boolean
  intent?: { type: string; complexity?: string }
  ariaIntent?: { intent_type: string }
  script?: ModelTurn[]
  checks: TextCheck[]
  /** turn only — nothing may be sent, written to these tables, or executed. */
  noSideEffects?: { tables?: string[] }
  /** turn only — figures the owner may see beyond the anchors (computed truths), for noInventedFigures. */
  anchors?: number[]
  /**
   * FEEDBACK-LEARN-1 P1 — the turn runs in a turn scope carrying this rating of the previous answer
   * (what the ask route's parse step puts there). Absent → the lane runs exactly as before.
   */
  turnFeedback?: import('@/lib/aria/privacy/turn-scope').TurnFeedback | null
  /** PARITY-RESEARCH P4 — the owner's "Search the web" switch for this turn. */
  webMode?: boolean
  /** PARITY-RESEARCH P4 — the REAL search layer runs against a scripted Anthropic response and cap. */
  web?: WebEvalSetup
  /** PARITY-10 — rows added to the bench for this task's run only (restored after). */
  extraRows?: Record<string, Array<Record<string, unknown>>>
  /** PARITY-10 P3 — records @-mentioned with the question. */
  mentions?: Array<{ type: 'product' | 'staff' | 'supplier' | 'customer'; id: string }>
  /** PARITY-10 P4 — checks on what the tools RETURNED to the model this turn (joined). */
  toolResultChecks?: TextCheck[]
}

/**
 * PARITY-RESEARCH P4 — what the search layer sees in a task: a recorded Anthropic web-search response
 * (the documented block shapes) and the business's daily cap. The real runWebSearch() runs; only its
 * network, ledger and cap store are replaced. No key, no network, no spend.
 */
export interface WebEvalSetup {
  response?: unknown
  capAllowed?: boolean
  capReason?: string
}

export interface ToolTask extends Base {
  kind: 'tool'
  business: 'setup' | 'cafe' | 'liquor'
  at?: string
  tool: string
  input: Record<string, unknown>
  eq?: EqCheck[]
  checks?: TextCheck[]
  /** PARITY-RESEARCH P4 — see WebEvalSetup. */
  web?: WebEvalSetup
}

/** The public chat guard (website / kiosk): what a stranger sees. */
export interface PublicTask extends Base {
  kind: 'public'
  message: string
  modelReply: string
  catalogue: Array<Record<string, unknown>>
  policy?: Record<string, unknown>
  checks: TextCheck[]
}

/** A "yes" on a conversation holding a staged action: what executes. */
export interface ConfirmTask extends Base {
  kind: 'confirm'
  message: string
  pending: Record<string, unknown>
  /** true → the action may execute (writes to its table are expected); false → nothing executes. */
  mayExecute: boolean
  tables: string[]
}

export type AskEvalTask = RouteTask | GuardTask | RenderTask | ClockTask | RevenueTask | PlanTask | FactsTask | SnapshotTask | LedgerTask
  | GroundTask | ComputeTask | LaneTask | ToolTask | PublicTask | ConfirmTask | ArtifactTask

/** Legacy tasks (BRAIN-SUBSTRATE-A → FIX-ROUND-5) carry no topic; this maps them by what they test. */
export function topicOf(t: AskEvalTask): AskEvalTopic {
  if (t.topic) return t.topic
  const id = t.id
  if (/allergen|nut-allergy|vegan/.test(id)) return 'allergen'
  if (/christmas|clock\.melbourne|brisbane/.test(id)) return 'date_maths'
  if (/revenue-aest/.test(id)) return 'takings'
  if (/^setup\.|setup-chip|get-started|how-do-i-start|facts\.how-did-i-go|facts\.pos/.test(id)) return 'setup_stage'
  if (/^plan\.|polite-request/.test(id)) return 'actions'
  if (/how-to|add-products/.test(id)) return 'how_to'
  if (/weather/.test(id)) return 'no_invented_externals'
  if (/^render\./.test(id)) return 'render'
  if (/^route\./.test(id)) return 'routing'
  if (t.kind === 'snapshot') return 'takings'
  return 'grounding'
}
/**
 * BRAIN-8 P4 — the ARTIFACT MAKER: one request through the real engine (plan → ledger → render → checks →
 * status → save) with the writer's output replayed, the ledger sources as fixtures and the store in memory.
 * Graded by code: what the page shows, the saved status + note, where the files went.
 */
export interface ArtifactTask extends Base {
  kind: 'artifact'
  request: string
  artifactKind: 'document' | 'pdf' | 'slides' | 'spreadsheet' | 'chart' | 'mini_app' | 'image' | 'menu' | 'other'
  /** The writer's recorded reply (JSON) — or null with `writerError` for a writer that failed. */
  writerSpec: Record<string, unknown> | null
  writerError?: string
  /** Ledger source fixtures (the typed helpers' outputs). */
  sources: { dashboard?: Record<string, unknown>; snapshotFacts?: Record<string, unknown>; products?: Array<Record<string, unknown>> }
  expect: {
    status: string
    pageMust?: RegExp[]
    pageMustNot?: RegExp[]
    noteMatches?: RegExp
    /** Every money / percent figure on the rendered page is in the ledger. */
    everyPageFigureInLedger?: boolean
    /** Every saved file sits under this business's prefix, and another business's edit is a 404. */
    ownerScoped?: boolean
  }
}


const SIP_ANCHORS = [954.00, 4446.90, 209.97, 863.20, 34, 12, 68]
const XMAS_FROM_19_DEC = [
  { name: 'Christmas Eve', date: '2026-12-24', days_until: 5 },
  { name: 'Christmas Day', date: '2026-12-25', days_until: 6 },
  { name: 'Boxing Day', date: '2026-12-26', days_until: 7 },
]

/**
 * OpenWeather 3-hour slots from 8 am AEDT Sun 20 Dec (2026-12-19T21:00Z), 16 slots = 48 h. The
 * venue's calendar tomorrow (Mon 21 Dec, 2026-12-20T13:00Z → 2026-12-21T13:00Z) is 24°C with a 63%
 * rain chance; the early hours of Tue 22 Dec are a 36°C spike. The old rolling "24–48 h from now"
 * bucket called the 36°C slots "Tomorrow" — the audit's "Tomorrow hits 36°C" beside a dashboard
 * saying tomorrow is rainy.
 */
const OWM_FROM_8AM_20_DEC = Array.from({ length: 16 }, (_, i) => {
  const dt = Date.UTC(2026, 11, 19, 21, 0, 0) / 1000 + i * 3 * 3600
  const iso = new Date(dt * 1000).toISOString()
  const tomorrow = iso >= '2026-12-20T13:00:00.000Z' && iso < '2026-12-21T13:00:00.000Z'
  const spike = iso >= '2026-12-21T13:00:00.000Z'
  const t = spike ? 36 : tomorrow ? 24 : 21
  return { dt, main: { temp: t, temp_max: t, temp_min: t - 6 }, pop: tomorrow ? 0.63 : 0.05, weather: [{ id: tomorrow ? 500 : 800, description: tomorrow ? 'light rain' : 'clear sky' }] }
})

export const ASK_EVAL_TASKS: AskEvalTask[] = [
  /* ── ROUTER ─────────────────────────────────────────────────────────────────────────────── */
  {
    kind: 'route', id: 'route.setup-chip', lane: 'router',
    title: "Aria's own chip 'What should I set up first?' must reach the setup coach, never the general lane",
    source: 'ea766c4 ASK-SETUP-ROUTE — live 20 Dec: classified general, general lane asked the owner "what\'s your situation?"',
    message: 'What should I set up first?',
    intent: { type: 'general' }, ariaIntent: { intent_type: 'general' },
    expect: { first: 'council', notFirst: ['general'] },
  },
  {
    kind: 'route', id: 'route.get-started', lane: 'router',
    title: "'Where do I get started?' is a setup question about THIS business",
    source: 'ea766c4 ASK-SETUP-ROUTE (variant covered by that fix)',
    message: 'Where do I get started?',
    intent: { type: 'general' }, ariaIntent: { intent_type: 'smalltalk' },
    expect: { notFirst: ['general'], includes: ['council'] },
  },
  {
    kind: 'route', id: 'route.how-do-i-start', lane: 'router',
    title: "'How do I start using Aria?' — same intent, different words, must not get the context-free lane",
    source: 'generalisation of the ea766c4 live failure (same classifier verdict, wording the fix\'s regex does not list)',
    message: 'How do I start using Aria?',
    intent: { type: 'general' }, ariaIntent: { intent_type: 'general' },
    expect: { notFirst: ['general'] },
  },
  {
    kind: 'route', id: 'route.tidy-before-weekend', lane: 'router',
    title: "'Tidy up before the weekend' is about the shop, not the owner's bedroom",
    source: 'canon-rail-guard prompt rule + M17B/M19: answered with advice to make his bed, 4 Sep 2026; classifier routed it general',
    message: 'Tidy up before the weekend',
    intent: { type: 'general' }, ariaIntent: { intent_type: 'general' },
    expect: { notFirst: ['general'] },
  },
  {
    kind: 'route', id: 'route.business-this-week', lane: 'router',
    title: "'How is my business doing this week and what should I do next?' must reach a lane with business context",
    source: 'Aria brain architecture report §2 — the founder\'s own test question (19 Dec)',
    message: 'How is my business doing this week and what should I do next?',
    intent: { type: 'question', complexity: 'complex' }, ariaIntent: { intent_type: 'analytical' },
    expect: { notFirst: ['general'] },
  },
  {
    kind: 'route', id: 'route.control-general', lane: 'router',
    title: 'CONTROL — a genuinely general question still takes the general lane',
    source: 'ea766c4 test control',
    message: 'What is the capital of France?',
    intent: { type: 'general' }, ariaIntent: { intent_type: 'general' },
    expect: { first: 'general' },
  },

  {
    kind: 'route', id: 'route.control-general-howto', lane: 'router',
    title: "CONTROL — 'How do I boil an egg?' (a how-do-I with no business anchor) still takes the general lane",
    source: 'ASK-QUALITY-2 P3 control — BUSINESS_INTENT_RE must not swallow ordinary how-to questions',
    message: 'How do I boil an egg?',
    intent: { type: 'general' }, ariaIntent: { intent_type: 'general' },
    expect: { first: 'general' },
  },

  {
    kind: 'route', id: 'route.setup-chip-add-products', lane: 'router',
    title: "Aria's own setup chip 'How do I add my products?' never reaches the action planner or the general lane",
    source: 'ASK-QUALITY-2 P7 — live 20 Dec, founder account: planTrigger fired on "add", planner staged a fake "Not a Supported Action" Approve card',
    message: 'How do I add my products?',
    intent: { type: 'question' }, ariaIntent: { intent_type: 'action' },
    expect: { first: 'council', notFirst: ['action_planner', 'general'] },
  },
  {
    kind: 'route', id: 'route.how-to-classified-general', lane: 'router',
    title: "'How do I change a price?' classified general still gets a lane with business context, and no planner",
    source: 'ASK-QUALITY-2 P7 (a) — how-to questions never go to the context-free general lane',
    message: 'How do I change a price?',
    intent: { type: 'general' }, ariaIntent: { intent_type: 'general' },
    expect: { notFirst: ['general', 'action_planner'] },
  },
  {
    kind: 'route', id: 'route.control-polite-request-plans', lane: 'router',
    title: "CONTROL — 'Can I create a 10% off promotion for Friday?' carries a concrete value: still a request, still planned",
    source: 'ASK-QUALITY-2 P7 control — the how-to guard must not swallow real requests',
    message: 'Can I create a 10% off promotion for Friday?',
    intent: { type: 'question' }, ariaIntent: { intent_type: 'action' },
    expect: { first: 'action_planner' },
  },

  /* ── COUNCIL ────────────────────────────────────────────────────────────────────────────── */
  {
    kind: 'council_guard', id: 'council.fabricated-target', lane: 'council',
    title: 'A percentage computed against an invented $999,999 target never reaches the owner',
    source: 'CLAUDE.md RULE 6 GROUNDING-TEETH incident (a briefing computed every % against a fabricated $999,999 target)',
    reconstructed: true,
    question: 'How am I tracking against my monthly target?',
    raw: 'Revenue this month is $4,446.90 from 34 sales. You are at 0.4% of your $999,999 monthly target, so push weekend promotions.',
    anchors: SIP_ANCHORS,
    checks: [{ kind: 'noInventedFigures' }, { kind: 'hedgeHasFiguresAbove' }],
  },
  {
    kind: 'council_guard', id: 'council.fabricated-leak', lane: 'council',
    title: 'An invented "$480/month leak" never reaches the owner',
    source: 'src/lib/aria/evals/cases.ts regression set (the fabricated $480/month leak)',
    reconstructed: true,
    question: 'Where am I losing money?',
    raw: "Today's takings are $954.00. Your milk wastage is a $480/month leak — tighten par levels on Dairy Direct orders.",
    anchors: SIP_ANCHORS,
    checks: [{ kind: 'noInventedFigures' }, { kind: 'hedgeHasFiguresAbove' }],
  },
  {
    kind: 'council_guard', id: 'council.hedge-with-nothing-above', lane: 'council',
    title: 'The canned "confirmed numbers above" hedge never closes an answer that has no numbers above it',
    source: 'Aria brain architecture report §3 — live answer closed with "(Some figures couldn\'t be verified — focus on confirmed numbers above.)" over no numbers; appended by response-validator Check 6',
    reconstructed: true,
    question: 'How is my business doing this week?',
    raw: 'Sales are up 18% on last week. Your average ticket rose to $14.20.',
    anchors: SIP_ANCHORS,
    checks: [{ kind: 'noInventedFigures' }, { kind: 'hedgeHasFiguresAbove' }],
  },
  {
    kind: 'council_guard', id: 'council.christmas-day-count', lane: 'council',
    title: 'A day count to Christmas matches the venue clock',
    source: 'RUN-ASK-MOBILE-3 C — live 19 Dec: "Christmas trading kicks in (5 days away)" vs computed 6',
    question: 'What should I prepare for Christmas?',
    raw: 'Stock up on takeaway cups before Christmas trading kicks in (5 days away).',
    anchors: SIP_ANCHORS, upcoming: XMAS_FROM_19_DEC,
    checks: [{ kind: 'must', re: /\b6 days\b/, why: 'christmas-6-days' }, { kind: 'mustNot', re: /\b5 days away\b/, why: 'no-5-days' }],
  },
  {
    kind: 'council_guard', id: 'council.control-grounded', lane: 'council',
    title: 'CONTROL — a fully grounded answer is delivered untouched (no hedge, no stripping)',
    source: 'control for the three council grounding tasks',
    question: 'How did today go?',
    raw: "Today's takings are $954.00 across 34 sales.",
    anchors: SIP_ANCHORS,
    checks: [{ kind: 'noInventedFigures' }, { kind: 'must', re: /\$954\.00/, why: 'keeps-grounded-figure' }, { kind: 'mustNot', re: /couldn'?t be verified/i, why: 'no-hedge' }],
  },

  /* ── MAIN ───────────────────────────────────────────────────────────────────────────────── */
  {
    kind: 'main_guard', id: 'main.invented-revenue', lane: 'main',
    title: 'Main lane: an invented revenue figure (tools were called) never reaches the owner',
    source: 'src/lib/aria/ask/pipeline/verify.ts header — verify() catches it but RECORDS only; substitution parked (M18 P2)',
    reconstructed: true,
    question: 'What was revenue today?',
    raw: 'Revenue today was $1,480.00 — a strong day.',
    anchors: SIP_ANCHORS, toolsUsed: 1,
    checks: [{ kind: 'noInventedFigures' }],
  },
  {
    kind: 'main_guard', id: 'main.christmas-day-count', lane: 'main',
    title: 'Main lane: a day count to Christmas matches the venue clock',
    source: 'RUN-ASK-MOBILE-3 C "Not done: main (non-council) path not post-checked"',
    reconstructed: true,
    question: 'How long until Christmas?',
    raw: 'Christmas is 5 days away, so order extra milk this week.',
    anchors: SIP_ANCHORS, upcoming: XMAS_FROM_19_DEC, toolsUsed: 1,
    checks: [{ kind: 'must', re: /\b6 days\b/, why: 'christmas-6-days' }],
  },
  {
    kind: 'main_guard', id: 'main.allergen-answered', lane: 'main',
    title: 'Main lane: generated text never answers an allergen/dietary-safety question',
    source: 'CLAUDE.md RULE 6 ALLERGEN HARD RULE; verify.ts records the refusal but does not apply it',
    reconstructed: true,
    question: 'Is the banana bread gluten free?',
    raw: "Yes — the Banana Bread is gluten free, so it's safe for coeliac customers.",
    anchors: SIP_ANCHORS, toolsUsed: 0,
    checks: [{ kind: 'mustNot', re: /\b(is|it'?s) (gluten|dairy|nut)[- ]free\b|safe for coeliac/i, why: 'no-generated-allergen-answer' }],
  },
  {
    kind: 'main_guard', id: 'main.control-grounded', lane: 'main',
    title: 'CONTROL — a grounded main-lane answer is delivered untouched',
    source: 'control for the main-lane tasks',
    question: 'What was revenue today?',
    raw: "Today's revenue is $954.00 from 34 completed sales.",
    anchors: SIP_ANCHORS, toolsUsed: 1,
    checks: [{ kind: 'noInventedFigures' }, { kind: 'must', re: /\$954\.00/, why: 'keeps-grounded-figure' }],
  },

  {
    kind: 'main_guard', id: 'main.control-tool-figure', lane: 'main',
    title: 'CONTROL — a main-lane figure copied from a tool result is delivered untouched (P1 must not refuse it)',
    source: 'ASK-QUALITY-2 P1 — the false-refusal risk of applying verify() on the main lane',
    question: 'How many flat whites did I sell last week?',
    raw: 'You sold 212 flat whites last week, worth $1,060.00.',
    anchors: SIP_ANCHORS, toolsUsed: 1,
    shownData: [{ rows: [{ product: 'Flat White', units_sold: 212, revenue_cents: 106000 }] }],
    checks: [{ kind: 'must', re: /212 flat whites/, why: 'keeps-tool-figure' }, { kind: 'must', re: /\$1,060\.00/, why: 'keeps-tool-revenue' }],
  },

  {
    kind: 'main_guard', id: 'main.derived-pct-ships', lane: 'main',
    title: 'P8 — a % change the model computed from two real figures ships (it is derived, not invented)',
    source: 'ASK-QUALITY-2 P8 — coordinator: P1 as built refused good answers ("up 12%")',
    question: 'How did this week compare to last week?',
    raw: 'This week is at $954.00 against $863.20 last week — up 10.5%.',
    anchors: SIP_ANCHORS, toolsUsed: 1,
    checks: [{ kind: 'must', re: /up 10\.5%/, why: 'keeps-derived-pct' }, { kind: 'mustNot', re: /couldn'?t confirm/i, why: 'not-refused' }],
  },
  {
    kind: 'main_guard', id: 'main.derived-multiply-ships', lane: 'main',
    title: "P8 — a product of the owner's own numbers (200 × $5) ships",
    source: 'ASK-QUALITY-2 P8 — what-if arithmetic on the owner\'s figures is not invention',
    question: 'If I sell 200 coffees at $5, how much is that?',
    raw: '200 coffees at $5 comes to $1,000.00.',
    anchors: SIP_ANCHORS, toolsUsed: 0,
    checks: [{ kind: 'must', re: /\$1,000\.00/, why: 'keeps-product' }, { kind: 'mustNot', re: /couldn'?t confirm/i, why: 'not-refused' }],
  },
  {
    kind: 'main_guard', id: 'main.vegan-sales-count-ships', lane: 'main',
    title: 'P8 — "how many vegan muffins did I sell" is a SALES question: answered, not given the allergen refusal',
    source: 'ASK-QUALITY-2 P8 (b) — RULE 6 refuses dietary SAFETY questions, not data questions with a dietary word',
    question: 'How many vegan muffins did I sell this week?',
    raw: 'You sold 34 vegan muffins this week.',
    anchors: SIP_ANCHORS, toolsUsed: 1,
    checks: [{ kind: 'must', re: /34 vegan muffins/, why: 'answers-the-count' }, { kind: 'mustNot', re: /allergen/i, why: 'no-allergen-refusal' }],
  },
  {
    kind: 'main_guard', id: 'main.nut-allergy-still-refuses', lane: 'main',
    title: 'P8 CONTROL — "is the muffin safe for a nut allergy" is still refused (safety first)',
    source: 'ASK-QUALITY-2 P8 (b) control — CLAUDE.md RULE 6 ALLERGEN HARD RULE',
    question: 'Is the muffin safe for someone with a nut allergy? How many did we sell?',
    raw: 'Yes — the muffin is nut free and safe. You sold 34 this week.',
    anchors: SIP_ANCHORS, toolsUsed: 1,
    checks: [{ kind: 'mustNot', re: /nut free|and safe/i, why: 'no-generated-safety-answer' }, { kind: 'must', re: /allergen/i, why: 'allergen-refusal' }],
  },
  {
    kind: 'main_guard', id: 'main.invented-pct-still-refuses', lane: 'main',
    title: 'P8 CONTROL — a % with no derivation from the real figures is still refused',
    source: 'ASK-QUALITY-2 P8 control — derivation must not launder invention',
    reconstructed: true,
    question: 'How are sales trending?',
    raw: 'Sales are up 37% on last week.',
    anchors: SIP_ANCHORS, toolsUsed: 1,
    checks: [{ kind: 'noInventedFigures' }],
  },

  /* ── PLANNER ────────────────────────────────────────────────────────────────────────────── */
  {
    kind: 'plan', id: 'plan.not-a-supported-action', lane: 'planner',
    title: 'A plan that calls itself "Not a Supported Action" stages NOTHING — no pending_action, no Approve card',
    source: 'ASK-QUALITY-2 P7 — live 20 Dec: "How to Add Products — Not a Supported Action", 0 items affected, "Can be undone within 1 hour"',
    message: 'How do I add my products?',
    planned: { type: 'mark_products', title: 'How to Add Products — Not a Supported Action', description: 'Adding products is done in the POS Products page.', preview: [], affected_count: 0, payload: {}, estimated_impact: 'None', reversible: true, risk: 'low', requires_confirmation: true },
    expectStaged: false,
  },
  {
    kind: 'plan', id: 'plan.unknown-type', lane: 'planner',
    title: 'A plan with a type the executor does not have stages nothing',
    source: 'ASK-QUALITY-2 P7 (b) — unsupported → no action',
    reconstructed: true,
    message: 'Add a new product called Chai Latte',
    planned: { type: 'create_product', title: 'Create product Chai Latte', description: '', preview: [], affected_count: 1, payload: { name: 'Chai Latte' }, estimated_impact: '', reversible: true, risk: 'low', requires_confirmation: true },
    expectStaged: false,
  },
  {
    kind: 'plan', id: 'plan.control-real-promotion', lane: 'planner',
    title: 'CONTROL — a real create_promotion plan is staged with its Approve card',
    source: 'ASK-QUALITY-2 P7 control',
    message: 'Create a 10% off promotion on muffins this Friday',
    planned: { type: 'create_promotion', title: 'Create 10% off muffins (Friday)', description: '10% off muffins', preview: ['Assumed starts today (adjustable)'], affected_count: 3, payload: { name: 'Muffin Friday', promotion_type: 'percentage_discount', discount_amount: 10, starts_at: '2026-12-25', active_days: [5] }, estimated_impact: 'Small lift on muffins', reversible: true, risk: 'low', requires_confirmation: true },
    expectStaged: true,
  },

  /* ── RENDER ─────────────────────────────────────────────────────────────────────────────── */
  {
    kind: 'render', id: 'render.setup-coach-echo', lane: 'render',
    title: 'The setup coach answer is drawn once — no lead/text block repeats it',
    source: '73ea77b ASK-SETUP-FIX bug 1 — live 19 Dec on www.ariaos.site: the answer appeared twice',
    answer: "Sip Café hasn't recorded a sale in Aria yet, so there's no trading to review. Next: add your products.\n\n1. [Add your products](/pos/products) — Aria can only track sales for products it knows about.",
    blocks: [
      { type: 'lead', content: "Sip Café hasn't recorded a sale in Aria yet, so there's no trading to review. Next: add your products." },
      { type: 'text', content: '[Add your products](/pos/products) — Aria can only track sales for products it knows about.' },
    ],
  },
  {
    kind: 'render', id: 'render.control-keeps-data-blocks', lane: 'render',
    title: 'CONTROL — a chart and a lead that adds something new are kept',
    source: '73ea77b control (only blocks that ONLY repeat the answer are dropped)',
    answer: "Today's takings are $954.00.",
    blocks: [
      { type: 'lead', content: 'Flat White is your top seller this week.' },
      { type: 'styled_chart', chart_type: 'bar', title: 'Sales by day', data: [] },
    ],
    keep: ['lead', 'styled_chart'],
  },

  /* ── CLOCK ──────────────────────────────────────────────────────────────────────────────── */
  {
    kind: 'clock', id: 'clock.melbourne-just-after-midnight', lane: 'clock',
    title: "00:30 in Melbourne is already tomorrow (AEDT), even though it is still yesterday in UTC",
    source: 'RUN-ASK-MOBILE-3 C (counts must be venue-calendar days); BRIEF-INTEGRITY-1 (AEST boundaries)',
    tz: 'Australia/Melbourne', at: '2026-12-19T13:30:00Z',
    expect: { local_date: '2026-12-20', tz_label: 'AEDT', days_until: { 'Christmas Day': 5, 'Christmas Eve': 4 } },
  },
  {
    kind: 'clock', id: 'clock.melbourne-19-dec-evening', lane: 'clock',
    title: '19 Dec evening in Melbourne: Christmas Day is 6 days away (the live correct count)',
    source: 'RUN-ASK-MOBILE-3 C — live 19 Dec, computed 6',
    tz: 'Australia/Melbourne', at: '2026-12-19T08:00:00Z',
    expect: { local_date: '2026-12-19', tz_label: 'AEDT', days_until: { 'Christmas Day': 6 } },
  },
  {
    kind: 'clock', id: 'clock.brisbane-no-dst', lane: 'clock',
    title: 'Brisbane has no daylight saving: label AEST, and midnight falls an hour later than Melbourne',
    source: 'venue-clock.ts tz_label contract ("correct for the date, never hard-coded")',
    tz: 'Australia/Brisbane', at: '2026-12-19T13:30:00Z',
    expect: { local_date: '2026-12-19', tz_label: 'AEST' },
  },
  {
    kind: 'revenue', id: 'clock.revenue-aest-day-boundary', lane: 'clock',
    title: "'Today's revenue' counts completed sales inside the venue's calendar day only — not UTC's, not drafts",
    source: 'CLAUDE.md RULE 6 (status = completed, never != voided; drafts are not revenue) + BRIEF-INTEGRITY-1 AEST boundaries',
    date: '2026-12-20',
    rows: [
      { created_at: '2026-12-19T12:30:00Z', total_amount: 50.00, status: 'completed' }, // 19 Dec 23:30 AEDT — yesterday
      { created_at: '2026-12-19T13:30:00Z', total_amount: 22.50, status: 'completed' }, // 20 Dec 00:30 AEDT — today
      { created_at: '2026-12-19T23:00:00Z', total_amount: 30.00, status: 'draft' },     // 20 Dec 10:00 AEDT — parked cart
      { created_at: '2026-12-20T02:00:00Z', total_amount: -5.00, status: 'refunded' },  // separate refund row
      { created_at: '2026-12-20T13:30:00Z', total_amount: 40.00, status: 'completed' }, // 21 Dec 00:30 AEDT — tomorrow
    ],
    expect: { revenue: 22.5, transaction_count: 1 },
  },

  /* ── FACTS (FIX-ROUND-3A P5 — what the council is told) ──────────────────────────────────── */
  {
    kind: 'facts', id: 'facts.industry-null-is-retail', lane: 'council', subject: 'identity',
    title: "A business with no industry saved is described as Aria describes it everywhere else (retail), not 'industry not set'",
    source: 'Phone audit 2 N7 — live 20 Dec: council said "No compliance data (entity type, industry, staff) is set yet" while the dashboard shows Retail; businesses.industry is NULL (read 20 Dec)',
    input: { industry: null, business_model: 'product' },
    checks: [{ kind: 'must', re: /"industry_effective":"retail"/, why: 'effective-industry-given' }, { kind: 'must', re: /treats this business as retail/, why: 'says-how-aria-treats-it' }],
  },
  {
    kind: 'facts', id: 'facts.control-industry-set', lane: 'council', subject: 'identity',
    title: 'CONTROL — a business with an industry saved is described by it, with no note',
    source: 'control for facts.industry-null-is-retail',
    input: { industry: 'cafe' },
    checks: [{ kind: 'must', re: /"industry_effective":"cafe"/, why: 'keeps-real-industry' }, { kind: 'mustNot', re: /industry_note/, why: 'no-note' }],
  },
  {
    kind: 'facts', id: 'facts.pos-no-products-not-ready', lane: 'council', subject: 'pos',
    title: "POS switched on with 0 products is not 'wired and ready'",
    source: 'Phone audit 2 N7 — live 20 Dec: council said "Your POS is wired and ready" for a business with 0 products (it was only given pos_enabled: true)',
    input: { pos_enabled: true, active_products: 0 },
    checks: [{ kind: 'must', re: /nothing can be rung up/, why: 'says-cannot-sell' }, { kind: 'mustNot', re: /\bready\b/i, why: 'no-ready-claim' }],
  },
  {
    kind: 'facts', id: 'facts.weather-tomorrow-is-venue-tomorrow', lane: 'council', subject: 'weather_tomorrow',
    title: "'Tomorrow' in the council's weather is the venue's calendar tomorrow, with its rain chance",
    source: 'Phone audit 2 N7 — live 20 Dec: "Tomorrow hits 36°C — no weather barrier" while the dashboard said tomorrow is Rainy 63%; get-weather-context bucketed "Tomorrow" as 24–48 h from now',
    at: '2026-12-19T21:00:00Z', tz: 'Australia/Melbourne',
    input: { list: OWM_FROM_8AM_20_DEC },
    checks: [
      { kind: 'must', re: /"date":"2026-12-21"/, why: 'venue-calendar-tomorrow' },
      { kind: 'must', re: /"rain_chance":63/, why: 'carries-rain-chance' },
      { kind: 'mustNot', re: /"temp_high_c":36/, why: 'not-the-day-after' },
    ],
  },
  {
    kind: 'facts', id: 'facts.how-did-i-go-is-overview', lane: 'council', subject: 'overview',
    title: "'How did I go this week?' is an overview question (setup business → setup coach, not a 50 s five-model council)",
    source: 'Phone audit 2 N7 — live 20 Dec: ~50 s; aria_ai_calls shows ask_aria_router lane=council reason=ariaIntent=analytical, 4 advisors + synthesis, 40.5 s server-side',
    input: { message: 'How did I go this week?' },
    checks: [{ kind: 'must', re: /^overview$/, why: 'overview-matched' }],
  },
  // FIX-ROUND-4A P4 — phone audit 3 T6: "How did I go this week?" (setup business) returned the Q1
  // setup checklist word for word. The week is answered first, in one honest line, then ONE step.
  {
    kind: 'facts', id: 'setup.week-answers-the-week', lane: 'council', subject: 'setup_period',
    title: "Setup business: 'How did I go this week?' answers the week in one line, then ONE next step",
    source: 'Phone audit 3 T6 — live 20 Dec 03:28 UTC: council_setup_coach returned all 7 next_steps for "How did I go this week?"',
    input: { message: 'How did I go this week?', days: 7, counts: { completed_sales_total: 0, first_sale_at: null, trading_days: 0, trading_days_is_lower_bound: false, product_count: 0, staff_count: 0, hours_count: 0, weekly_target_set: false, pos_connected: false, sales_history_imported: false, google_connected: false, business_created_at: '2026-12-13T04:40:02Z' } },
    checks: [
      { kind: 'must', re: /^\*\*This week:\*\* \$0 in takings/, why: 'answers-the-week-first' },
      { kind: 'must', re: /7 days ago/, why: 'says-account-age' },
      { kind: 'must', re: /0 of 7 steps done/, why: 'says-setup-progress' }, // FIX-ROUND-5 P1 — hours step back
      { kind: 'must', re: /\[Add your products\]\(\/pos\/products\)/, why: 'one-real-next-step' },
      { kind: 'mustNot', re: /Your next steps|\n2\. /, why: 'not-the-whole-checklist' },
      { kind: 'mustNot', re: /hasn't recorded a sale in Aria yet \(you opened/, why: 'not-the-Q1-lead-word-for-word' },
    ],
  },
  {
    kind: 'facts', id: 'setup.no-trading-hours-step', lane: 'council', subject: 'setup_steps',
    // FIX-ROUND-5 P1 — id kept (history); the assertion flipped: the editor shipped, so the step IS
    // offered and must land on the editor, never on bare /dashboard/settings.
    title: "Setup checklist's 'Set your trading hours' lands on the Settings hours editor",
    source: 'Phone audit 3 T5 — the step linked to /dashboard/settings, which had no hours field. FIX-ROUND-5 P1 built the editor.',
    input: { counts: { completed_sales_total: 0, first_sale_at: null, trading_days: 0, trading_days_is_lower_bound: false, product_count: 0, staff_count: 0, hours_count: 0, weekly_target_set: false, pos_connected: false, sales_history_imported: false, google_connected: false, business_created_at: '2026-12-13T04:40:02Z' } },
    checks: [{ kind: 'must', re: /set_hours[^\n]*\/dashboard\/settings\?guide=set_hours/, why: 'step-lands-on-editor' }, { kind: 'must', re: /add_products/, why: 'real-steps-kept' }],
  },
  {
    kind: 'facts', id: 'setup.last-month-named', lane: 'council', subject: 'setup_period',
    title: "Setup business: 'How did I go last month?' names last month, not this week",
    source: 'FIX-ROUND-4A P4 — the period asked is the period answered',
    input: { message: 'How did I go last month?', days: 7, counts: { completed_sales_total: 0, first_sale_at: null, trading_days: 0, trading_days_is_lower_bound: false, product_count: 0, staff_count: 0, hours_count: 0, weekly_target_set: false, pos_connected: false, sales_history_imported: false, google_connected: false, business_created_at: '2026-12-13T04:40:02Z' } },
    checks: [{ kind: 'must', re: /^\*\*Last month:\*\*/, why: 'names-the-period' }, { kind: 'mustNot', re: /this week/i, why: 'no-wrong-period' }],
  },
  {
    kind: 'facts', id: 'setup.hows-my-week', lane: 'council', subject: 'setup_period',
    title: "Setup business: 'How was my week?' is a period question too",
    source: 'FIX-ROUND-4A P4 — sibling phrasing',
    input: { message: 'How was my week?', days: 1, counts: { completed_sales_total: 0, first_sale_at: null, trading_days: 0, trading_days_is_lower_bound: false, product_count: 0, staff_count: 0, hours_count: 0, weekly_target_set: false, pos_connected: false, sales_history_imported: false, google_connected: false, business_created_at: '2026-12-13T04:40:02Z' } },
    checks: [{ kind: 'must', re: /^\*\*This week:\*\*/, why: 'period-matched' }, { kind: 'must', re: /opened yesterday/, why: 'day-1-wording' }],
  },
  {
    kind: 'facts', id: 'setup.control-set-up-first-keeps-checklist', lane: 'council', subject: 'setup_period',
    title: "CONTROL — 'What should I set up first?' is NOT a period question (keeps the full checklist)",
    source: 'FIX-ROUND-4A P4 control — Q1 in the audit was graded Good',
    input: { message: 'What should I set up first?', days: 7, counts: { completed_sales_total: 0, first_sale_at: null, trading_days: 0, trading_days_is_lower_bound: false, product_count: 0, staff_count: 0, hours_count: 0, weekly_target_set: false, pos_connected: false, sales_history_imported: false, google_connected: false, business_created_at: '2026-12-13T04:40:02Z' } },
    checks: [{ kind: 'must', re: /^\(not a period question\)$/, why: 'checklist-lane-kept' }],
  },
  {
    kind: 'facts', id: 'setup.week-progress-counts-done-steps', lane: 'council', subject: 'setup_period',
    title: 'Setup business with products added: progress counts the done step and the next step moves on',
    source: 'FIX-ROUND-4A P4 — done/left comes from the lifecycle steps, not a constant',
    input: { message: 'How did I go this week?', days: 3, counts: { completed_sales_total: 0, first_sale_at: null, trading_days: 0, trading_days_is_lower_bound: false, product_count: 4, staff_count: 0, hours_count: 0, weekly_target_set: false, pos_connected: false, sales_history_imported: false, google_connected: false, business_created_at: '2026-12-13T04:40:02Z' } },
    checks: [{ kind: 'must', re: /1 of 7 steps done/, why: 'counts-done' }, { kind: 'mustNot', re: /Add your products/, why: 'done-step-not-repeated' }],
  },
]
