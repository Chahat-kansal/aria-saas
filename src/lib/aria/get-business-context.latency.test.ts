import { describe, it, expect, vi, beforeEach } from 'vitest'

/**
 * ASK-LATENCY-1 item 2 — getBusinessContext() STARTS ITS READS TOGETHER.
 *
 * Every database read is a fake PostgREST builder that takes 15 ms and records how many reads are in
 * flight. Before this sprint the ten object-literal sections (loyalty, gift cards, owner pattern,
 * customer pattern, labour, training, finance, returns, online ordering, seo) ran one after another
 * AFTER the 22-read block, so in-flight peaked at the size of that block. Now they overlap it.
 *
 * Also pinned: the JSON keeps every section key, in order — the move must not change the output.
 */

let inFlight = 0
let peak = 0
const tables: string[] = []

function builder(table: string) {
  let single = false
  const b: Record<string, unknown> = {}
  for (const m of ['select', 'eq', 'gte', 'lte', 'lt', 'not', 'neq', 'or', 'order', 'limit', 'filter', 'in', 'is', 'ilike', 'range']) b[m] = () => b
  b.single = () => { single = true; return b }
  b.maybeSingle = () => { single = true; return b }
  b.then = (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) => {
    inFlight++; peak = Math.max(peak, inFlight); tables.push(table)
    return new Promise(r => setTimeout(r, 15)).then(() => {
      inFlight--
      // One sale, so the chained line-item read has an id to ask for (COLUMN-TRUTH: no ids, no request).
      return single ? { data: null, error: null, count: 0 } : { data: table === 'pos_sales' ? [{ id: 's1', total_amount: 5, created_at: new Date().toISOString() }] : [], error: null, count: 0 }
    }).then(res, rej)
  }
  return b
}

vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => builder(t) } }))
vi.mock('@/lib/supabase-server', () => ({ createServerSupabaseClient: () => ({}) }))
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Melbourne' }))
vi.mock('./get-weather-context', () => ({ getWeatherContext: async () => ({ temp_c: 20 }) }))
vi.mock('@/lib/aria/goal-context', () => ({ computeGoalContext: async () => null }))
vi.mock('@/lib/aria/house-rules', () => ({ listHouseRules: async () => [{ content: 'never discount coffee' }] }))
vi.mock('./loyalty-intelligence', () => ({ getLoyaltyStats: async () => ({ configured: false }) }))
vi.mock('@/lib/aria/owner-patterns', () => ({ getOrRefreshOwnerPattern: async () => null }))
vi.mock('@/lib/aria/customer-patterns', () => ({ getOrRefreshCustomerPattern: async () => null }))

const { getBusinessContext } = await import('./get-business-context')

beforeEach(() => { inFlight = 0; peak = 0; tables.length = 0 })

describe('ASK-LATENCY-1 item 2 — getBusinessContext overlaps its sections', () => {
  it('has the independent sections in flight alongside the main read block', async () => {
    await getBusinessContext('b1')
    // The main block alone is 21 DB reads in flight at once (+ the goal context, mocked). The ten
    // sections add 1–7 reads each. Sequential sections could never push the peak past the block.
    expect(peak, `peak in-flight reads was ${peak}`).toBeGreaterThanOrEqual(35)
  })

  it('still reads pos_sale_items (chained after the sale-id read) and keeps every section, in order', async () => {
    const json = JSON.parse(await getBusinessContext('b1')) as Record<string, unknown>
    expect(tables).toContain('pos_sale_items')
    const keys = Object.keys(json)
    const order = ['loyalty', 'gift_cards', 'owner_pattern', 'customer_pattern', 'labour', 'training',
      'finance', 'returns_credit_layby', 'online_ordering', 'recent_aria_outcomes', 'weather', 'seo']
    for (const k of order) expect(keys, k).toContain(k)
    const idx = order.map(k => keys.indexOf(k))
    expect([...idx].sort((a, b) => a - b)).toEqual(idx)
    expect(json.house_rules).toEqual(['never discount coffee'])
    // FIX-ROUND-3A P5 — the weather block now also carries a _note (venue calendar days; and, when the
    // business has no city/suburb, that this is the Melbourne default). Was toEqual({ temp_c: 20 }).
    expect(json.weather).toMatchObject({ temp_c: 20 })
    expect(String((json.weather as { _note?: string })._note)).toMatch(/calendar days/)
  })
})
