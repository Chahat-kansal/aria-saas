import { describe, it, expect, vi, beforeEach } from 'vitest'

const createDecision = vi.fn(async (_p: Record<string, unknown>) => 'dec-1')
vi.mock('@/lib/decisions/createDecision', () => ({ createDecision: (p: Record<string, unknown>) => createDecision(p) }))

import { runTillFraudWatch } from './till-fraud-watch-run'
import type { SupabaseClient } from '@supabase/supabase-js'

// SCAM-1 runner — proves the read → flag → ONE card path and the per-day dedupe against a fake
// client. Mechanism-level: the real tables are exercised by the cron, not here.

type Tables = Record<string, unknown[]>
function fakeSb(tables: Tables, calls: string[] = []): SupabaseClient {
  return {
    from(table: string) {
      const q: Record<string, unknown> = {}
      const chain = () => q
      for (const m of ['select', 'eq', 'gte', 'lte', 'in', 'or', 'limit', 'order', 'range']) q[m] = (...a: unknown[]) => { calls.push(table + '.' + m + ':' + JSON.stringify(a)); return chain() }
      q.then = (res: (v: { data: unknown[]; error: null }) => unknown) => res({ data: tables[table] ?? [], error: null })
      return q
    },
  } as unknown as SupabaseClient
}

const DAY = '2026-12-18'
const orphan = { id: 'r1', created_at: '2026-12-18T01:00:00.000Z', total_amount: -25, original_sale_id: null, parent_sale_id: null }

describe('runTillFraudWatch', () => {
  beforeEach(() => createDecision.mockClear())

  it('raises exactly one money-domain card when something is flagged', async () => {
    const r = await runTillFraudWatch(fakeSb({ pos_sales: [orphan] }), 'biz', 'Australia/Melbourne', DAY)
    expect(r.proposed).toBe(true)
    expect(createDecision).toHaveBeenCalledTimes(1)
    const p = createDecision.mock.calls[0][0]
    expect(p.domain).toBe('money')
    expect(p.kind).toBe('till_fraud_watch')
    expect((p.payload as Record<string, unknown>).day).toBe(DAY)
  })

  it('does not raise a second card for the same day', async () => {
    const r = await runTillFraudWatch(fakeSb({ pos_sales: [orphan], aria_autopilot_actions: [{ id: 'old' }] }), 'biz', 'Australia/Melbourne', DAY)
    expect(r.skipped).toBe('already_raised')
    expect(createDecision).not.toHaveBeenCalled()
  })

  it('reads voids from every void writer — a null last_edited_at falls back to created_at', async () => {
    const calls: string[] = []
    await runTillFraudWatch(fakeSb({}, calls), 'biz', 'Australia/Melbourne', DAY)
    expect(calls.some(c => c.startsWith('pos_sales.or:') && c.includes('last_edited_at.is.null') && c.includes('created_at.gte.'))).toBe(true)
  })

  it('raises nothing on a clean day', async () => {
    const r = await runTillFraudWatch(fakeSb({}), 'biz', 'Australia/Melbourne', DAY)
    expect(r.skipped).toBe('nothing_to_raise')
    expect(createDecision).not.toHaveBeenCalled()
  })

  it('a read error throws — never read as a clean day', async () => {
    const sb = { from: () => { const q: Record<string, unknown> = {}; for (const m of ['select', 'eq', 'gte', 'lte', 'in', 'or', 'limit', 'order', 'range']) q[m] = () => q; q.then = (res: (v: unknown) => unknown) => res({ data: null, error: { message: 'boom' } }); return q } } as unknown as SupabaseClient
    await expect(runTillFraudWatch(sb, 'biz', 'Australia/Melbourne', DAY)).rejects.toThrow('boom')
  })
})
