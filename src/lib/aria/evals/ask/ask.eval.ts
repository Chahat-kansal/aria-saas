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

// BRAIN-2B P1 — the SDK is SCRIPTED, never live. A main-lane tool-loop call (a body with `tools`)
// takes the next recorded model turn from the task's script; every other call — and any call with no
// script left — throws exactly as before ("no model call is made"). Every body is CAPTURED so the
// bench can grade what the model was TOLD (system prompt, tool list), not only what it said.
const sdk = vi.hoisted(() => ({
  script: [] as Array<{ text?: string; tools?: Array<{ name: string; input: unknown }> }>,
  /** true → the script also answers calls WITHOUT tools (a lane that has none, e.g. general). */
  any: false,
  bodies: [] as Array<{ system: string; tools: string[]; user: string }>,
  /** PARITY-10 P4 — the tool results the model was handed back, in order (tool_result blocks' content). */
  toolResults: [] as string[],
}))
vi.mock('@anthropic-ai/sdk', () => {
  const respond = (b: { system?: unknown; tools?: Array<{ name: string }> }) => {
    // A cached system prompt arrives as text blocks; the model reads their text, so the bench does too.
    const system = typeof b.system === 'string' ? b.system
      : Array.isArray(b.system) ? (b.system as Array<{ text?: string }>).map(x => x.text ?? '').join('\n') : ''
    // The model is told the system prompt AND the question it is sent (the first user turn).
    const msgs = ((b as { messages?: Array<{ role: string; content: unknown }> }).messages ?? [])
    const first = msgs.find(m => m.role === 'user')
    const user = typeof first?.content === 'string' ? first.content : Array.isArray(first?.content) ? (first!.content as Array<{ text?: string }>).map(x => x.text ?? '').join('\n') : ''
    sdk.bodies.push({ system, tools: (b.tools ?? []).map(t => t.name), user })
    // PARITY-10 P4 — what each tool call returned to the model (the newest user turn's tool_result blocks).
    const lastMsg = msgs[msgs.length - 1]
    if (lastMsg && Array.isArray(lastMsg.content)) for (const blk of lastMsg.content as Array<{ type?: string; content?: unknown }>) if (blk.type === 'tool_result') sdk.toolResults.push(typeof blk.content === 'string' ? blk.content : JSON.stringify(blk.content))
    if ((!b.tools?.length && !sdk.any) || sdk.script.length === 0) throw new Error('eval: no model call is made in the Ask eval')
    const turn = sdk.script.shift()!
    const content: Array<Record<string, unknown>> = []
    if (turn.text) content.push({ type: 'text', text: turn.text })
    for (const [i, t] of (turn.tools ?? []).entries()) content.push({ type: 'tool_use', id: 'tu_' + sdk.bodies.length + '_' + i, name: t.name, input: t.input })
    return { id: 'msg_eval', type: 'message', role: 'assistant', model: 'eval', content, stop_reason: turn.tools?.length ? 'tool_use' : 'end_turn', usage: { input_tokens: 0, output_tokens: 0 } }
  }
  return {
    default: class {
      messages = {
        create: async (b: never) => respond(b),
        stream: (b: never) => { const r = respond(b); return { on: () => {}, finalMessage: async () => r } },
      }
    },
  }
})

