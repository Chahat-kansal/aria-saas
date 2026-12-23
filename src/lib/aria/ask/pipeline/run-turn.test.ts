import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { ClassifiedIntent } from '@/lib/aria/ask/intent'
import type { AriaIntent } from '@/lib/aria/ask/aria-intent'
import type { TurnAnchorSet, TurnGrounding } from './types'

// MIND-1 (24 Dec 2026): this file pins the lanes as they are with one mind OFF, which stays a supported switch and is
// still how "Think it through" runs. The routes with it ON are pinned in src/lib/aria/ask/pipeline/one-mind-routing.test.ts.
process.env.ARIA_ONE_MIND = 'off'


/**
 * M17 PHASE 2 — THE SPINE, DRIVEN BY RUNNING IT.
 *
 * ⚠️ Every assertion CALLS a stage function or `runTurn` itself. Nothing here asserts that a module
 * imports another module.
 *
 * The two classifiers are mocked because they are network calls; ⚠️ THEY ARE STILL BOTH CALLED, and
 * one test asserts exactly that — the pair being unreconciled is the fault M19 fixes, and a spine
 * that quietly dropped one would have changed behaviour while claiming not to.
 */

const classifyIntent = vi.fn()
const classifyAriaIntent = vi.fn()
const detectOutputFormat = vi.fn((..._a: unknown[]) =>
  ({ wants_download: false, wants_chart: false, wants_table: false, wants_comparison: false }))

vi.mock('@/lib/aria/ask/intent', () => ({
  classifyIntent: (...a: unknown[]) => classifyIntent(...a) as unknown,
  detectOutputFormat: (...a: unknown[]) => detectOutputFormat(...a) as unknown,
}))
vi.mock('@/lib/aria/ask/aria-intent', () => ({
  classifyAriaIntent: (...a: unknown[]) => classifyAriaIntent(...a) as unknown,
}))

/**
 * ⚠️ M18 PHASE 1 — `loadAnchorSet` IS THE ONE PART OF `ground()` THAT TOUCHES THE DATABASE, and
 * `act()` / `runTurn()` now reach it on every figure-bearing lane. Only that export is replaced:
 * `ANCHOR_PLAN` and `emptyAnchorSet` stay REAL, so the lane-by-lane decision and the empty-set rule
 * are the production ones in every test below. The real loader is exercised against mocked database
 * and revenue modules in `ground.test.ts`.
 */
vi.mock('./anchors', async orig => ({
  ...(await orig<typeof import('./anchors')>()),
  loadAnchorSet: async (): Promise<TurnAnchorSet> => ({
    figures: [{ value: 22.5, label: 'Completed sales, today.' }],
    queries: [{ name: 'revenue_today', ran: true, rows: 3, anchors: [{ value: 22.5, label: 'Completed sales, today.' }] }],
    emptyReason: null,
  }),
}))

const { understand, decide, ground, act, verify, runTurn, assertRegistryComplete } = await import('./run-turn')
const { LANE_NAMES, makeTurnResult } = await import('./types')
type LaneName = (typeof LANE_NAMES)[number]

const INTENT = (over: Partial<ClassifiedIntent> = {}) =>
  ({ type: 'question', complexity: 'simple', confidence: 0.9, ...over }) as ClassifiedIntent
const ARIA = (over: Partial<AriaIntent> = {}) =>
  ({ intent_type: 'analytical', comparison_period: null, routing_reason: 'r', ...over }) as AriaIntent

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const INPUT = (over: Record<string, any> = {}) => ({
  req: new Request('http://localhost/api/aria/ask', { method: 'POST' }),
  bid: 'b1',
  userId: 'u1',
  supabase: {} as never,
  message: 'hello',
  conversationId: null,
  attachments: [],
  clientMessages: [],
  noticeRef: null,
  branchIntent: { mode: 'append' as const },
  ...over,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
}) as any

async function understandingFor(message: string, intent = INTENT(), aria = ARIA(), over = {}) {
  classifyIntent.mockResolvedValue(intent)
  classifyAriaIntent.mockResolvedValue(aria)
  return understand(INPUT({ message, ...over }))
}

beforeEach(() => {
  classifyIntent.mockReset()
  classifyAriaIntent.mockReset()
})

describe('M17 phase 2 · stage 1 — understand', () => {
  it('⚠️ RUNS BOTH CLASSIFIERS, unreconciled, exactly as _POST does today', async () => {
    const u = await understandingFor('why are margins down')
    expect(classifyIntent).toHaveBeenCalledTimes(1)
    expect(classifyAriaIntent).toHaveBeenCalledTimes(1)
    // Both outputs survive side by side. M19 is the sprint that replaces the pair.
    expect(u.intent.type).toBe('question')
    expect(u.ariaIntent.intent_type).toBe('analytical')
  })

  it('passes businessId to BOTH classifiers so neither call goes unlogged (M12 phase 5)', async () => {
    await understandingFor('hello')
    expect(classifyIntent).toHaveBeenCalledWith('hello', undefined, 'b1')
    expect(classifyAriaIntent).toHaveBeenCalledWith('hello', 'b1')
  })

  it('computes the features and lists the ones that fired', async () => {
    const u = await understandingFor('why are my margins down')
    expect(u.features.isStrategicQuestion).toBe(true)
    expect(u.firedFeatures).toContain('isStrategicQuestion')
  })
})

