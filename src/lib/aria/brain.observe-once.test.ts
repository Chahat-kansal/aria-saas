import { beforeEach, describe, expect, it, vi } from 'vitest'

// OBSERVE-ONCE-1 — a product that already has a waiting decision must not get another one, and must not
// cost another model call or push. Drives the real ariaObserve.
const h = vi.hoisted(() => ({ existing: [] as Array<{ id: string }>, readError: null as null | { message: string }, insight: vi.fn(), create: vi.fn(), filters: [] as string[] }))

vi.mock('@/lib/ai-router', () => ({ ariaInsight: h.insight }))
vi.mock('@/lib/decisions/createDecision', () => ({ createDecision: h.create }))
vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({
    from: (table: string) => {
      const q: Record<string, unknown> = {}
      for (const m of ['select', 'eq', 'or', 'limit']) q[m] = (...a: unknown[]) => { if (table === 'aria_autopilot_actions') h.filters.push(m + ':' + a.join('|')); return q }
      q.maybeSingle = async () => ({ data: null, error: null })
      q.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data: h.existing, error: h.readError }).then(ok)
      return q
    },
  }),
}))

import { ariaObserve } from './brain'

const low = { business_id: 'b1', category: 'inventory' as const, event_type: 'low_stock', data: { product_id: 'p1', product_name: 'Cortado', quantity: 0 } }

beforeEach(() => {
  h.existing = []; h.readError = null; h.filters = []
  h.insight.mockReset().mockResolvedValue(JSON.stringify({ title: 'Cortado out', description: '0 left' }))
  h.create.mockReset().mockResolvedValue('d1')
})

describe('OBSERVE-ONCE-1', () => {
  it('raises the first one', async () => {
    await ariaObserve(low)
    expect(h.create).toHaveBeenCalledTimes(1)
  })
  it('stays silent, with no model call, when that product already has one', async () => {
    h.existing = [{ id: 'old' }]
    await ariaObserve(low)
    expect(h.insight).not.toHaveBeenCalled()
    expect(h.create).not.toHaveBeenCalled()
    expect(h.filters).toContain('eq:action_data->>product_id|p1')
    expect(h.filters).toContain('eq:business_id|b1')
  })
  it('skips rather than repeats when the check cannot be read', async () => {
    h.readError = { message: 'boom' }
    await ariaObserve(low)
    expect(h.create).not.toHaveBeenCalled()
  })
  it('never holds back an observation that names no product', async () => {
    h.existing = [{ id: 'old' }]
    await ariaObserve({ ...low, category: 'sales', data: { hour: 15 } })
    expect(h.create).toHaveBeenCalledTimes(1)
  })
})
