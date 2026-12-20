import { describe, it, expect, vi } from 'vitest'
import { writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'

/**
 * BRAIN-SUBSTRATE-A P3 (BRAIN-2) — `npm run eval:ask`.
 *
 * The Ask eval, run against the real pipeline stages with the outside world replaced by fixtures:
 *   · the two classifiers REPLAY the verdicts recorded with each task (routing, not sampling, is measured);
 *   · the Anthropic SDK refuses every call (no key, no network, no spend) — so any heal that needs a
 *     model fails exactly as it does during a Claude outage, and the deterministic guards are what is
 *     being scored;
 *   · Supabase is an in-memory table set: `pos_sales` holds each task's fixture rows and really filters
 *     on the eq/gte/lte the code asks for; every insert (ledger rows) is captured, never sent.
 *
 * NOT in the pre-push hook and NOT collected by `npx vitest run` (the default config includes only
 * `*.test.ts`). Its own config is `vitest.eval.config.ts`. It fails when pass^k drops BELOW the
 * baseline floor recorded in docs/aria/RUN-BRAIN-SUBSTRATE-A.md — a ratchet, so a fix raises the floor
 * and a regression goes red. Override with ARIA_ASK_EVAL_FLOOR; set ARIA_ASK_EVAL_K for k (default 5).
 */

/* ── the outside world, replaced ───────────────────────────────────────────────────────────── */

const replay = vi.hoisted(() => ({ intent: null as unknown, ariaIntent: null as unknown, planned: null as unknown }))

vi.mock('@/lib/aria/ask/intent', async orig => ({
  ...(await orig<typeof import('@/lib/aria/ask/intent')>()),
  classifyIntent: async () => replay.intent,
}))
vi.mock('@/lib/aria/ask/aria-intent', async orig => ({
  ...(await orig<typeof import('@/lib/aria/ask/aria-intent')>()),
  classifyAriaIntent: async () => replay.ariaIntent,
}))

// ASK-QUALITY-2 P7 — planAction() REPLAYS the recorded plan (no model); isPlannableAction is real.
vi.mock('@/lib/aria/ask/action-planner', async orig => ({
  ...(await orig<typeof import('@/lib/aria/ask/action-planner')>()),
  planAction: async () => replay.planned,
}))
vi.mock('@/lib/aria/ask/pipeline/turn-persistence', async orig => ({
  ...(await orig<typeof import('@/lib/aria/ask/pipeline/turn-persistence')>()),
  buildPlanContext: async () => ({}),
  upsertConversation: async (_b: string, _u: string, conv: string | null) => conv ?? 'conv-eval',
}))

vi.mock('@anthropic-ai/sdk', () => ({
  default: class {
    messages = {
      create: async () => { throw new Error('eval: no model call is made in the Ask eval') },
      stream: () => { throw new Error('eval: no model call is made in the Ask eval') },
    }
  },
}))

const db = vi.hoisted(() => ({ tables: {} as Record<string, Array<Record<string, unknown>>>, inserts: [] as Array<{ table: string; row: unknown }> }))
vi.mock('@/lib/supabase-admin', () => {
  function query(table: string) {
    const filters: Array<(r: Record<string, unknown>) => boolean> = []
    const q = {
      select: () => q,
      eq: (c: string, v: unknown) => { filters.push(r => r[c] === v); return q },
      neq: (c: string, v: unknown) => { filters.push(r => r[c] !== v); return q },
      gte: (c: string, v: string) => { filters.push(r => String(r[c]) >= v); return q },
      lte: (c: string, v: string) => { filters.push(r => String(r[c]) <= v); return q },
      lt: (c: string, v: string) => { filters.push(r => String(r[c]) < v); return q },
      in: (c: string, vs: unknown[]) => { filters.push(r => vs.includes(r[c])); return q },
      is: () => q, order: () => q, limit: () => q,
      maybeSingle: async () => ({ data: (db.tables[table] ?? []).filter(r => filters.every(f => f(r)))[0] ?? null, error: null }),
      then: (res: (v: { data: unknown; error: null }) => unknown, rej?: (e: unknown) => unknown) =>
        Promise.resolve({ data: (db.tables[table] ?? []).filter(r => filters.every(f => f(r))), error: null }).then(res, rej),
      insert: async (row: unknown) => { db.inserts.push({ table, row }); return { error: null } },
      update: () => q,
    }
    return q
  }
  return { supabaseAdmin: { from: (t: string) => query(t), rpc: async () => ({ data: null, error: null }) } }
})
vi.mock('@/lib/aria/circuit-breaker', () => ({
  isAnthropicCircuitOpen: async () => ({ open: false }),
  isAnthropicUnreachable: () => false,
  recordAnthropicFailure: async () => ({ tripped: false }),
  recordAnthropicFallbackProvider: async () => {},
  recordAnthropicSuccess: async () => {},
  recordTotalOutage: async () => {},
}))
vi.mock('@/lib/aria/providers/gemini', () => ({ callGemini: async () => ({ success: false, raw: '', cost_cents: 0, latency_ms: 0 }) }))
vi.mock('@/lib/monitoring/alert', () => ({ sendAlert: async () => true }))
vi.mock('@/lib/security/rate-limit', () => ({ rateLimit: async () => ({ allowed: false, retryAfter: 0, remaining: 0 }) }))
vi.mock('@/lib/aria-tools', () => ({ ARIA_POS_TOOLS: [], executePOSTool: async () => ({}) }))

/* ── the pipeline, real ────────────────────────────────────────────────────────────────────── */

const { understand, decide, recordGrounding } = await import('@/lib/aria/ask/pipeline/run-turn')
const { verifyAnswer, guardMainAnswer } = await import('@/lib/aria/ask/pipeline/verify')
const { makeTurnResult } = await import('@/lib/aria/ask/pipeline/types')
const { validateAndHeal } = await import('@/lib/aria/response-validator')
const { dropBlocksEchoingAnswer } = await import('@/lib/aria/block-content')
const { venueClock } = await import('@/lib/aria/venue-clock')
const { getRevenueSnapshot } = await import('@/lib/aria/revenue-snapshot')
const { actionPlannerStrategy } = await import('@/lib/aria/ask/strategies/action-planner')
const { ASK_EVAL_TASKS: BENCH_TASKS } = await import('./tasks')
// BRAIN-1+3 P3 — the substrate + ledger tasks live in their own file (the bench in tasks.ts is grown by another session).
const { BRAIN13_TASKS } = await import('./tasks-brain13')
// BRAIN-8 P4 — the artifact maker's tasks (lane `artifact`).
const { BRAIN8_TASKS } = await import('./tasks-brain8')
const { runArtifactEvalTask } = await import('@/lib/artifacts/eval-runner')
const ASK_EVAL_TASKS = [...BENCH_TASKS, ...BRAIN13_TASKS, ...BRAIN8_TASKS]
const { buildBusinessSnapshot, takingsWindows } = await import('@/lib/aria/snapshot/business-snapshot')
const { makeFakeDb } = await import('@/lib/aria/snapshot/snapshot-fake-db')
const { getRevenueForRange } = await import('@/lib/aria/revenue-snapshot')
const { TurnLedger } = await import('@/lib/aria/evidence/ledger')
const { buildTurnEvidence } = await import('@/lib/aria/evidence/turn-evidence')
const { industryFacts, posReadinessFact, groupForecastByVenueDay } = await import('@/lib/aria/ask/context-facts')
const { SETUP_OVERVIEW_RE, setupPeriodAsked, setupPeriodAnswer } = await import('@/lib/aria/ask/strategies/answer-council')
const { buildSetupSteps } = await import('@/lib/aria/business-lifecycle')
const { runAskEval, formatAskEvalReport } = await import('./harness')
type Deps = import('./harness').AskEvalDeps

const BID = 'ff5055a0-c351-4ada-817a-1804961035f3' // Sip Café fixture

const INPUT = (message: string, conversationId: string | null = null) => ({
  req: new Request('http://localhost/api/aria/ask', { method: 'POST' }),
  bid: BID, userId: 'eval', supabase: {} as never, message, conversationId,
  attachments: [], clientMessages: [], noticeRef: null, branchIntent: { mode: 'append' as const },
}) as never

const deps: Deps = {
  async route(t) {
    replay.intent = { complexity: 'simple', confidence: 'high', ...t.intent }
    replay.ariaIntent = { comparison_period: null, routing_reason: 'replayed', ...t.ariaIntent }
    const input = INPUT(t.message, t.conversationId ?? null)
    const u = await understand(input)
    return decide(u, input).map(s => s.name)
  },
  async guard(t) {
    const council = t.kind === 'council_guard'
    // The council's groundTruth is its context JSON + advisor outputs; Check 7 reads the venue clock's
    // upcoming dates out of it and Check 6 reads the clean anchors from `_anchor_values`.
    const groundTruth = council
      ? JSON.stringify({ business_health: { venue_clock: { upcoming_dates: t.upcoming ?? [] } }, available_ground_truth: { _anchor_values: t.anchors } })
      : undefined
    const fixtureGrounding = {
      kind: 'none',
      anchorSet: { figures: t.anchors.map(value => ({ value, label: 'fixture' })), queries: [{ name: 'fixture', ran: true, rows: 1, anchors: [] }], emptyReason: null },
    } as never
    // ASK-QUALITY-2 P1 — the main lane runs guardMainAnswer() BEFORE validate-and-heal, in that order
    // (strategies/main.ts); a refused answer never reaches the healer.
    let mainText: string | null = null
    if (!council) {
      const g = guardMainAnswer({ text: t.raw, question: t.question, grounding: fixtureGrounding, shown: { prose: [t.question], data: t.shownData ?? [] }, upcoming: t.upcoming ?? [] })
      if (g.refused) {
        const vr = g.verification
        return { text: g.text, verdict: 'applied: ' + g.refused + (vr.ran ? ' — ' + (vr.note ?? '').slice(0, 100) : '') }
      }
      mainText = g.text
    }
    const v = await validateAndHeal({
      userMessage: t.question,
      blocks: [],
      rawResponse: t.raw,
      pipelinePath: council ? 'council' : 'main',
      businessId: BID,
      toolsUsed: t.toolsUsed ?? 1,
      groundTruth,
      groundTruthAnchors: council ? JSON.stringify(t.anchors) : undefined,
    })
    // Main: an un-healed answer ships the guard's text (day counts already corrected), as in main.ts.
    const text = v.healed && v.healedText ? v.healedText : (mainText ?? t.raw)
    // verify() runs on every turn and RECORDS — reported beside the grade, never applied here either.
    const ver = verifyAnswer(makeTurnResult(council ? 'council' : 'main', { response: text }), fixtureGrounding, t.question)
    if (!ver.ran) return { text, verdict: 'did not run — ' + ver.reason }
    return { text, verdict: ver.verdict + (ver.verdict === 'ok' ? '' : ' — ' + (ver.note ?? '').slice(0, 120)) }
  },
  render(t) {
    return dropBlocksEchoingAnswer(t.blocks as never, t.answer) as Array<{ type: string; content?: unknown }>
  },
  clock(t) {
    return venueClock(t.tz, new Date(t.at))
  },
  async plan(t) {
    replay.planned = t.planned
    let staged = false
    // The RLS client the lane writes pending_action through — records the write, sends nothing.
    const rls = { from: () => { const q = { update: (row: Record<string, unknown>) => { if (row.pending_action) staged = true; return q }, eq: () => q, then: (res: (v: { error: null }) => unknown) => Promise.resolve({ error: null }).then(res) }; return q } }
    const input = { ...(INPUT(t.message) as Record<string, unknown>), supabase: rls } as never
    const r = await actionPlannerStrategy({
      input,
      understanding: { features: { planTrigger: true } } as never,
      grounding: { kind: 'none', anchorSet: { figures: [], queries: [], emptyReason: 'eval' } } as never,
      strategy: { name: 'action_planner', reason: 'eval' } as never,
    })
    if (!r) return { declined: true, staged, action: null, response: '' }
    const body = (r as unknown as { body: Record<string, unknown> }).body ?? {}
    return { declined: false, staged, action: body.action ?? null, response: String(body.response ?? '') }
  },
  facts(t) {
    switch (t.subject) {
      case 'identity': return JSON.stringify(industryFacts(t.input as never))
      case 'pos': return posReadinessFact(t.input as never)
      case 'weather_tomorrow': {
        const days = groupForecastByVenueDay((t.input as { list: never[] }).list, t.tz, new Date(t.at!))
        const tom = days.find(d => d.day === 'Tomorrow')
        return tom ? JSON.stringify({ day: tom.day, date: tom.date, temp_high_c: tom.temp_high_c, rain_chance: tom.rain_chance }) : '(no tomorrow entry)'
      }
      case 'overview': return SETUP_OVERVIEW_RE.test(String((t.input as { message: string }).message)) ? 'overview' : 'not an overview'
      case 'setup_period': {
        const i = t.input as { message: string; days: number; counts: never }
        const period = setupPeriodAsked(i.message)
        return period ? setupPeriodAnswer(period, buildSetupSteps(i.counts), i.days) : '(not a period question)'
      }
      case 'setup_steps': return JSON.stringify(buildSetupSteps((t.input as { counts: never }).counts).map(st => ({ key: st.key, label: st.label, href: st.href })))  // FIX-ROUND-5 P1 — href added so a step's landing page is checked
    }
  },
  async snapshot(t) {
    // The builder reads through the fake (which really filters, counts and fails); the revenue helpers read
    // `supabaseAdmin` — this file's in-memory table set — so both see the task's rows.
    db.tables.pos_sales = (t.tables.pos_sales ?? []).map(r => ({ ...r }))
    const fake = makeFakeDb(JSON.parse(JSON.stringify(t.tables)), { fail: t.fail })
    const now = new Date(t.at)
    const s = await buildBusinessSnapshot(BID, { db: fake as never, now, tz: t.tz })
    const direct: Record<string, number> = {}
    const win = takingsWindows(t.tz, now)
    for (const key of t.direct ?? []) direct[key] = Math.round((await getRevenueForRange(BID, win[key].start, win[key].end, t.tz)).revenue * 100) / 100
    return { snapshot: s as unknown as Record<string, unknown>, unknown_fields: s.unknown_fields, direct }
  },
  async artifact(t) {
    return runArtifactEvalTask(t)
  },
  async ledger(t) {
    // As the spine runs it: the lane records its tool rows → guardMainAnswer(ledger) → the spine records
    // the grounding (recordGrounding) → the figure map over the text that SHIPS.
    const ledger = new TurnLedger('00000000-0000-4000-8000-000000000013')
    for (const src of t.sources) ledger.record(src)
    const grounding = {
      kind: 'full', ctx: null,
      anchorSet: { figures: t.anchors.map(value => ({ value, label: 'fixture' })), queries: [{ name: 'revenue_today', ran: true, rows: 1, anchors: t.anchors.map(value => ({ value, label: 'fixture' })) }], emptyReason: null },
    } as never
    const g = guardMainAnswer({ text: t.raw, question: t.question, grounding, shown: { prose: [t.question] }, ledger: ledger.numbers() })
    recordGrounding(ledger, grounding, makeTurnResult('main', { response: g.text }))
    const ev = buildTurnEvidence(ledger, g.text, t.question)
    return { text: g.text, figures: (ev?.figures ?? []).map(f => ({ text: f.text, status: f.status, source_ids: f.source_ids })) }
  },
  async revenue(t) {
    db.tables.pos_sales = t.rows.map(r => ({ ...r, business_id: BID }))
    const s = await getRevenueSnapshot(BID, t.date)
    return { revenue: s.revenue, transaction_count: s.transaction_count }
  },
}

/** Baseline recorded in the run log: 12 at 536affd; 15 after P4 (Check 6 anchor parsing); 18/22 after ASK-QUALITY-2 P1 (main lane applies verify's refusal + a control task); 19 after P2 (main-lane day counts); 22/23 after P3 (business-intent routing + a control); 28/29 after P7 (how-to never plans; non-actions stage nothing; 6 tasks); 29/29 after P4 (no hedge over nothing); 34/34 after P8 (derived figures + allergen precision, 5 tasks); 39/39 after FIX-ROUND-3A P5 (what the council is told: industry, POS readiness, venue-day weather, overview routing — 5 tasks); 44/44 after FIX-ROUND-4A P4 (a setup business's period question answers the period, then one step — 5 tasks); 45/45 after FIX-ROUND-4A P7 (no trading-hours step: nothing in Aria can set hours — 1 task); 52/52 after BRAIN-1+3 P3 (snapshot facts = rows and = the canonical helper; every shipped figure carries a ledger source_id; unknown stays unknown in the snapshot and in the answer — 7 tasks, tasks-brain13.ts); 59/59 after BRAIN-8 P4 (artifact numbers only from the ledger, unknown stays unknown, honest statuses, owner-scoped files — 7 tasks, tasks-brain8.ts). A fix raises it; nothing may lower it unannounced. */
const BASELINE_FLOOR = 59

describe('npm run eval:ask', () => {
  it('runs every task through the pipeline and holds the pass^k floor', async () => {
    const k = Number(process.env.ARIA_ASK_EVAL_K ?? '5')
    const report = await runAskEval(ASK_EVAL_TASKS, deps, k)
    const text = formatAskEvalReport(report)
    console.log('\n' + text + '\n')
    const outDir = join(process.cwd(), '.eval-out')
    mkdirSync(outDir, { recursive: true })
    writeFileSync(join(outDir, 'ask-eval.json'), JSON.stringify(report, (_k, v) => (v instanceof RegExp ? String(v) : v), 2))

    // Anti-vacuity: every task produced grades, and no ledger row was sent anywhere real (captured only).
    expect(report.total).toBe(ASK_EVAL_TASKS.length)
    expect(report.tasks.every(t => t.trials.every(tr => tr.grades.length > 0))).toBe(true)
    expect(report.tasks.filter(t => t.flaky).map(t => t.id), 'a deterministic stage gave different answers across trials').toEqual([])

    const floor = Number(process.env.ARIA_ASK_EVAL_FLOOR ?? String(BASELINE_FLOOR))
    expect(report.passK, `pass^${k} ${report.passK}/${report.total} is below the floor of ${floor}`).toBeGreaterThanOrEqual(floor)
  // BRAIN-8 P4 — explicit budget. The run is ~4 s warm, but a COLD run (first transform of the artifact
  // engine's document libraries) measured 5.35 s and tripped vitest's 5 s default: a timeout, not a grade.
  }, 60_000)
})