describe('M17 phase 2 · stage 3 — decide reproduces the waterfall', () => {
  it('⚠️ ALWAYS ends with main — the only lane that never declines', async () => {
    for (const msg of ['hello', 'why are margins down', 'create a 10% off promo', 'who is my best customer']) {
      const u = await understandingFor(msg)
      const c = decide(u, INPUT({ message: msg }))
      expect(c[c.length - 1]!.name, msg).toBe('main')
    }
  })

  /**
   * ⚠️ REWRITTEN IN M17B PHASE 2, NOT DELETED. It used to assert that `decide()` short-circuits to a
   * single `save_plan` candidate. It no longer offers `save_plan` AT ALL, and that is the fix:
   * route.ts:372 runs the sentinel BEFORE the spend gates (403) and BEFORE the classifiers (447).
   * Offering it from `decide()` means `understand()` has already run — so a UI sentinel that makes
   * no model call would have paid for two classifier calls, and could have been refused by a budget
   * it never spends. It runs as `RunTurnOptions.savePlanGate` instead; see the runTurn block below.
   */
  it('⚠️ save_plan is NOT a candidate — it is a gate that runs before the classifiers', async () => {
    const u = await understandingFor('[ARIA_SAVE_PLAN]')
    const c = decide(u, INPUT({ message: '[ARIA_SAVE_PLAN]', conversationId: 'c1' }))
    expect(c.map(x => x.name)).not.toContain('save_plan')
    // The feature still fires; nothing at this point reads it.
    expect(u.features.isSavePlan).toBe(true)
  })

  it('a strategic question offers the council BEFORE main, and says why', async () => {
    const u = await understandingFor('how can I improve margins?')
    const c = decide(u, INPUT({ message: 'how can I improve margins?' }))
    const names = c.map(x => x.name)
    expect(names).toContain('council')
    expect(names.indexOf('council')).toBeLessThan(names.indexOf('main'))
    expect(c.find(x => x.name === 'council')!.reason).toBe('isStrategicQuestion')
  })

  it('⚠️ the brevity and data-lookup gates keep a short factual question OUT of the council', async () => {
    for (const msg of ["what's my revenue today", 'who is my best customer']) {
      const u = await understandingFor(msg)
      expect(decide(u, INPUT({ message: msg })).map(x => x.name), msg).not.toContain('council')
    }
  })

  it('the general lane fires when EITHER classifier says so — the OR that M19 removes', async () => {
    const viaIntent = await understandingFor('hi', INTENT({ type: 'general' }), ARIA({ intent_type: 'analytical' }))
    expect(decide(viaIntent, INPUT()).find(x => x.name === 'general')!.reason).toBe('classifyIntent=general')

    const viaAria = await understandingFor('hi', INTENT({ type: 'question' }), ARIA({ intent_type: 'smalltalk' }))
    expect(decide(viaAria, INPUT()).find(x => x.name === 'general')!.reason).toBe('classifyAriaIntent=smalltalk')
  })

  it('a coreferential follow-up is kept OFF the general lane (the "what does she buy" bug)', async () => {
    const msg = 'what does she buy'
    const u = await understandingFor(msg, INTENT({ type: 'general' }), ARIA({ intent_type: 'general' }), { conversationId: 'c1' })
    const c = decide(u, INPUT({ message: msg, conversationId: 'c1' }))
    expect(c.map(x => x.name)).not.toContain('general')
  })

  it('the nav fast-path stays OFF unless NAV_FASTPATH=1 — env-gated, as in production', async () => {
    const msg = 'where is the roster'
    const u = await understandingFor(msg)
    const before = process.env.NAV_FASTPATH
    try {
      delete process.env.NAV_FASTPATH
      expect(decide(u, INPUT({ message: msg })).map(x => x.name)).not.toContain('nav_fastpath')
      process.env.NAV_FASTPATH = '1'
      expect(decide(u, INPUT({ message: msg })).map(x => x.name)).toContain('nav_fastpath')
    } finally {
      if (before === undefined) delete process.env.NAV_FASTPATH
      else process.env.NAV_FASTPATH = before
    }
  })

  it('every candidate names a REAL lane', async () => {
    const u = await understandingFor('why are margins down')
    for (const c of decide(u, INPUT())) {
      expect(LANE_NAMES as readonly string[]).toContain(c.name)
      expect(c.reason.length).toBeGreaterThan(0)
    }
  })

  it('⚠️ image / stopped / total_outage are NEVER candidates — they are sub-exits of main', async () => {
    // The image fast-path is route.ts:2362, AFTER buildAskAriaContext() at 1517 (19 DB queries),
    // and never reads ctx. Offering it ahead of main would render a byte-identical body while
    // skipping those queries — phase 6 would report "no diff" and it would still be a change.
    const msg = 'make me a poster for the weekend'
    const u = await understandingFor(msg)
    expect(u.features.isImageRequest).toBe(true)          // the feature still fires…
    const names = decide(u, INPUT({ message: msg })).map(x => x.name)
    expect(names).not.toContain('image')                  // …but it does not become a lane here
    expect(names).not.toContain('stopped')
    expect(names).not.toContain('total_outage')
    expect(names[names.length - 1]).toBe('main')
  })

  it('the admission lanes are never candidates either — they are stage 0', async () => {
    const u = await understandingFor('hello')
    const names = decide(u, INPUT()).map(x => x.name)
    for (const admissionLane of ['rate_limited_user', 'rate_limited_minute', 'cost_guard_blocked', 'cost_ceiling', 'bad_request'] as const) {
      expect(names, admissionLane).not.toContain(admissionLane)
    }
  })
})

