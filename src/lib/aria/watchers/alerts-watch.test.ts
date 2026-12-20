import { describe, it, expect, vi, beforeEach } from 'vitest'
import { makeTestDb, type TestDb } from '@/lib/aria/proactive/test-db'

/**
 * OTHER-AI-45 P2 — a chat watcher fires on the real condition and reaches the OWNER; a plain stock alert keeps its
 * old behaviour. The fake DB is the proactive suite's; `count` and `ilike` are added here (it has neither).
 */
const h = vi.hoisted(() => ({ db: null as unknown as TestDb, delivered: [] as Array<Record<string, unknown>>, actions: [] as Array<Record<string, unknown>> }))
function withCount(q: Record<string, unknown>): Record<string, unknown> {
  const then = q.then as (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => Promise<unknown>
  q.then = (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => then((r: unknown) => { const x = r as { data: unknown[] | null }; return res({ ...x, count: Array.isArray(x.data) ? x.data.length : 0 }) }, rej)
  q.ilike = () => q
  for (const k of ['eq', 'gte', 'select', 'limit', 'is', 'lte']) { const f = q[k] as (...a: unknown[]) => unknown; q[k] = (...a: unknown[]) => { f(...a); return q } }
  return q
}
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => withCount(h.db.from(t) as Record<string, unknown>) } }))
vi.mock('@/lib/aria/upsert-aria-action', () => ({ upsertAriaAction: async (r: Record<string, unknown>) => { h.actions.push(r) } }))
vi.mock('@/lib/clicksend', () => ({ sendSMS: async () => ({ ok: true }) }))
vi.mock('@/lib/aria/proactive/channels', () => ({ deliverToOwner: async (a: Record<string, unknown>) => { h.delivered.push(a); return { channels: {} } } }))

const { checkConditionAlerts } = await import('@/lib/aria/intelligence/alerts')
const BID = 'b1'

beforeEach(() => {
  h.delivered = []; h.actions = []
  h.db = makeTestDb({
    pos_products: [
      { id: 'p1', business_id: BID, is_active: true, name: 'Oat milk', stock_quantity: 3, reorder_point: 6, low_stock_threshold: 2 },
      { id: 'p2', business_id: BID, is_active: true, name: 'Soy milk', stock_quantity: 3, reorder_point: null, low_stock_threshold: null },
    ],
    pos_sales: [], businesses: [{ id: BID, name: 'Sip', alert_sms_enabled: false }],
    aria_condition_alerts: [],
  })
})

describe('OTHER-AI-45 P2 — watchers fire and reach the owner', () => {
  it('"oat milk below par" fires (3 < par 6) and is delivered to the owner once', async () => {
    h.db.tables.aria_condition_alerts.push({ id: 'a1', business_id: BID, is_active: true, name: 'Watch: Oat milk below par (6)', condition_type: 'stock_below', condition_config: { product_id: 'p1', par: true, source: 'ask' }, trigger_count: 0, last_triggered_at: null })
    expect(await checkConditionAlerts(BID)).toBe(1)
    expect(h.delivered).toHaveLength(1)
    expect(String(h.delivered[0].body)).toMatch(/Oat milk \(3 left\)/)
  })
  it('no par set → unknown, not low: nothing fires', async () => {
    h.db.tables.aria_condition_alerts.push({ id: 'a2', business_id: BID, is_active: true, name: 'Watch: Soy', condition_type: 'stock_below', condition_config: { product_id: 'p2', par: true, source: 'ask' }, trigger_count: 0 })
    expect(await checkConditionAlerts(BID)).toBe(0)
    expect(h.delivered).toHaveLength(0)
  })
  it('a plain (page-made) stock alert keeps its old threshold rule and does not use the owner delivery', async () => {
    h.db.tables.aria_condition_alerts.push({ id: 'a3', business_id: BID, is_active: true, name: 'Low soy', condition_type: 'stock_below', condition_config: { product_id: 'p2', threshold: 10 }, trigger_count: 0 })
    expect(await checkConditionAlerts(BID)).toBe(1)
    expect(h.delivered).toHaveLength(0)
    expect(h.actions).toHaveLength(1)
  })
  it('voids over the line fire; at the line they do not', async () => {
    const now = new Date().toISOString()
    h.db.tables.pos_sales.push(...[1, 2, 3].map(i => ({ id: 'v' + i, business_id: BID, status: 'voided', created_at: now })))
    h.db.tables.aria_condition_alerts.push({ id: 'a4', business_id: BID, is_active: true, name: 'Watch: Voids over 3', condition_type: 'voids_above', condition_config: { threshold: 3, period_hours: 24, source: 'ask' }, trigger_count: 0 })
    expect(await checkConditionAlerts(BID)).toBe(0)
    h.db.tables.pos_sales.push({ id: 'v4', business_id: BID, status: 'voided', created_at: now })
    expect(await checkConditionAlerts(BID)).toBe(1)
    expect(String(h.delivered[0].body)).toMatch(/^4 voids/)
  })
})