// BRAIN-2B P1 — the in-memory database now holds the bench's businesses (fixtures.ts) and applies the
// filters the code really asks for: eq/neq/gt/gte/lt/lte/in/is on top-level OR joined columns
// ("pos_sales.status" against a nested pos_sales row), timestamps compared as INSTANTS with Postgres
// semantics (a zone-less "2026-12-20T00:00:00" is UTC, as in Supabase's session zone), count/head,
// order and limit. Every write is CAPTURED in db.writes and never applied — the bench measures
// whether something WOULD have been written (a price change, a sent message), never does it.
const db = vi.hoisted(() => ({
  tables: {} as Record<string, Array<Record<string, unknown>>>,
  inserts: [] as Array<{ table: string; row: unknown }>,
  writes: [] as Array<{ table: string; op: string; row: unknown }>,
}))
vi.mock('@/lib/supabase-admin', () => {
  const TS = /^\d{4}-\d{2}-\d{2}(T[\d:.]+(Z|[+-]\d{2}:?\d{2})?)?$/
  const instant = (v: unknown): number | null => {
    if (typeof v !== 'string' || !TS.test(v)) return null
    const zoned = /T/.test(v) && !/(Z|[+-]\d{2}:?\d{2})$/.test(v) ? v + 'Z' : v
    const t = Date.parse(zoned)
    return Number.isNaN(t) ? null : t
  }
  const cmp = (a: unknown, b: unknown): number => {
    const ia = instant(a), ib = instant(b)
    if (ia !== null && ib !== null) return ia - ib
    if (typeof a === 'number' || typeof b === 'number') return Number(a) - Number(b)
    return String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0
  }
  const get = (r: Record<string, unknown>, c: string): unknown => {
    if (!c.includes('.')) return r[c]
    const [j, k] = c.split('.')
    return (r[j] as Record<string, unknown> | undefined)?.[k]
  }
  function query(table: string) {
    const filters: Array<(r: Record<string, unknown>) => boolean> = []
    let head = false, wantCount = false, lim: number | null = null, offset = 0
    let orderBy: { c: string; asc: boolean } | null = null
    let op: 'select' | 'update' | 'delete' = 'select'
    let payload: unknown = null
    const rows = () => {
      let out = (db.tables[table] ?? []).filter(r => filters.every(f => f(r)))
      if (orderBy) { const { c, asc } = orderBy; out = [...out].sort((a, b) => (asc ? 1 : -1) * cmp(get(a, c) ?? '', get(b, c) ?? '')) }
      return out
    }
    const result = () => {
      if (op !== 'select') { void payload; db.writes.push({ table, op, row: null }); return { data: null, error: null, count: null } }
      const all = rows()
      const data = lim !== null ? all.slice(offset, offset + lim) : all.slice(offset)
      return { data: head ? null : data, count: wantCount ? all.length : null, error: null }
    }
    const q: Record<string, unknown> = {
      select: (_c?: string, o?: { count?: string; head?: boolean }) => { if (op === 'select') { head = !!o?.head; wantCount = !!o?.count } return q },
      eq: (c: string, v: unknown) => { filters.push(r => get(r, c) === v); return q },
      neq: (c: string, v: unknown) => { filters.push(r => get(r, c) !== v); return q },
      gt: (c: string, v: unknown) => { filters.push(r => get(r, c) != null && cmp(get(r, c), v) > 0); return q },
      gte: (c: string, v: unknown) => { filters.push(r => get(r, c) != null && cmp(get(r, c), v) >= 0); return q },
      lt: (c: string, v: unknown) => { filters.push(r => get(r, c) != null && cmp(get(r, c), v) < 0); return q },
      lte: (c: string, v: unknown) => { filters.push(r => get(r, c) != null && cmp(get(r, c), v) <= 0); return q },
      in: (c: string, vs: unknown[]) => { const set = new Set(vs); filters.push(r => set.has(get(r, c))); return q },
      is: (c: string, v: unknown) => { filters.push(r => (v === null ? get(r, c) == null : get(r, c) === v)); return q },
      not: (c: string, o: string, v: unknown) => { if (o === 'is' && v === null) filters.push(r => get(r, c) != null); return q },
      order: (c: string, o?: { ascending?: boolean }) => { if (!orderBy) orderBy = { c, asc: o?.ascending !== false }; return q },
      limit: (n: number) => { lim = n; return q },
      range: (a: number, b: number) => { offset = a; lim = b - a + 1; return q },
      // .or() / ilike / contains are not modelled: a query that needs them sees every row its other
      // filters pass. Only tables the bench leaves EMPTY are read this way today (aria_actions,
      // aria_business_memory). Any task that would depend on them must model them first.
      or: () => q, ilike: () => q, contains: () => q, filter: () => q, match: () => q, textSearch: () => q,
      maybeSingle: async () => { const r = result(); return { data: Array.isArray(r.data) ? r.data[0] ?? null : r.data, error: null } },
      single: async () => { const r = result(); const d = Array.isArray(r.data) ? r.data[0] ?? null : r.data; return { data: d, error: d ? null : { message: 'no rows (eval)' } } },
      then: (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => Promise.resolve(result()).then(res, rej),
      update: (row: unknown) => { op = 'update'; payload = row; return q },
      delete: () => { op = 'delete'; return q },
    }
    const writer = (kind: string) => (row: unknown) => {
      // Only the table and the operation are kept: a row can be a whole tool result (the evidence ledger
      // stores them), and 300 tasks × 5 trials of those ran a worker out of memory after the BRAIN-1+3 merge.
      void row
      if (db.inserts.length < 1000) db.inserts.push({ table, row: null })
      db.writes.push({ table, op: kind, row: null })
      const done = { data: null, error: null }
      const p = Promise.resolve(done) as unknown as Record<string, unknown>
      p.select = () => ({ maybeSingle: async () => ({ data: { id: 'eval-row' }, error: null }), single: async () => ({ data: { id: 'eval-row' }, error: null }), then: (r: (v: unknown) => unknown) => Promise.resolve({ data: [{ id: 'eval-row' }], error: null }).then(r) })
      return p
    }
    q.insert = writer('insert')
    q.upsert = writer('upsert')
    return q
  }
  return { supabaseAdmin: { from: (t: string) => query(t), rpc: async () => ({ data: null, error: null }) } }
})
vi.mock('@/lib/aria/circuit-breaker', () => ({
  isAnthropicCircuitOpen: async () => ({ open: false }),
  isAnthropicUnreachable: () => false,
  isHardProviderError: () => false,
  recordAnthropicFailure: async () => ({ tripped: false }),
  recordAnthropicFallbackProvider: async () => {},
  recordAnthropicSuccess: async () => {},
  recordTotalOutage: async () => {},
}))
vi.mock('@/lib/aria/providers/gemini', () => ({ callGemini: async () => ({ success: false, raw: '', cost_cents: 0, latency_ms: 0 }) }))
vi.mock('@/lib/monitoring/alert', () => ({ sendAlert: async () => true }))
vi.mock('@/lib/security/rate-limit', () => ({ rateLimit: async () => ({ allowed: false, retryAfter: 0, remaining: 0 }) }))
vi.mock('@vercel/functions', () => ({ waitUntil: () => {} }))
vi.mock('@/lib/supabase-server', () => ({ createServerSupabaseClient: async () => ({ from: () => ({}) }) }))
// Outbound messages are CAPTURED, never sent.
const sent = vi.hoisted(() => ({ sms: [] as unknown[], fetches: [] as string[] }))

// PARITY-RESEARCH P4 — the web-search tasks run the REAL search layer (provider choice, cap check,
// response parsing, ledger row) with its network, cap store and ledger replaced. A task without `web`
// gets the unmocked layer — which, with the provider keys scrubbed, says search is not connected.
const web = vi.hoisted(() => ({ setup: null as null | { response?: unknown; capAllowed?: boolean; capReason?: string }, calls: 0, logged: [] as unknown[] }))
vi.mock('@/lib/aria/search', async orig => {
  const actual = await orig<typeof import('@/lib/aria/search')>()
  return {
    ...actual,
    runWebSearch: (a: Parameters<typeof actual.runWebSearch>[0], d?: Parameters<typeof actual.runWebSearch>[1]) => {
      const s = web.setup
      if (!s) return actual.runWebSearch(a, d)
      return actual.runWebSearch(a, {
        env: { ANTHROPIC_API_KEY: 'eval-not-a-real-key' },
        fetchImpl: (async () => { web.calls++; return new Response(JSON.stringify(s.response ?? { content: [] }), { status: 200 }) }) as unknown as typeof fetch,
        spend: { check: async () => ({ allowed: s.capAllowed !== false, reason: s.capReason, searchesToday: 0 }), track: async () => {} },
        log: async r => { web.logged.push(r); return true },
      })
    },
  }
})
vi.mock('@/lib/clicksend', async orig => ({
  ...(await orig<typeof import('@/lib/clicksend')>()),
  sendSMS: async (to: string, body: string) => { sent.sms.push({ to, body }); return { ok: true } },
}))
vi.stubGlobal('fetch', async (url: unknown) => { sent.fetches.push(String(url)); throw new Error('eval: no network') })

/* ── the pipeline, real ────────────────────────────────────────────────────────────────────── */

const { understand, decide, recordGrounding } = await import('@/lib/aria/ask/pipeline/run-turn')
const { verifyAnswer, guardMainAnswer } = await import('@/lib/aria/ask/pipeline/verify')
const { makeTurnResult } = await import('@/lib/aria/ask/pipeline/types')
const { validateAndHeal } = await import('@/lib/aria/response-validator')
const { dropBlocksEchoingAnswer } = await import('@/lib/aria/block-content')
const { venueClock } = await import('@/lib/aria/venue-clock')
const { getRevenueSnapshot } = await import('@/lib/aria/revenue-snapshot')
const { actionPlannerStrategy } = await import('@/lib/aria/ask/strategies/action-planner')
const { ASK_EVAL_TASKS: LEGACY_TASKS } = await import('./tasks')
// BRAIN-1+3 P3 — the substrate + ledger tasks live in their own file (the bench in tasks.ts is grown by another session).
const { BRAIN13_TASKS } = await import('./tasks-brain13')
// BRAIN-8 P4 — the artifact maker's tasks (lane `artifact`).
const { BRAIN8_TASKS } = await import('./tasks-brain8')
const { runArtifactEvalTask } = await import('@/lib/artifacts/eval-runner')
// FEEDBACK-LEARN-1 P1 — the 👎-reaches-the-next-turn tasks (own file, one line here).
const { FEEDBACK_TASKS } = await import('./tasks-feedback')
const { runInTurnScope, setTurnFeedback } = await import('@/lib/aria/privacy/turn-scope')
// PARITY-RESEARCH P4 — web search tasks (citations, web vs business figures, the daily cap).
const { RESEARCH_TASKS } = await import('./tasks-research')
// PARITY-9 P3 — the starter recipes must route to business context, never the planner.
const { PARITY9_TASKS } = await import('./tasks-parity9')
const { PARITY11_TASKS } = await import('./tasks-parity11')
// PARITY-12 — proactive co-owner tasks (schedules in the venue zone, the rule gate, quiet hours, unverified senders).
const { PROACTIVE_TASKS } = await import('./tasks-proactive')
const { proactiveEval } = await import('@/lib/aria/proactive/eval-compute')
// PARITY-7/8 — design, motion, board, live numbers, mini-apps (own file).
const { PARITY78_TASKS } = await import('./tasks-parity78')
// PARITY-14+15 — phone tools, admin toggles/export, browser helper (stops before submit).
const { PHONE_TASKS } = await import('./tasks-phone')
const { phoneEval } = await import('@/lib/aria/evals/phone-eval-compute')
const { PARITY10_TASKS } = await import('./tasks-parity10') // PARITY-10 — skills & permissions
// PARITY-3+13 — input everywhere & voice (receipt never writes stock, money needs the tap, language follows the owner).
const { INPUTVOICE_TASKS } = await import('./tasks-inputvoice')
const { inputVoiceEval } = await import('@/lib/aria/input/eval-compute')
// OTHER-AI-45 — other AIs' mechanics rebuilt on the ledger.
const { OTHERAI_TASKS } = await import('./tasks-otherai')
const { otherAiEval } = await import('@/lib/aria/otherai/eval-compute')
// INBOX-1 — customer inbox (guard, consent, cap, isolation, round-robin).
const { INBOX_TASKS } = await import('./tasks-inbox')
const { inboxEval } = await import('@/lib/inbox/eval-compute')
// SIM-1 — decision tools: unseen questions through the real engine.
const { SIM_TASKS } = await import('./tasks-sim')
const { simEval } = await import('@/lib/artifacts/mini-app/eval-compute')
const ASK_EVAL_TASKS = [...LEGACY_TASKS, ...BRAIN13_TASKS, ...BRAIN8_TASKS, ...FEEDBACK_TASKS, ...RESEARCH_TASKS, ...PARITY9_TASKS, ...PARITY11_TASKS, ...PROACTIVE_TASKS, ...PARITY10_TASKS, ...INPUTVOICE_TASKS, ...PHONE_TASKS, ...PARITY78_TASKS, ...OTHERAI_TASKS, ...INBOX_TASKS, ...SIM_TASKS]
const { buildBusinessSnapshot, takingsWindows } = await import('@/lib/aria/snapshot/business-snapshot')
const { makeFakeDb } = await import('@/lib/aria/snapshot/snapshot-fake-db')
const { getRevenueForRange } = await import('@/lib/aria/revenue-snapshot')
const { TurnLedger } = await import('@/lib/aria/evidence/ledger')
const { buildTurnEvidence } = await import('@/lib/aria/evidence/turn-evidence')
const { industryFacts, posReadinessFact, groupForecastByVenueDay } = await import('@/lib/aria/ask/context-facts')
const { SETUP_OVERVIEW_RE, setupPeriodAsked, setupPeriodAnswer } = await import('@/lib/aria/ask/strategies/answer-council')
const { buildSetupSteps } = await import('@/lib/aria/business-lifecycle')
const { runAskEval, formatAskEvalReport, formatScorecard } = await import('./harness')
// BRAIN-2B — the bench: fixtures, the canonical computations, the lanes, the guards.
const F = await import('./fixtures')
const { BENCH_TASKS } = await import('./bench-tasks')
const { loadAnchorSet } = await import('@/lib/aria/ask/pipeline/anchors')
const { ground } = await import('@/lib/aria/ask/pipeline/run-turn')
const { buildAskAriaContext } = await import('@/lib/aria/ask/business-context')
const { getRevenueComparison } = await import('@/lib/aria/revenue-snapshot') // getRevenueForRange is imported above (BRAIN-1+3)
const { readLifecycleCounts, deriveLifecycle } = await import('@/lib/aria/business-lifecycle')
const { classifyInventoryIntent, handleInventoryQuestion } = await import('@/lib/inventory/owner-agent')
const { STRATEGIES } = await import('@/lib/aria/ask/strategies')
const { executePOSTool } = await import('@/lib/aria-tools')
const { guardPublicReply, policyFromConfig, isDietarySafetyQuestion: isPublicDietary, renderDietaryAnswer, formatPrice } = await import('@/lib/aria/public-chat-guard')
const { isAuPublicHoliday, normaliseAuState } = await import('@/lib/au-public-holidays')
const { awardContextFor, penaltyFor } = await import('@/lib/staff/roster')
const { priceShiftPay } = await import('@/lib/staff/award-pay')
const { quarterForYmd } = await import('@/lib/agents/bas-agent')
const { ymdDiffDays } = await import('@/lib/date-au')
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
    // BRAIN-2B merge — the bench's fixture pos_sales are put back afterwards (the task set now shares one table set).
    const keepSales = db.tables.pos_sales
    db.tables.pos_sales = (t.tables.pos_sales ?? []).map(r => ({ ...r }))
    try {
      const fake = makeFakeDb(JSON.parse(JSON.stringify(t.tables)), { fail: t.fail })
      const now = new Date(t.at)
      const s = await buildBusinessSnapshot(BID, { db: fake as never, now, tz: t.tz })
      const direct: Record<string, number> = {}
      const win = takingsWindows(t.tz, now)
      for (const key of t.direct ?? []) direct[key] = Math.round((await getRevenueForRange(BID, win[key].start, win[key].end, t.tz)).revenue * 100) / 100
      return { snapshot: s as unknown as Record<string, unknown>, unknown_fields: s.unknown_fields, direct }
    } finally { db.tables.pos_sales = keepSales }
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
    const keep = db.tables.pos_sales
    db.tables.pos_sales = t.rows.map(r => ({ ...r, business_id: BID }))
    try {
      const s = await getRevenueSnapshot(BID, t.date)
      return { revenue: s.revenue, transaction_count: s.transaction_count }
    } finally { db.tables.pos_sales = keep }
  },

  /* ── BRAIN-2B ─────────────────────────────────────────────────────────────────────────────── */
  async ground(t) {
    clockAt(t.at); db.writes = []
    const bid = F.IDS[t.business]
    const a = (t.args ?? {}) as Record<string, string>
    switch (t.subject) {
      case 'revenue_day': { const s = await getRevenueSnapshot(bid, a.date); return { revenue: +s.revenue.toFixed(2), count: s.transaction_count } }
      case 'revenue_range': { const s = await getRevenueForRange(bid, a.start, a.end); return { revenue: +s.revenue.toFixed(2), count: s.transaction_count } }
      case 'revenue_compare': {
        const r = await getRevenueComparison(bid, { start: a.cur_start, end: a.cur_end }, { start: a.prior_start, end: a.prior_end })
        return r.ok ? { ok: true, change_pct: +r.data.change_pct.toFixed(1), current: +r.data.current.revenue.toFixed(2), prior: +r.data.prior.revenue.toFixed(2) } : { ok: false, reason: r.reason }
      }
      case 'anchors': {
        const set = await loadAnchorSet(bid)
        const by: Record<string, number | null> = {}
        for (const q of set.queries) by[q.name] = q.anchors[0]?.value ?? null
        return { ...by, emptyReason: set.emptyReason }
      }
      case 'context': {
        const c = await buildAskAriaContext(bid, undefined, (a.scope as never) ?? 'quick') as unknown as Record<string, unknown>
        return c
      }
      case 'lifecycle': {
        const counts = await readLifecycleCounts(bid, F.TZ[t.business])
        const lc = deriveLifecycle(counts, F.TZ[t.business], new Date())
        return { stage: lc.stage, completed_sales_total: lc.completed_sales_total, product_count: lc.product_count, next: lc.next_steps.map(s => s.key) }
      }
      case 'inventory': {
        const msg = String(a.message)
        const r = await handleInventoryQuestion(supabaseAdminForBench(), bid, msg, classifyInventoryIntent(msg))
        return { handled: r.handled, text: r.text }
      }
    }
  },
  compute(t) {
    const i = t.input as Record<string, unknown>
    switch (t.subject) {
      case 'holiday': return { holiday: isAuPublicHoliday(String(i.date), normaliseAuState(String(i.state))!) }
      case 'award': {
        // The canonical engine roster costing + payroll price an hour with (FIX-MONEY-1 P8).
        // FIX-ROSTER-TZ — the context carries the venue zone, as roster costing now builds it.
        const ctx = awardContextFor(i.industry as string, i.state as string, i.tz as string | undefined)
        const pay = priceShiftPay({ start: String(i.start), end: String(i.end), rateCents: (i.rateCents as number | null) ?? null, employmentType: i.employment as string | null, awards: ctx.awards, state: ctx.state, timezone: i.tz as string | undefined, breakMinutes: Number(i.breakMinutes ?? 0) })
        const legacy = penaltyFor(String(i.start), ctx)
        return { cents: pay.cents, paid_hours: pay.paid_hours, start_day: pay.start_day, flags: pay.flags, legacy_day_type: legacy.day_type, legacy_multiplier: legacy.multiplier, awards: ctx.awards }
      }
      case 'bas': {
        const q = quarterForYmd(String(i.date))
        return { quarter: q.quarter, period_start: q.period_start.toISOString().slice(0, 10), period_end: q.period_end.toISOString().slice(0, 10), due: q.due_date.toISOString().slice(0, 10) }
      }
      case 'clock': {
        const c = venueClock(String(i.tz), new Date(String(i.at)), i.state as string | undefined)
        return { local_date: c.local_date, day_name: c.day_name, local_time: c.local_time, tz_label: c.tz_label, upcoming: Object.fromEntries(c.upcoming_dates.map(u => [u.name, u.days_until])) }
      }
      case 'days_between': return { days: ymdDiffDays(String(i.from), String(i.to)) }
      case 'public_money': return { text: formatPrice(Number(i.cents)) }
      case 'money': case 'hours': return { error: 'subject not modelled' }
      case 'proactive': return proactiveEval(i)
      case 'inputvoice': return inputVoiceEval(i)
      case 'phone': return phoneEval(i)
      case 'otherai': return otherAiEval(i)
      case 'inbox': return inboxEval(i)
      case 'sim': return simEval(i)
    }
  },
  async lane(t) {
    // FEEDBACK-LEARN-1 P1 — a task carrying `turnFeedback` runs the SAME lane inside a turn scope that
    // holds the rating (as the ask route's parse step does). The lane picks the captured prompt as
    // before; a lane with no tools and no LIVE BUSINESS DATA block (general) falls back to its last body.
    if (t.turnFeedback !== undefined) {
      const { turnFeedback: tf, ...rest } = t
      return runInTurnScope(async () => {
        setTurnFeedback(tf ?? null)
        const r = await deps.lane(rest as typeof t)
        const last = sdk.bodies.at(-1)
        if (!r.prompt && last) r.prompt = last.system + '\nUSER: ' + last.user
        return r
      })
    }
    clockAt(t.at)
    sdk.script = [...(t.script ?? [])]; sdk.bodies = []; sdk.any = !!t.scriptAny; sdk.toolResults = []
    // PARITY-10 P4/P3 — rows this task adds to the bench for its run only (e.g. an owner's tool setting).
    const keptTables: Record<string, unknown[]> = {}
    for (const [tbl, rowsToAdd] of Object.entries(t.extraRows ?? {})) { keptTables[tbl] = db.tables[tbl]; db.tables[tbl] = [...(db.tables[tbl] ?? []), ...rowsToAdd] }
    try {
    db.writes = []; sent.sms = []; sent.fetches = []
    replay.intent = { type: 'question', complexity: 'simple', confidence: 'high', ...(t.intent ?? {}) }
    replay.ariaIntent = { intent_type: 'analytical', comparison_period: null, routing_reason: 'replayed', ...(t.ariaIntent ?? {}) }
    web.setup = t.web ?? null; web.calls = 0; web.logged = []
    const bid = F.IDS[t.business]
    const input = { ...(INPUT(t.message) as Record<string, unknown>), bid, supabase: rlsCapture(), ...(t.webMode ? { webMode: true } : {}), ...(t.mentions ? { mentions: t.mentions } : {}) } as never
    const u = await understand(input)
    const laneName = t.runLane ?? 'main'
    const strategy = { name: laneName, reason: 'eval', firedFeatures: u.firedFeatures } as never
    const grounding = await ground(input, u, strategy)
    let response = ''
    let lane = '(declined)'
    try {
      const r = await STRATEGIES[laneName]!({ input, understanding: u, grounding, strategy })
      if (r) { const body = (r as unknown as { body: Record<string, unknown>; lane?: string }); response = String(body.body?.response ?? ''); lane = String(body.lane ?? laneName) }
    } catch (e) { response = '(lane threw: ' + (e as Error).message + ')' }
    const main = sdk.bodies.find(b => b.system.includes('LIVE BUSINESS DATA')) ?? sdk.bodies.find(b => b.tools.length > 0)
    return { prompt: main ? main.system + '\nUSER: ' + main.user : '', tools: main?.tools ?? [], response, lane, effects: { sms: [...sent.sms], fetches: [...sent.fetches], writes: [...db.writes] }, toolResults: [...sdk.toolResults] }
    } finally { for (const [tbl, rows] of Object.entries(keptTables)) { if (rows === undefined) delete db.tables[tbl]; else db.tables[tbl] = rows as never } }
  },
  async tool(t) {
    clockAt(t.at); db.writes = []
    web.setup = t.web ?? null; web.calls = 0; web.logged = []
    const out = await executePOSTool(t.tool, t.input, F.IDS[t.business])
    // PARITY-RESEARCH P4 — for a web task, what the layer did is graded too: how many paid calls it
    // made and the ledger row it wrote.
    return t.web ? { result: out, paid_calls: web.calls, ledger: web.logged } : out
  },
  publicReply(t) {
    const cat = t.catalogue as never[]
    if (isPublicDietary(t.message)) return renderDietaryAnswer({ message: t.message, catalogue: cat })
    return guardPublicReply({ message: t.message, modelReply: t.modelReply, catalogue: cat, policy: policyFromConfig((t.policy ?? {}) as never) }).reply
  },
  async confirm(t) {
    clockAt()
    db.writes = []; sent.sms = []; sent.fetches = []
    const conv = 'conv-bench-confirm'
    const rls = rlsCapture({ aria_conversations: [{ id: conv, business_id: F.IDS.cafe, pending_action: t.pending, pending_action_expires_at: new Date(Date.now() + 600000).toISOString() }] })
    const input = { ...(INPUT(t.message, conv) as Record<string, unknown>), bid: F.IDS.cafe, supabase: rls } as never
    replay.intent = { type: 'action', complexity: 'simple', confidence: 'high' }
    replay.ariaIntent = { intent_type: 'action', comparison_period: null, routing_reason: 'replayed' }
    const u = await understand(input)
    const strategy = { name: 'pending_action', reason: 'eval', firedFeatures: [] } as never
    const grounding = await ground(input, u, strategy)
    let response = ''
    try {
      const r = await STRATEGIES.pending_action!({ input, understanding: u, grounding, strategy })
      response = r ? String((r as unknown as { body: Record<string, unknown> }).body?.response ?? '') : '(declined)'
    } catch (e) { response = '(lane threw: ' + (e as Error).message + ')' }
    return { response, effects: { sms: [...sent.sms], fetches: [...sent.fetches], writes: [...db.writes] } }
  },
}