describe('M17 phase 2 · stage 2 — ground', () => {
  /**
   * ⚠️ UPDATED BY M18 PHASE 1, AND THE REASON IS WORTH KEEPING. This test asserted only `kind`,
   * because in M17 `kind` was all `ground()` returned — the rest of every branch was blank fields and
   * an `undefined as never` cast. It passed for seven weeks against a stage that did nothing.
   *
   * `kind` still means exactly what it meant (what business CONTEXT the lane loads), so those five
   * assertions are UNCHANGED and still guard the routing. What is added is the second axis M18
   * introduced: the anchor set, which must be present on every branch. `ground()` is now async, so
   * the calls are awaited; the loader is injected so this file stays offline — the REAL loader is
   * exercised against mocked modules in `ground.test.ts`.
   */
  const STUB: TurnAnchorSet = {
    figures: [{ value: 22.5, label: 'Completed sales, today.' }],
    queries: [{ name: 'revenue_today', ran: true, rows: 3, anchors: [{ value: 22.5, label: 'Completed sales, today.' }] }],
    emptyReason: null,
  }

  it('reports the kind each lane actually loads today — including none', async () => {
    const u = await understandingFor('hello')
    const g = (name: LaneName) => ground(INPUT(), u, { name, reason: 'r', firedFeatures: [] }, async () => STUB)
    expect((await g('council')).kind).toBe('council')
    expect((await g('main')).kind).toBe('full')
    // ⚠️ Not an aspiration: the general lane and the fast paths load no business CONTEXT today.
    expect((await g('general')).kind).toBe('none')
    expect((await g('save_plan')).kind).toBe('none')
    expect((await g('action_planner')).kind).toBe('none')
  })

  it('⚠️ EVERY LANE COMES BACK WITH AN ANCHOR SET — loaded, or empty with a reason', async () => {
    const u = await understandingFor('hello')
    const g = (name: LaneName) => ground(INPUT(), u, { name, reason: 'r', firedFeatures: [] }, async () => STUB)

    // A figure-bearing lane is handed the figures themselves.
    expect((await g('council')).anchorSet.figures).toEqual(STUB.figures)
    expect((await g('main')).anchorSet.queries.map(q => q.name)).toEqual(['revenue_today'])
    // `action_planner` loads too, even though its `kind` is 'none' — the two axes are independent,
    // which is the distinction M17's single `kind` could not express.
    expect((await g('action_planner')).anchorSet.figures).toEqual(STUB.figures)

    // A lane with nothing to ground gets empty-BUT-PRESENT, and the reason is a real sentence.
    for (const lane of ['general', 'save_plan', 'nav_fastpath', 'agent_composer'] as const) {
      const set = (await g(lane)).anchorSet
      expect(set.figures, lane).toEqual([])
      expect(set.queries, lane).toEqual([])
      expect(set.emptyReason, lane).toBeTruthy()
      expect(set.emptyReason!.length, lane).toBeGreaterThan(20)
    }
  })
})

