import { describe, it, expect, vi, beforeEach } from 'vitest'
import { priorQuarter, quarterForYmd } from './bas-agent'

/**
 * FIX-SWEEP-A PHASE 7 — generateBasDraft no longer returns a payable figure for a draft that was
 * never saved. The bas_drafts upsert's error used to be discarded.
 */

const h = vi.hoisted(() => ({ upsertError: null as null | { message: string }, upserts: 0 }))
function chain(table: string) {
  const self: Record<string, unknown> = {}
  for (const m of ['select', 'eq', 'neq', 'gte', 'lte', 'lt', 'gt', 'in', 'is', 'order', 'limit', 'not', 'or', 'range']) self[m] = () => self
  self.maybeSingle = async () => ({ data: null, error: null })
  self.single = async () => ({ data: null, error: null })
  self.upsert = () => {
    if (table === 'bas_drafts') h.upserts++
    return { then: (res: (v: unknown) => unknown) => Promise.resolve({ data: null, error: table === 'bas_drafts' ? h.upsertError : null }).then(res) }
  }
  self.then = (res: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(res)
  return self
}
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: chain } }))

beforeEach(() => { h.upsertError = null; h.upserts = 0 })

const run = async () => {
  const { BasAgent } = await import('./bas-agent')
  const agent = new BasAgent({ from: chain } as never)
  return agent.generateBasDraft('b1', new Date('2026-10-01'), new Date('2026-12-31'))
}

describe('generateBasDraft — the save is checked', () => {
  it('a rejected bas_drafts save throws instead of reporting a draft', async () => {
    h.upsertError = { message: 'violates check constraint' }
    await expect(run()).rejects.toThrow(/bas_drafts save failed: violates check constraint/)
    expect(h.upserts).toBe(1)
  })

  it('a successful save returns the draft summary', async () => {
    const r = await run()
    expect(h.upserts).toBe(1)
    expect(typeof r.totalPayable).toBe('number')
  })
})

describe('priorQuarter', () => {
  it('is the quarter before, across the financial-year boundary too', () => {
    expect(priorQuarter(quarterForYmd('2027-01-01')).quarter).toBe('Q2 FY2027')
    expect(priorQuarter(quarterForYmd('2026-07-15')).quarter).toBe('Q4 FY2026')
  })
})