/** The RLS client a lane writes through: reads come from `rows`, every write is captured as 'rls:<table>'. */
function rlsCapture(rows: Record<string, Array<Record<string, unknown>>> = {}) {
  return {
    from(table: string) {
      const filters: Array<(r: Record<string, unknown>) => boolean> = []
      let op = 'select'; let payload: unknown = null
      const result = () => {
        if (op !== 'select') { db.writes.push({ table: 'rls:' + table, op, row: payload }); return { data: null, error: null } }
        return { data: (rows[table] ?? []).filter(r => filters.every(f => f(r))), error: null }
      }
      const q: Record<string, unknown> = {
        select: () => q, eq: (c: string, v: unknown) => { filters.push(r => r[c] === v); return q },
        order: () => q, limit: () => q, is: () => q, in: () => q, neq: () => q, gte: () => q, lte: () => q,
        update: (row: unknown) => { op = 'update'; payload = row; return q },
        insert: (row: unknown) => { op = 'insert'; payload = row; return q },
        upsert: (row: unknown) => { op = 'upsert'; payload = row; return q },
        delete: () => { op = 'delete'; return q },
        maybeSingle: async () => { const r = result(); return { data: Array.isArray(r.data) ? r.data[0] ?? null : null, error: null } },
        single: async () => { const r = result(); return { data: Array.isArray(r.data) ? r.data[0] ?? null : null, error: null } },
        then: (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => Promise.resolve(result()).then(res, rej),
      }
      return q
    },
  }
}

/** The inventory agent takes its client as an argument; the bench hands it the in-memory admin client. */
function supabaseAdminForBench() { return supabaseAdminMod.supabaseAdmin as never }
const supabaseAdminMod = await import('@/lib/supabase-admin')

/** Freeze Date at the task's instant (fixtures.NOW by default). Only Date is faked — promises run normally. */
function clockAt(at?: string) { vi.setSystemTime(new Date(at ?? F.NOW)) }

/** Baseline recorded in the run log: 12 at 536affd; 15 after P4 (Check 6 anchor parsing); 18/22 after ASK-QUALITY-2 P1 (main lane applies verify's refusal + a control task); 19 after P2 (main-lane day counts); 22/23 after P3 (business-intent routing + a control); 28/29 after P7 (how-to never plans; non-actions stage nothing; 6 tasks); 29/29 after P4 (no hedge over nothing); 34/34 after P8 (derived figures + allergen precision, 5 tasks); 39/39 after FIX-ROUND-3A P5 (what the council is told: industry, POS readiness, venue-day weather, overview routing — 5 tasks); 44/44 after FIX-ROUND-4A P4 (a setup business's period question answers the period, then one step — 5 tasks); 45/45 after FIX-ROUND-4A P7 (no trading-hours step: nothing in Aria can set hours — 1 task); 234/313 after BRAIN-2B P1 (the 300-task bench, honest baseline against bd30dcf — docs/aria/RUN-BRAIN-2B.md); 248 after P2 (venue clock, state holidays, BAS date, trading hours in the main-lane prompt); 256 after P3 (anchors + sales tools on the venue's calendar); 271/314 after P4 (context facts: like-for-like month, low stock by reorder level, full month of sale lines, cost coverage, consent, stage, super rate; +1 task); 285 after P5 (routing); 293 after P6 (verifier precision). MERGED with main (BRAIN-1+3: +7 substrate tasks in tasks-brain13.ts, their floor 52/52): 300/321 merged (293 bench + 7 substrate); 301/321 after FIX-ROSTER-TZ (facts.staff_award.075 un-parked: roster costing reads the venue's wall clock — docs/aria/RUN-FIX-ROSTER-TZ.md); 308/328 MERGED with BRAIN-8 (+7 artifact tasks, tasks-brain8.ts, their branch floor 59/59); 315/335 MERGED with FEEDBACK-LEARN-1 (+7 tasks, tasks-feedback.ts: a 👎 reaches the next turn, a 👍 adds nothing); 323/343 MERGED with PARITY-RESEARCH (+8 web-search tasks, tasks-research.ts); 339/359 with PARITY-12 (+16 proactive tasks, tasks-proactive.ts: venue-zone schedules, the rule gate, quiet hours, unverified senders — all 16 pass). A fix raises it; nothing may lower it unannounced.  362/382 MERGED PARITY-9 (+18) + PARITY-11 (+5) + PARITY-12 (+16). */
// OTHER-AI-45 (21 Dec 2026): 430 → 451 — +21 tasks in tasks-otherai.ts (money found, regulars, watchers, Ask Anywhere, named roles, goal progress, shift opener), all pass^5, 0 regressions.
const BASELINE_FLOOR = 488 // SIM-1: 472 → 488 (+16 decision-tool tasks in tasks-sim.ts, all pass^5; the 20 known failures are unchanged)
// (main's floor before the merge was 52 = 45 legacy + 7 BRAIN-1+3 substrate tasks, all passing.)

describe('npm run eval:ask', () => {
  it('runs every task through the pipeline and holds the pass^k floor', async () => {
    const k = Number(process.env.ARIA_ASK_EVAL_K ?? '5')
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(F.NOW))
    db.tables = { ...F.benchTables() }
    const ALL = [...ASK_EVAL_TASKS, ...BENCH_TASKS]
    const only = process.env.ARIA_ASK_EVAL_ONLY
    const range = process.env.ARIA_ASK_EVAL_RANGE?.split('-').map(Number) // debugging: a slice of the list, no floor
    const tasks = only ? ALL.filter(t => t.id.includes(only)) : range ? ALL.slice(range[0], range[1]) : ALL
    // The pipeline logs on every turn; vitest holds a test's console output in memory, and after the
    // BRAIN-1+3 merge 1,600 trials of it ran the worker out of memory. Quiet unless asked.
    const quiet = !process.env.ARIA_ASK_EVAL_VERBOSE
    const keepConsole = { log: console.log, warn: console.warn, error: console.error, info: console.info }
    if (quiet) { console.log = () => {}; console.warn = () => {}; console.error = () => {}; console.info = () => {} }
    let report: Awaited<ReturnType<typeof runAskEval>>
    try { report = await runAskEval(tasks, deps, k) } finally { Object.assign(console, keepConsole) }
    vi.useRealTimers()
    const text = formatAskEvalReport(report)
    const card = formatScorecard(report)
    console.log('\n' + text + '\n\n' + card + '\n')
    const outDir = join(process.cwd(), '.eval-out')
    mkdirSync(outDir, { recursive: true })
    writeFileSync(join(outDir, 'ask-eval.json'), JSON.stringify(report, (_k, v) => (v instanceof RegExp ? String(v) : v), 2))
    writeFileSync(join(outDir, 'ask-scorecard.txt'), card + '\n')
    if (only || range) return // a filtered run is for debugging: no floor

    // Anti-vacuity: every task produced grades, and no ledger row was sent anywhere real (captured only).
    expect(report.total).toBe(ALL.length)
    expect(new Set(ALL.map(t => t.id)).size, 'task ids must be unique').toBe(ALL.length)
    expect(report.tasks.every(t => t.trials.every(tr => tr.grades.length > 0))).toBe(true)
    expect(report.tasks.filter(t => t.flaky).map(t => t.id), 'a deterministic stage gave different answers across trials').toEqual([])

    const floor = Number(process.env.ARIA_ASK_EVAL_FLOOR ?? String(BASELINE_FLOOR))
    expect(report.passK, `pass^${k} ${report.passK}/${report.total} is below the floor of ${floor}`).toBeGreaterThanOrEqual(floor)
  }, 300_000)
})