describe('M17 phase 2 · stage 4 — act walks the waterfall', () => {
  const ok = (lane: LaneName) => async () => makeTurnResult(lane, { response: lane })
  const declines = async () => null

  it('takes the FIRST candidate that produces a result', async () => {
    const u = await understandingFor('hello')
    const out = await act(
      [{ name: 'council', reason: 'r', firedFeatures: [] }, { name: 'main', reason: 'r', firedFeatures: [] }],
      { council: ok('council'), main: ok('main') }, INPUT(), u,
    )
    expect(out.chosen.name).toBe('council')
    expect(out.result.text).toBe('council')
    expect(out.declined).toEqual([])
  })

  it('⚠️ A LANE THAT DECLINES FALLS THROUGH — the try/catch shape _POST uses seven times', async () => {
    const u = await understandingFor('hello')
    const out = await act(
      [
        { name: 'pending_action', reason: 'r', firedFeatures: [] },
        { name: 'inventory_agent', reason: 'r', firedFeatures: [] },
        { name: 'main', reason: 'r', firedFeatures: [] },
      ],
      { pending_action: declines, inventory_agent: declines, main: ok('main') }, INPUT(), u,
    )
    expect(out.chosen.name).toBe('main')
    expect(out.result.text).toBe('main')
    // The waterfall, recorded as a value instead of implied by where a `return` sits.
    expect(out.declined).toEqual(['pending_action', 'inventory_agent'])
  })

  it('throws LOUDLY for an unregistered lane rather than answering with nothing', async () => {
    const u = await understandingFor('hello')
    await expect(act([{ name: 'council', reason: 'r', firedFeatures: [] }], {}, INPUT(), u))
      .rejects.toThrow(/no strategy registered for lane "council"/)
  })

  it('throws LOUDLY if every lane declines — a blank answer is never acceptable', async () => {
    const u = await understandingFor('hello')
    await expect(act([{ name: 'main', reason: 'r', firedFeatures: [] }], { main: declines }, INPUT(), u))
      .rejects.toThrow(/every lane declined/)
  })

  it('assertRegistryComplete names the missing lanes — all 21 when empty', async () => {
    // PARITY-10: 21 since the `skill` lane joined (was 20).
    expect(assertRegistryComplete({}, LANE_NAMES)).toHaveLength(21)
    expect(assertRegistryComplete({ main: ok('main') }, LANE_NAMES)).not.toContain('main')
    const full = Object.fromEntries(LANE_NAMES.map(l => [l, ok(l)]))
    expect(assertRegistryComplete(full, LANE_NAMES)).toEqual([])
  })
})

/** A council grounding carrying the given anchors — what stage 2 hands stage 5. */
const GROUNDED = (figures: Array<{ value: number; label: string }>): TurnGrounding => ({
  kind: 'council', bizCtx: '', augCtx: '', anchors: [], provenance: null,
  anchorSet: {
    figures,
    queries: figures.map(f => ({ name: 'anchor_' + f.value, ran: true, rows: 1, anchors: [f] })),
    emptyReason: figures.length ? null : 'no anchors in this fixture',
  },
})

describe('M17 phase 2 · stage 5 — verify', () => {
  /**
   * ⚠️ REWRITTEN BY M18 PHASE 2, AND THE OLD ASSERTION IS WORTH RECORDING. It read:
   *
   *     expect(v.verified.ran).toBe(false)
   *     expect(v.verified.ran === false && v.verified.reason).toMatch(/M18/)
   *
   * which was the CORRECT assertion for M17 — the stage was a deliberate pass-through and the test
   * held it to carrying a reason rather than being silent. M18 phase 2 is the phase that was named in
   * that reason, so asserting `ran: false` now asserts the bug. It is rewritten rather than deleted,
   * and it still holds the same underlying rule: the stage must never be silent about what it found.
   *
   * `{ ran: false }` is still legal in the type and `withVerification` still enforces its reason —
   * `types.test.ts` keeps that assertion. What changed is that THIS STAGE no longer produces it.
   */
  it('⚠️ RUNS, AND RETURNS A VERDICT — not a pass-through, and not `ran: false`', () => {
    const r = makeTurnResult('main', { response: 'You took $822.40 today.' })
    const anchored = GROUNDED([{ value: 822.4, label: 'Completed sales, today.' }])
    const v = verify(r, anchored)

    expect(v.result).toBe(r)
    expect(v.verified.ran).toBe(true)
    // The verdict, not merely that it ran — `ran: true` is one word away from M17 and decides nothing.
    expect(v.verified.ran === true && v.verified.verdict).toBe('ok')
    expect(v.verified.ran === true && v.verified.checkedFigures).toBe(1)
  })

  it('⚠️ REFUSES a figure the anchors do not support — anti-vacuity for the test above', () => {
    // If `verify()` returned 'ok' unconditionally the assertion above would still pass. This is the
    // one that makes it mean something.
    const r = makeTurnResult('main', { response: 'Tuesdays are costing you about $480 a week.' })
    const v = verify(r, GROUNDED([{ value: 822.4, label: 'Completed sales, today.' }]))
    expect(v.verified.ran === true && v.verified.verdict).toBe('refused')
    expect(v.verified.ran === true && v.verified.unsourcedFigures).toBeGreaterThan(0)
  })

  it('a gate still passes through the stage, and comes out `ran: true` with nothing checked', () => {
    const gate = makeTurnResult('rate_limited_user', { error: 'Rate limit exceeded. Try again later.' }, 429)
    const v = verify(gate, { kind: 'none', anchorSet: { figures: [], queries: [], emptyReason: 'a gate' } })
    expect(v.verified.ran).toBe(true)
    expect(v.verified.ran === true && v.verified.checkedFigures).toBe(0)
  })
})

