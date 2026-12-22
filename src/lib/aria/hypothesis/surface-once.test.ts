import { beforeEach, describe, expect, it, vi } from 'vitest'

// OBSERVE-ONCE-1 — the same idea, written again as a new hypothesis row, must not become a second card.
const h = vi.hoisted(() => ({ shown: [] as Array<{ title: string }>, shownErr: null as null | { message: string }, candidates: [] as unknown[], create: vi.fn() }))
vi.mock('@/lib/decisions/createDecision', () => ({ createDecision: h.create }))
vi.mock('@/lib/supabase-admin', () => ({
  supabaseAdmin: {
    from: (table: string) => {
      let head = false
      const q: Record<string, unknown> = {}
      for (const m of ['eq', 'is', 'or', 'gte', 'gt', 'in', 'not', 'limit', 'order', 'update', 'insert', 'neq', 'lt', 'lte']) q[m] = () => q
      q.select = (_c?: string, o?: { head?: boolean }) => { head = !!o?.head; return q }
      q.maybeSingle = async () => ({ data: { id: 'x' }, error: null })
      q.then = (ok: (v: unknown) => unknown) => Promise.resolve(
        head ? { count: 0, data: null, error: null }
          : table === 'aria_autopilot_actions' ? { data: h.shownErr ? null : h.shown, error: h.shownErr }
          : table === 'aria_hypotheses' ? { data: h.candidates, error: null }
          : { data: [], error: null }).then(ok)
      return q
    },
  },
}))
import * as mod from './surface-to-decisions'
const run = Object.values(mod).find(v => typeof v === 'function') as (b: string) => Promise<unknown>
const hyp = (id: string, title: string) => ({ id, title, description: 'd', category: 'ops', confidence: 0.9, predicted_impact_cents: null, risk_level: 'low', expires_at: null })

beforeEach(() => { h.shown = []; h.shownErr = null; h.candidates = []; h.create.mockReset().mockResolvedValue('d1') })

describe('surfacing an idea once', () => {
  it('shows a new idea', async () => {
    h.candidates = [hyp('1', 'Clear dead stock')]
    await run('b1')
    expect(h.create).toHaveBeenCalledTimes(1)
  })
  it('does not show one already in front of the owner, whatever its case', async () => {
    h.shown = [{ title: 'clear dead stock ' }]
    h.candidates = [hyp('2', 'Clear dead stock')]
    await run('b1')
    expect(h.create).not.toHaveBeenCalled()
  })
  it('shows one of two twins written the same night', async () => {
    h.candidates = [hyp('3', 'Clear dead stock'), hyp('4', 'Clear dead stock')]
    await run('b1')
    expect(h.create).toHaveBeenCalledTimes(1)
  })
  it('shows nothing when the check cannot be read', async () => {
    h.shownErr = { message: 'boom' }
    h.candidates = [hyp('5', 'New idea')]
    await run('b1')
    expect(h.create).not.toHaveBeenCalled()
  })
})
