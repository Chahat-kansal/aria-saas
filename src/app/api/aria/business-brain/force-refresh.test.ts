import { describe, it, expect, vi, beforeEach } from 'vitest'

// LIVE-REPAIR-2 phase 1 — the Force refresh button must actually bypass the 60-minute cache.
//
// The dashboard sends `force_refresh: true`. The route read `refresh` and nothing else, so the
// button's title ("bypasses 30-minute cache") was never true. The route module is exercised for
// real here; only what it calls is replaced.
//
// MUTATION CHECK: change the route back to `const bypassCache = body.refresh === true;` and
// "the dashboard's force_refresh reaches the brain as a bypass" goes red.

const daily = vi.fn(async () => ({ summary: 's', recommendations: [], missing_data: [] }))

vi.mock('@/lib/supabase-server', () => ({
  createServerSupabaseClient: () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'u1' } }, error: null }) },
  }),
}))
vi.mock('@/lib/rate-limit', () => ({ checkRateLimit: async () => ({ ok: true }) }))
vi.mock('@/lib/track-usage', () => ({ trackUsage: vi.fn() }))
vi.mock('@/lib/aria/business-data', () => ({
  collectBusinessData: async () => ({
    business: { industry: 'cafe', city: 'Melbourne' }, data_status: {}, raw_counts: {},
  }),
}))
vi.mock('@/lib/aria/get-weather-context', () => ({ getWeatherContext: async () => null }))
const held = vi.hoisted(() => [] as unknown[])
vi.mock('@vercel/functions', () => ({ waitUntil: (p: unknown) => { held.push(p) } }))
vi.mock('@/lib/aria/invoke', () => ({ ariaInvoke: async () => null }))
vi.mock('@/lib/api/with-error-capture', () => ({
  withErrorCapture: (_name: string, fn: unknown) => fn,
}))
vi.mock('@/lib/aria/business-brain', () => ({
  generateDailyDecisions: daily,
  analyseBusinessHealth: vi.fn(), analyseCustomerWinback: vi.fn(), analyseInventory: vi.fn(),
  analyseProfitLeaks: vi.fn(), analyseSales: vi.fn(), analyseStaffing: vi.fn(),
  analyseSupplierRisks: vi.fn(), chatWithBusinessBrain: vi.fn(), convertInsightToAction: vi.fn(),
  explainRecommendation: vi.fn(), generateReorderPlan: vi.fn(),
}))

async function post(body: unknown): Promise<Response> {
  const { POST } = await import('./route')
  const call = POST as unknown as (r: Request) => Promise<Response>
  return call(new Request('http://aria.test/api/aria/business-brain', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  }))
}

function bypassSeenByBrain(): unknown {
  return (daily.mock.calls[0] as unknown[])[1]
}

beforeEach(() => daily.mockClear())

describe('POST /api/aria/business-brain — cache bypass', () => {
  it("the dashboard's force_refresh reaches the brain as a bypass", async () => {
    const res = await post({ business_id: 'b1', mode: 'daily', force_refresh: true })
    expect(res.status).toBe(200)
    expect(bypassSeenByBrain()).toBe(true)
  })

  it('the older `refresh` name still works', async () => {
    await post({ business_id: 'b1', mode: 'daily', refresh: true })
    expect(bypassSeenByBrain()).toBe(true)
  })

  it('an ordinary load does not bypass the cache', async () => {
    await post({ business_id: 'b1', mode: 'daily', force_refresh: false })
    expect(bypassSeenByBrain()).toBe(false)
  })

  it('only a real boolean true bypasses — a truthy string does not spend a model call', async () => {
    await post({ business_id: 'b1', mode: 'daily', force_refresh: 'true' })
    expect(bypassSeenByBrain()).toBe(false)
  })

  it('work after the answer is held open, so the server is not paused halfway through it', async () => {
    held.length = 0
    await post({ business_id: 'b1', mode: 'daily' })
    expect(held).toHaveLength(2) // the run itself, and the follow-up suggestion
  })
})