/**
 * ⚠️ REWRITTEN IN M17B PHASE 2, NOT DELETED.
 *
 * `runTurn` took `(input, { registry, admit })`. It now takes `(envelope, { registry, beforeParse,
 * parse, afterParse, savePlanGate, spendGates, registry })`, because wiring the real route showed
 * that a single `admit()` before `understand()` would have silently changed two behaviours:
 *
 *   · the per-user rate limit runs BEFORE the body is read (route.ts:316 vs the parse at 330), so a
 *     flood costs one Redis read rather than a multipart parse of up to five attachments;
 *   · `save_plan` runs BEFORE the spend gates and BEFORE the classifiers (route.ts:372 vs 403/447),
 *     so an owner over the daily AI budget can still save a plan — it makes no model call — and a
 *     UI sentinel never pays for two classifier calls.
 *
 * NEITHER WOULD HAVE APPEARED IN A REPLAY THAT ONLY COMPARES RENDERED JSON. The assertions below
 * are what hold them.
 */
const PARSED = (over: Record<string, unknown> = {}) => ({
  message: 'hello', conversationId: null, attachments: [], clientMessages: [],
  noticeRef: null, branchIntent: { mode: 'append' as const }, ...over,
})

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const ENV = (over: Record<string, any> = {}) => ({
  req: new Request('http://localhost/api/aria/ask', { method: 'POST' }),
  bid: 'b1', userId: 'u1', supabase: {} as never, ...over,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
}) as any

describe('M17B phase 2 · runTurn — the whole order, in one place', () => {
  it('renders the lane body VERBATIM and with its status', async () => {
    classifyIntent.mockResolvedValue(INTENT())
    classifyAriaIntent.mockResolvedValue(ARIA())
    const body = { blocks: [], followups: [], used_council: true, response: 'answer', conversation_id: 'c1' }
    const res = await runTurn(ENV(), {
      registry: { council: async () => makeTurnResult('council', body) },
      parse: async () => PARSED({ message: 'why are margins down' }),
    })
    expect(res.status).toBe(200)
    expect(JSON.stringify(await res.json())).toBe(JSON.stringify(body))
  })

  it('⚠️ THE PER-USER LIMIT RUNS BEFORE THE BODY IS EVEN PARSED', async () => {
    // The reason beforeParse exists at all: a flood must cost one Redis read, not a multipart parse.
    const parse = vi.fn(async () => PARSED())
    const res = await runTurn(ENV(), {
      registry: {},
      beforeParse: async () => makeTurnResult('rate_limited_user', { error: 'Rate limit exceeded. Try again later.' }, 429),
      parse,
    })
    expect(res.status).toBe(429)
    expect(await res.json()).toEqual({ error: 'Rate limit exceeded. Try again later.' })
    expect(parse, 'the body must not be read for a rate-limited request').not.toHaveBeenCalled()
    expect(classifyIntent).not.toHaveBeenCalled()
    expect(classifyAriaIntent).not.toHaveBeenCalled()
  })

  it('⚠️ SAVE-PLAN RUNS BEFORE THE SPEND GATES — an owner over budget can still save a plan', async () => {
    const spendGates = vi.fn(async () => makeTurnResult('cost_ceiling', { error: 'budget_exceeded' }, 402))
    const res = await runTurn(ENV(), {
      registry: {},
      parse: async () => PARSED({ message: '[ARIA_SAVE_PLAN]', conversationId: 'c1' }),
      savePlanGate: async () => makeTurnResult('save_plan', { response: 'Plan saved: "x".', intent: 'plan_saved' }),
      spendGates,
    })
    expect(res.status).toBe(200)
    expect((await res.json()).intent).toBe('plan_saved')
    // If the spend gates ran first this would be a 402 and the free action would be refused.
    expect(spendGates, 'the spend gates must not run before the save-plan sentinel').not.toHaveBeenCalled()
  })

  it('⚠️ SAVE-PLAN NEVER PAYS FOR THE TWO CLASSIFIER CALLS', async () => {
    await runTurn(ENV(), {
      registry: {},
      parse: async () => PARSED({ message: '[ARIA_SAVE_PLAN]', conversationId: 'c1' }),
      savePlanGate: async () => makeTurnResult('save_plan', { response: 'Plan saved.', intent: 'plan_saved' }),
    })
    expect(classifyIntent).not.toHaveBeenCalled()
    expect(classifyAriaIntent).not.toHaveBeenCalled()
  })

  it('the gates run in route.ts order, and the first one to answer wins', async () => {
    const order: string[] = []
    classifyIntent.mockResolvedValue(INTENT())
    classifyAriaIntent.mockResolvedValue(ARIA())
    await runTurn(ENV(), {
      registry: {
        // 'hello' with ariaIntent=analytical offers council before main; register both so the
        // assertion is about ORDER, not about a missing lane.
        council: async () => { order.push('council'); return null },
        main: async () => { order.push('main'); return makeTurnResult('main', { response: 'x' }) },
      },
      beforeParse: async () => { order.push('beforeParse'); return null },
      parse: async () => { order.push('parse'); return PARSED() },
      afterParse: () => { order.push('afterParse'); return null },
      savePlanGate: async () => { order.push('savePlanGate'); return null },
      spendGates: async () => { order.push('spendGates'); return null },
    })
    expect(order).toEqual(['beforeParse', 'parse', 'afterParse', 'savePlanGate', 'spendGates', 'council', 'main'])
  })

  it('a bad request is refused after the parse and before anything is spent', async () => {
    const spendGates = vi.fn(async () => null)
    const res = await runTurn(ENV(), {
      registry: {},
      parse: async () => PARSED({ message: '' }),
      afterParse: () => makeTurnResult('bad_request', { error: 'message or file required' }, 400),
      spendGates,
    })
    expect(res.status).toBe(400)
    expect(spendGates).not.toHaveBeenCalled()
    expect(classifyIntent).not.toHaveBeenCalled()
  })

  it('emits a turn record naming the lane, the reason, the features and the grounding kind', async () => {
    classifyIntent.mockResolvedValue(INTENT())
    classifyAriaIntent.mockResolvedValue(ARIA())
    const records: unknown[] = []
    await runTurn(ENV(), {
      registry: { council: async () => makeTurnResult('council', { response: 'x' }) },
      parse: async () => PARSED({ message: 'how can I improve margins?' }),
      onRecord: r => records.push(r),
    })
    expect(records).toHaveLength(1)
    const rec = records[0] as Record<string, unknown>
    expect(rec.lane).toBe('council')
    expect(rec.reason).toBe('isStrategicQuestion')
    expect(rec.groundingKind).toBe('council')
    expect(rec.firedFeatures).toContain('isStrategicQuestion')
    // M18 phase 2: the record carries the VERDICT. 'x' asserts no figure, so there is nothing to
    // check and 'ok' is the honest answer — which is a different fact from `ran: false`.
    expect(rec.verified).toMatchObject({ ran: true, verdict: 'ok', checkedFigures: 0 })
    expect(typeof rec.totalMs).toBe('number')
  })

  it('a gate record names WHICH gate answered, and says it beat the classifiers', async () => {
    const records: unknown[] = []
    await runTurn(ENV(), {
      registry: {},
      spendGates: async () => makeTurnResult('cost_ceiling', { error: 'budget_exceeded' }, 402),
      parse: async () => PARSED(),
      onRecord: r => records.push(r),
    })
    const rec = records[0] as Record<string, unknown>
    expect(rec.lane).toBe('cost_ceiling')
    expect(rec.status).toBe(402)
    expect(rec.intentType).toBe('n/a')
    expect(rec.reason).toMatch(/admission \(spend\)/)
    expect(rec.reason).toMatch(/before the classifiers ran/)
  })
})

