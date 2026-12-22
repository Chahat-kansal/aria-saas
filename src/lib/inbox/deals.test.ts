import { describe, it, expect } from 'vitest'
import { newDeal, moveDeal, stageTotals, capDeals, MAX_DEALS } from './deals'

// INBOX-1 P3 — pipeline rules: stage changes are logged, unknown values stay unknown.

describe('pipeline', () => {
  const now = new Date('2026-12-21T00:00:00Z')
  it('a stage change is logged with who/from/to; the same stage logs nothing', () => {
    const d = newDeal({ title: 'Office lunch', kind: 'catering', value_cents: 48000, actor: 'owner' }, now)
    const q = moveDeal(d, 'quoted', 'owner', new Date('2026-12-22T00:00:00Z'))
    expect(q.history.map(h => [h.from, h.to, h.actor])).toEqual([[null, 'new', 'owner'], ['new', 'quoted', 'owner']])
    expect(moveDeal(q, 'quoted', 'owner')).toBe(q)
  })
  it('a deal with no value is counted as unknown, never $0', () => {
    const a = newDeal({ title: 'A', kind: 'event', value_cents: 10000, actor: 'owner' }, now)
    const b = newDeal({ title: 'B', kind: 'event', actor: 'owner' }, now)
    expect(stageTotals([a, b]).new).toEqual({ count: 2, value_cents: 10000, unknown: 1 })
  })
  it('over the cap, only old closed deals leave', () => {
    const open = Array.from({ length: MAX_DEALS }, (_, i) => newDeal({ title: 'o' + i, kind: 'other', actor: 'owner' }, now))
    const won = moveDeal(newDeal({ title: 'w', kind: 'other', actor: 'owner' }, now), 'won', 'owner', now)
    const out = capDeals([...open, won])
    expect(out).toHaveLength(MAX_DEALS)
    expect(out.find(d => d.id === won.id)).toBeUndefined()
  })
})
