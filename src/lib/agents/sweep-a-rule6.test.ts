import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

/**
 * FIX-SWEEP-A PHASE 10 — two column traps.
 *  1. waste-elimination-agent selected `latitude,longitude,state` from businesses. None exist (live:
 *     lat, lng, business_state), so PostgREST rejected the select and the weather never ran.
 *  2. outcome-learning measured revenue with `neq('status','voided')` (drafts + refunds counted) and
 *     low stock with pos_products.stock_quantity (stock lives in pos_outlet_inventory.items_on_hand).
 *
 * The fake client below REJECTS a businesses select naming a column that does not exist, the way
 * PostgREST does — so the old select fails here exactly as it failed in production.
 */

const BUSINESS_COLS = new Set(['id', 'lat', 'lng', 'business_state', 'timezone', 'name'])
const h = vi.hoisted(() => ({
  calls: [] as Array<{ table: string; select?: string; filters: Array<[string, string, unknown]> }>,
  rows: {} as Record<string, unknown>,
}))

function chain(table: string) {
  const call = { table, select: undefined as string | undefined, filters: [] as Array<[string, string, unknown]> }
  h.calls.push(call)
  const res = () => {
    if (table === 'businesses' && call.select) {
      const bad = call.select.split(',').map(c => c.trim()).find(c => !BUSINESS_COLS.has(c))
      if (bad) return { data: null, error: { message: `column businesses.${bad} does not exist` }, count: null }
    }
    const v = h.rows[table]
    return { data: v ?? [], error: null, count: Array.isArray(v) ? v.length : 0 }
  }
  const self: Record<string, unknown> = {}
  self.select = (s: string) => { call.select = s; return self }
  for (const m of ['eq', 'neq', 'lte', 'lt', 'gte', 'gt', 'in', 'is', 'or', 'not', 'order', 'range']) {
    self[m] = (c: string, v: unknown) => { call.filters.push([m, c, v]); return self }
  }
  for (const m of ['order', 'limit', 'insert', 'update', 'upsert', 'range']) self[m] = () => self
  self.maybeSingle = async () => {
    const r = res()
    return { ...r, data: Array.isArray(r.data) ? (r.data[0] ?? null) : r.data }
  }
  self.single = self.maybeSingle
  self.then = (f: (v: unknown) => unknown, rj?: (e: unknown) => unknown) => Promise.resolve(res()).then(f, rj)
  return self
}
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: chain } }))
vi.mock('@/lib/clicksend', () => ({ sendSMS: async () => ({}) }))

const fetchSpy = vi.fn(async () => new Response(JSON.stringify({ daily: { weathercode: [0, 63], temperature_2m_max: [20, 12] } }), { status: 200 }))
beforeEach(() => { h.calls.length = 0; h.rows = {}; fetchSpy.mockClear(); vi.stubGlobal('fetch', fetchSpy) })
afterEach(() => { vi.unstubAllGlobals() })

describe('waste-elimination-agent — weather reads real columns', () => {
  it('selects lat,lng,business_state and calls the forecast with the venue coordinates', async () => {
    h.rows.pos_products = [{ id: 'p1', name: 'Croissant', cost_price: 1, price: 4, category: 'bakery', prep_time_seconds: 600, shelf_life_days: 1 }]
    h.rows.businesses = [{ lat: -37.81, lng: 144.96, business_state: 'VIC' }]
    const { WasteEliminationAgent } = await import('./waste-elimination-agent')
    await new WasteEliminationAgent({ from: chain } as never).run('b1').catch(() => null)
    const bizSelect = h.calls.find(c => c.table === 'businesses' && c.select !== 'timezone')?.select /* LABOUR-TRUTH-1: the venue's time zone is read first now */
    expect(bizSelect).toBe('lat,lng,business_state')
    const weatherCall = (fetchSpy.mock.calls as unknown as Array<[string]>).find(c => String(c[0]).includes('open-meteo'))
    expect(weatherCall?.[0]).toContain('latitude=-37.81')
    expect(weatherCall?.[0]).toContain('longitude=144.96')
  })
})

describe('outcome-learning — RULE 6', () => {
  it('source: completed sales only, stock from pos_outlet_inventory.items_on_hand', async () => {
    const { readFileSync } = await import('node:fs')
    const { join } = await import('node:path')
    const src = readFileSync(join(process.cwd(), 'src/lib/aria/hypothesis/outcome-learning.ts'), 'utf8')
    const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
    expect(code).not.toMatch(/neq\('status', 'voided'\)/)
    expect(code).not.toMatch(/stock_quantity/)
    expect(code).toMatch(/from\('pos_outlet_inventory'\)[\s\S]{0,330}lte\('items_on_hand', 2\)/)
  })
})