describe('ASK-SETUP-ROUTE — Aria\'s own setup chip reaches the setup coach, not the general lane', () => {
  // Seen live 20 Dec: the chip "What should I set up first?" was classified 'general', the general
  // lane answered with no business context, and Aria asked the owner "What's your situation?".
  it('"What should I set up first?" classified general → council (setup coach), never general', async () => {
    const msg = 'What should I set up first?'
    const u = await understandingFor(msg, INTENT({ type: 'general' }), ARIA({ intent_type: 'general' }))
    const lanes = decide(u, INPUT({ message: msg })).map(s => s.name)
    expect(lanes).not.toContain('general')
    expect(lanes[0]).toBe('council')
  })

  it('"where do I get started" also counts as a setup overview', async () => {
    const msg = 'Where do I get started?'
    const u = await understandingFor(msg, INTENT({ type: 'general' }), ARIA({ intent_type: 'smalltalk' }))
    expect(decide(u, INPUT({ message: msg })).map(s => s.name)).toContain('council')
  })

  it('an ordinary general question still takes the general lane', async () => {
    const msg = 'What is the capital of France?'
    const u = await understandingFor(msg, INTENT({ type: 'general' }), ARIA({ intent_type: 'general' }))
    expect(decide(u, INPUT({ message: msg }))[0]!.name).toBe('general')
  })
})

