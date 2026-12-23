import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { TurnAnchorSet } from './types'

// MIND-1 (24 Dec 2026): this file pins the lanes as they are with one mind OFF, which stays a supported switch and is
// still how "Think it through" runs. The routes with it ON are pinned in src/lib/aria/ask/pipeline/one-mind-routing.test.ts.
process.env.ARIA_ONE_MIND = 'off'


/**
 * ASK-LATENCY-1 item 1 — OVERLAP, PROVEN BY ORDER OF EVENTS, NOT BY A STOPWATCH.
 *
 * Each test records when a read STARTS and when another one FINISHES. "The anchor reads started
 * before the classifiers came back" is a fact about ordering, so it cannot flake on a slow CI box
 * the way a `elapsed < 120ms` assertion would.
 */

const events: string[] = []
const tick = (ms: number) => new Promise(r => setTimeout(r, ms))

const classifyIntent = vi.fn()
const classifyAriaIntent = vi.fn()
vi.mock('@/lib/aria/ask/intent', () => ({
  classifyIntent: (...a: unknown[]) => classifyIntent(...a) as unknown,
  detectOutputFormat: () => ({ wants_download: false, wants_chart: false, wants_table: false, wants_comparison: false }),
}))
vi.mock('@/lib/aria/ask/aria-intent', () => ({
  classifyAriaIntent: (...a: unknown[]) => classifyAriaIntent(...a) as unknown,
}))

const loadAnchorSet = vi.fn(async (): Promise<TurnAnchorSet> => {
  events.push('anchors:start')
  await tick(5)
  events.push('anchors:end')
  return { figures: [], queries: [], emptyReason: null }
})
vi.mock('./anchors', async orig => ({
  ...(await orig<typeof import('./anchors')>()),
  loadAnchorSet: (...a: unknown[]) => (loadAnchorSet as (...x: unknown[]) => Promise<TurnAnchorSet>)(...a),
}))

// ── admitSpend's three reads ───────────────────────────────────────────────────────────────────
const spendResult = { allowed: true } as { allowed: boolean; reason?: string }
vi.mock('@/lib/aria/cost-guard', () => ({
  checkSpendAllowed: async () => { events.push('spend:start'); await tick(10); events.push('spend:end'); return spendResult },
}))
vi.mock('@/lib/aria-cost-guard', () => ({
  checkCostCeiling: async () => { events.push('ceiling:start'); await tick(10); events.push('ceiling:end'); return { ok: true, spent: 0, ceiling: 5 } },
}))
vi.mock('@/lib/rate-limit', () => ({ checkRateLimit: async () => ({ ok: true }) }))
vi.mock('@/lib/supabase-admin', () => {
  // A PostgREST-shaped builder: chainable, and it only "runs" when awaited — like the real one.
  const builder: Record<string, unknown> = {}
  for (const m of ['from', 'select', 'eq', 'gte']) builder[m] = () => builder
  builder.then = (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) => {
    events.push('count:start')
    return tick(10).then(() => { events.push('count:end'); return { count: 0, error: null } }).then(res, rej)
  }
  return { supabaseAdmin: builder }
})

const { runTurn } = await import('./run-turn')
const { makeTurnResult } = await import('./types')
const { admitSpend } = await import('./admission')

const PARSED = (message: string) => ({
  message, conversationId: null, attachments: [], clientMessages: [], noticeRef: null,
  branchIntent: { mode: 'append' as const },
})
const ENV = () => ({
  req: new Request('http://localhost/api/aria/ask', { method: 'POST' }),
  bid: 'b1', userId: 'u1', supabase: {} as never,
})

beforeEach(() => {
  events.length = 0
  loadAnchorSet.mockClear()
  classifyIntent.mockReset().mockImplementation(async () => {
    events.push('classify:start'); await tick(20); events.push('classify:end')
    return { type: 'question', complexity: 'simple', confidence: 0.9 }
  })
  classifyAriaIntent.mockReset().mockImplementation(async () => {
    await tick(20)
    return { intent_type: 'analytical', comparison_period: null, routing_reason: 'r' }
  })
  spendResult.allowed = true
  delete spendResult.reason
})

describe('ASK-LATENCY-1 item 1 — the anchor reads overlap the classifiers', () => {
  it('starts the anchor load BEFORE the classifiers return, and finishes it while they run', async () => {
    await runTurn(ENV(), {
      registry: { council: async () => makeTurnResult('council', { response: 'x' }) },
      parse: async () => PARSED('how can I improve margins?'),
    })
    const anchorsStart = events.indexOf('anchors:start')
    const classifyEnd = events.indexOf('classify:end')
    expect(anchorsStart, 'anchors must have been loaded').toBeGreaterThanOrEqual(0)
    expect(anchorsStart, 'the anchor reads must start before the classifiers return').toBeLessThan(classifyEnd)
    expect(events.indexOf('anchors:end'), 'and should be done by the time they return').toBeLessThan(classifyEnd)
  })

  it('still loads the anchor set ONCE when the council declines and main answers', async () => {
    await runTurn(ENV(), {
      registry: {
        council: async () => null,
        main: async () => makeTurnResult('main', { response: 'x' }),
      },
      parse: async () => PARSED('how can I improve margins?'),
    })
    expect(loadAnchorSet).toHaveBeenCalledTimes(1)
  })

  it('a rejected prefetch still reaches a lane that needs the anchors (no silent empty set)', async () => {
    loadAnchorSet.mockImplementationOnce(async () => { throw new Error('anchors down') })
    await expect(runTurn(ENV(), {
      registry: { council: async () => makeTurnResult('council', { response: 'x' }) },
      parse: async () => PARSED('how can I improve margins?'),
    })).rejects.toThrow('anchors down')
  })
})

describe('ASK-LATENCY-1 item 1 — admitSpend starts its reads together, judges them in order', () => {
  it('all three reads are in flight before the first one finishes', async () => {
    expect(await admitSpend('b1')).toBeNull()
    const firstEnd = Math.min(...['spend:end', 'count:end', 'ceiling:end'].map(e => events.indexOf(e)))
    for (const s of ['spend:start', 'count:start', 'ceiling:start']) {
      expect(events.indexOf(s), s + ' must start before any read finishes').toBeLessThan(firstEnd)
    }
  })

  it('the FIRST gate still wins when it refuses — route.ts order is unchanged', async () => {
    spendResult.allowed = false
    spendResult.reason = 'Daily AI spend limit reached'
    const r = await admitSpend('b1')
    expect(r?.lane).toBe('cost_guard_blocked')
  })
})

describe('ASK-LATENCY-1 item 1 — the prefetch is gated on the message', () => {
  it('a non-strategic message (the general-lane rule) starts no anchor read before the classifiers', async () => {
    classifyIntent.mockImplementation(async () => {
      events.push('classify:start'); await tick(20); events.push('classify:end')
      return { type: 'general', complexity: 'simple', confidence: 0.9 }
    })
    await runTurn(ENV(), {
      registry: { general: async () => makeTurnResult('general', { response: 'x' }) },
      // ASK-QUALITY-2 P3 — was 'tidy up before the weekend', which is now (correctly) a business turn
      // that skips the general lane. A genuinely general message keeps this test about the prefetch gate.
      parse: async () => PARSED('what is the capital of France?'),
    })
    expect(loadAnchorSet).not.toHaveBeenCalled()
  })
})
