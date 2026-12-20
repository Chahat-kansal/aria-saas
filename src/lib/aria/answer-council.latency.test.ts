import { describe, it, expect, vi, beforeEach } from 'vitest'

/**
 * ASK-LATENCY-1 item 2 — runAriaCouncil() USES THE CALLER'S HEALTH SIGNALS, AND STARTS ITS
 * CONTEXT READS BEFORE THE CACHE CHECK.
 *
 * Every model call fails here (gateway mocked to throw), so the council returns null right after
 * the four advisors — far enough to have run every pre-advisor read, with no network.
 */

const events: string[] = []
const tick = (ms: number) => new Promise(r => setTimeout(r, ms))
const computeHealthSignals = vi.fn(async () => { events.push('health'); return null })
let cacheHit = false

vi.mock('@/lib/supabase-lazy', () => ({
  makeLazyServiceRoleClient: () => ({
    from: (table: string) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const self: any = {}
      for (const m of ['select', 'eq', 'gte', 'gt', 'lte', 'lt', 'order', 'limit', 'neq', 'in', 'is', 'not']) self[m] = () => self
      const run = async () => {
        events.push(table + ':start')
        await tick(table === 'council_cache' || table === 'pos_sales' ? 20 : 1)
        events.push(table + ':end')
        if (table === 'council_cache' && cacheHit) {
          return { data: { result: { final_briefing: 'cached' }, expires_at: new Date(Date.now() + 60000).toISOString() }, error: null }
        }
        if (table === 'businesses' && ctxBrain.bizRow) return { data: ctxBrain.bizRow, error: null }
        return { data: table === 'aria_skills' ? [] : null, error: null }
      }
      self.maybeSingle = run
      self.single = run
      self.insert = async () => ({ error: null })
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      self.then = (res: any, rej: any) => run().then(res, rej)
      return self
    },
  }),
}))
vi.mock('@/lib/ai/gateway', () => ({ callModel: async () => { throw new Error('no network in tests') } }))
vi.mock('./health-signals', async orig => ({
  ...(await orig<typeof import('./health-signals')>()),
  computeHealthSignals: () => computeHealthSignals(),
}))
vi.mock('./data-quality', () => ({
  assessDataQuality: async () => { events.push('quality'); return { overall_score: 90, hedge_level: 'none', missing_critical: [] } },
  FALLBACK_QUALITY: { overall_score: 0, hedge_level: 'heavy', missing_critical: [] },
}))
vi.mock('./memory/recall', () => ({
  recallMemories: async () => { events.push('memories'); return [] },
  formatMemoriesForPrompt: () => '',
  fetchRecentSummaries: async () => [],
  formatSummariesForPrompt: () => '',
}))
// FIX-ROSTER-TZ P3 — the week the context brain is told is the VENUE's Monday.
const ctxBrain = vi.hoisted(() => ({ weekStarts: [] as string[], tz: 'Australia/Melbourne', bizRow: null as Record<string, string> | null }))
vi.mock('./context-brain', () => ({ runContextBrain: async (_bi: unknown, ws: Date) => { ctxBrain.weekStarts.push(ws.toISOString()); return null } }))
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => ctxBrain.tz }))
vi.mock('./log-ai-call', () => ({ logAICallSafe: async () => true }))

const { runAriaCouncil } = await import('./answer-council')

beforeEach(() => {
  events.length = 0
  cacheHit = false
  computeHealthSignals.mockClear()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(console, 'log').mockImplementation(() => {})
})

describe('ASK-LATENCY-1 item 2 — runAriaCouncil pre-advisor reads', () => {
  it('uses the health signals it is handed instead of computing them again', async () => {
    const hs = { _anchor_numbers: [], venue_clock: { summary: 'x' } } as never
    await runAriaCouncil('{}', 'b1', 'ask_aria', 'how are we going?', { healthSignals: hs })
    expect(computeHealthSignals).not.toHaveBeenCalled()
  })

  it('without them (briefing, weekly report, other callers) it computes them, as before', async () => {
    await runAriaCouncil('{}', 'b1', 'ask_aria', 'how are we going?')
    expect(computeHealthSignals).toHaveBeenCalledTimes(1)
  })

  it('the context reads start before the cache check has answered', async () => {
    await runAriaCouncil('{}', 'b1', 'ask_aria', 'how are we going?')
    expect(events.indexOf('quality')).toBeGreaterThanOrEqual(0)
    expect(events.indexOf('quality'), 'quality read must not wait for the cache read').toBeLessThan(events.indexOf('council_cache:end'))
    expect(events.indexOf('aria_skills:start'), 'skills read must not wait for the cache read').toBeLessThan(events.indexOf('council_cache:end'))
  })

  it('a cache hit still returns the cached answer', async () => {
    cacheHit = true
    const out = await runAriaCouncil('{}', 'b1', 'ask_aria', 'how are we going?')
    expect(out?.final_briefing).toBe('cached')
    expect(out?.served_from_cache).toBe(true)
  })
})

describe('FIX-ROSTER-TZ P3 — the context brain gets the venue\'s Monday', () => {
  it('Perth venue, Sunday 20 Dec 2026 10:00 AWST → Monday 14 Dec 00:00 AWST (2026-12-13T16:00Z), not Melbourne\'s 13:00Z', async () => {
    ctxBrain.tz = 'Australia/Perth'
    ctxBrain.bizRow = { trading_name: 'Perth Cafe', name: 'Perth Cafe', industry: 'cafe', city: 'Perth', suburb: 'Perth', state: 'WA' }
    ctxBrain.weekStarts.length = 0
    vi.useFakeTimers({ now: new Date('2026-12-20T02:00:00Z'), toFake: ['Date'] })
    try {
      await runAriaCouncil('{}', 'b-perth', 'ask_aria', 'how are we going this week?')
    } finally {
      vi.useRealTimers()
      ctxBrain.tz = 'Australia/Melbourne'
      ctxBrain.bizRow = null
    }
    expect(ctxBrain.weekStarts).toEqual(['2026-12-13T16:00:00.000Z'])
  })
})