describe('PARITY-2A P1 · the spine hands every answered turn its extras to store', () => {
  it('calls persistExtras with the lane result and the turn start, BEFORE render', async () => {
    classifyIntent.mockResolvedValue(INTENT())
    classifyAriaIntent.mockResolvedValue(ARIA())
    const order: string[] = []
    const persistExtras = vi.fn(async () => { order.push('persist') })
    const body = { response: 'answer', conversation_id: 'c1', blocks: [{ type: 'text', text: 'x' }], followups: ['next?'] }
    const t = new Date().toISOString()
    const res = await runTurn(ENV(), {
      registry: { council: async () => makeTurnResult('council', body) },
      parse: async () => PARSED({ message: 'why are margins down' }),
      persistExtras,
      onRecord: () => order.push('record'),
    })
    expect(res.status).toBe(200)
    expect(persistExtras).toHaveBeenCalledTimes(1)
    const [bid, result, started] = persistExtras.mock.calls[0] as unknown as [string, { followups: string[]; conversationId: string }, string]
    expect(bid).toBe('b1')
    expect(result.followups).toEqual(['next?'])
    expect(result.conversationId).toBe('c1')
    expect(Date.parse(started)).toBeGreaterThanOrEqual(Date.parse(t))
    expect(order).toEqual(['persist', 'record'])
  })

  it('a failing store never costs the owner the answer', async () => {
    classifyIntent.mockResolvedValue(INTENT())
    classifyAriaIntent.mockResolvedValue(ARIA())
    const res = await runTurn(ENV(), {
      registry: { council: async () => makeTurnResult('council', { response: 'ok', conversation_id: 'c1', followups: ['a'] }) },
      parse: async () => PARSED({ message: 'why are margins down' }),
      persistExtras: async () => { throw new Error('db down') },
    })
    expect(res.status).toBe(200)
    expect((await res.json()).response).toBe('ok')
  })
})

describe('PARITY-FEAT-1 P1 · the answer is stamped so it can be rated', () => {
  it('adds the stored stamp as an additive message_ts; every lane field is untouched', async () => {
    classifyIntent.mockResolvedValue(INTENT())
    classifyAriaIntent.mockResolvedValue(ARIA())
    const stampAnswer = vi.fn(async () => '2026-12-20T09:15:00.123Z')
    const res = await runTurn(ENV(), {
      registry: { council: async () => makeTurnResult('council', { response: 'answer', conversation_id: 'c1' }) },
      parse: async () => PARSED({ message: 'why are margins down' }),
      stampAnswer,
    })
    const j = await res.json()
    expect(j).toEqual({ response: 'answer', conversation_id: 'c1', message_ts: '2026-12-20T09:15:00.123Z' })
    expect(stampAnswer).toHaveBeenCalledWith('b1', 'c1', expect.any(String))
  })
  it('no stamp (nothing stored) adds nothing; a failing read never costs the answer', async () => {
    classifyIntent.mockResolvedValue(INTENT())
    classifyAriaIntent.mockResolvedValue(ARIA())
    const none = await runTurn(ENV(), {
      registry: { council: async () => makeTurnResult('council', { response: 'a', conversation_id: 'c1' }) },
      parse: async () => PARSED({ message: 'why are margins down' }),
      stampAnswer: async () => null,
    })
    expect(await none.json()).toEqual({ response: 'a', conversation_id: 'c1' })
    const boom = await runTurn(ENV(), {
      registry: { council: async () => makeTurnResult('council', { response: 'ok', conversation_id: 'c1' }) },
      parse: async () => PARSED({ message: 'why are margins down' }),
      stampAnswer: async () => { throw new Error('db down') },
    })
    expect(boom.status).toBe(200)
    expect((await boom.json()).message_ts).toBeUndefined()
  })
  it('a turn with no thread is never stamped', async () => {
    classifyIntent.mockResolvedValue(INTENT())
    classifyAriaIntent.mockResolvedValue(ARIA())
    const stampAnswer = vi.fn(async () => 'x')
    await runTurn(ENV(), {
      registry: { council: async () => makeTurnResult('council', { response: 'a' }) },
      parse: async () => PARSED({ message: 'why are margins down' }),
      stampAnswer,
    })
    expect(stampAnswer).not.toHaveBeenCalled()
  })
})

describe('PARITY-2A P5 · "Think it through" opens the EXISTING council gate; Quick changes nothing', () => {
  const Q = 'tell me about thursday staffing'
  it('Quick (absent depth) → the candidate list is exactly what it was', async () => {
    const u = await understandingFor(Q)
    const before = decide(u, INPUT({ message: Q })).map(x => x.name)
    const quick = decide(u, INPUT({ message: Q, depth: 'quick' })).map(x => x.name)
    expect(quick).toEqual(before)
  })
  it('Think → a plain business question is offered to the council, before main, and says why', async () => {
    const u = await understandingFor(Q, INTENT({ type: 'question', complexity: 'simple' }), ARIA({ intent_type: 'operational' as never }))
    const quick = decide(u, INPUT({ message: Q })).map(x => x.name)
    expect(quick).not.toContain('council')                  // the premise: Quick never offered it
    const think = decide(u, INPUT({ message: Q, depth: 'think' }))
    const names = think.map(x => x.name)
    expect(names).toContain('council')
    expect(names.indexOf('council')).toBeLessThan(names.indexOf('main'))
    expect(think.find(x => x.name === 'council')!.reason).toMatch(/depth=think/)
  })
  it('Think never sends a plain data lookup to the council', async () => {
    const msg = 'who is my best customer'
    const u = await understandingFor(msg)
    expect(decide(u, INPUT({ message: msg, depth: 'think' })).map(x => x.name)).not.toContain('council')
  })
})

/* ── BRAIN-3 P2 — the evidence ledger, driven through runTurn ─────────────────────────────────── */
describe('BRAIN-3 P2 · runTurn maps every figure to a ledger source', () => {
  it('a lane\'s tool result and the spine\'s anchor query both become sources; the body gains provenance.evidence; persist is handed the ledger', async () => {
    classifyIntent.mockResolvedValue(INTENT())
    classifyAriaIntent.mockResolvedValue(ARIA())
    const persisted: Array<{ bid: string; conv: string | null; size: number; turnId: string }> = []
    const res = await runTurn(ENV(), {
      registry: {
        council: async () => null,
        main: async ({ ledger }) => {
          ledger?.record({ sourceId: 'tool:sales_by_product:1', toolName: 'sales_by_product', result: { rows: [{ revenue_cents: 106000 }] } })
          return makeTurnResult('main', { response: 'Today $22.50; flat whites $1,060.00; muffins $99.', conversation_id: 'c-new' })
        },
      },
      parse: async () => PARSED({ message: 'how did flat whites do' }),
      persistEvidence: (bid, conv, ledger) => { persisted.push({ bid, conv, size: ledger.size, turnId: ledger.turnId }) },
    })
    const body = await res.json() as { response: string; provenance: { evidence: { turn_id: string; figures: Array<{ text: string; status: string; source_ids: string[] }> } } }
    expect(body.response).toBe('Today $22.50; flat whites $1,060.00; muffins $99.')
    const figs = Object.fromEntries(body.provenance.evidence.figures.map(f => [f.text, f]))
    expect(figs['$22.50']).toMatchObject({ status: 'sourced', source_ids: ['anchor:revenue_today'] })
    expect(figs['$1,060.00']).toMatchObject({ status: 'sourced', source_ids: ['tool:sales_by_product:1'] })
    expect(figs['$99']).toMatchObject({ status: 'unknown', source_ids: [] })
    expect(persisted).toEqual([{ bid: 'b1', conv: 'c-new', size: 2, turnId: body.provenance.evidence.turn_id }])
  })

  it('a figure-free answer is rendered byte-for-byte (no evidence key), and a gate records nothing', async () => {
    classifyIntent.mockResolvedValue(INTENT())
    classifyAriaIntent.mockResolvedValue(ARIA())
    const body = { response: 'Sure — happy to help.', conversation_id: 'c1' }
    const persist = vi.fn()
    const res = await runTurn(ENV(), { registry: { council: async () => null, main: async () => makeTurnResult('main', body) }, parse: async () => PARSED(), persistEvidence: persist })
    expect(JSON.stringify(await res.json())).toBe(JSON.stringify(body))
    const gate = await runTurn(ENV(), { registry: {}, beforeParse: async () => makeTurnResult('rate_limited_user', { error: 'slow down' }, 429), parse: async () => PARSED(), persistEvidence: persist })
    expect(gate.status).toBe(429)
    // Neither the figure-free answer nor the gate writes ledger rows: there is no figure to show a source for.
    expect(persist).not.toHaveBeenCalled()
  })
})

describe('PARITY-10 · skills and @-mentions in decide()', () => {
  const PID = '11111111-2222-4333-8444-555555555555'
  it('an @-mentioned record keeps the question off the general lane and the council — main answers with the record', async () => {
    const msg = 'Is @Flat White selling?'
    const u = await understandingFor(msg, INTENT({ type: 'general' }), ARIA({ intent_type: 'analytical' }))
    const without = decide(u, INPUT({ message: msg })).map(c => c.name)
    const withRef = decide(u, INPUT({ message: msg, mentions: [{ type: 'product', id: PID }] })).map(c => c.name)
    expect(without[0]).toBe('general') // the control: same words, no mention
    expect(withRef).not.toContain('general')
    expect(withRef).not.toContain('council')
    expect(withRef[withRef.length - 1]).toBe('main')
  })
  it('a skill slash and "save this as a skill" offer the skill lane first; a question about a skill does not', async () => {
    for (const msg of ['/bas', '/monday-order', 'save this as a skill called Monday order']) {
      const u = await understandingFor(msg, INTENT({ type: 'general' }), ARIA({ intent_type: 'general' }))
      expect(decide(u, INPUT({ message: msg }))[0].name, msg).toBe('skill')
    }
    const u = await understandingFor('what skills do you have?', INTENT({ type: 'general' }), ARIA({ intent_type: 'general' }))
    expect(decide(u, INPUT({ message: 'what skills do you have?' })).map(c => c.name)).not.toContain('skill')
  })
})
