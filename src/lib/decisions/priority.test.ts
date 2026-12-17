import { describe, it, expect, vi, beforeEach } from 'vitest'

// LIVE-REPAIR-1 — a decision must never be lost to the priority CHECK constraint.
//
// The constraint (read from production 18 Dec 2026):
//   aria_autopilot_actions: CHECK (priority = ANY (ARRAY['urgent','important','routine']))
// The failure it caused (production log, 17 Dec 2026 15:00 UTC):
//   [createDecision] insert failed parallel_review … "aria_autopilot_actions_priority_check"
//
// MUTATION CHECK: in createDecision.ts put back `if (priority !== null) row.priority = priority`
// and the "writes a word the database accepts" tests below go red.

const ALLOWED = ['urgent', 'important', 'routine']
const inserted: Record<string, unknown>[] = []

vi.mock('@/lib/supabase-admin', () => ({
  supabaseAdmin: {
    from: () => ({
      insert: (row: Record<string, unknown>) => {
        inserted.push(row)
        // Behave like the real constraint: a word outside the three is rejected.
        const p = row.priority
        const rejected = p !== undefined && !ALLOWED.includes(String(p))
        return {
          select: () => ({
            maybeSingle: async () => rejected
              ? { data: null, error: { message: 'violates check constraint "aria_autopilot_actions_priority_check"' } }
              : { data: { id: 'decision-1' }, error: null },
          }),
        }
      },
    }),
  },
}))
vi.mock('@/lib/moat/recordEvent', () => ({ recordEvent: vi.fn(async () => undefined) }))
vi.mock('@/lib/push/notifyOwner', () => ({ notifyOwner: vi.fn(async () => undefined) }))

import { normalizeDecisionPriority } from './priority'
import { createDecision } from './createDecision'

const base = {
  business_id: '00000000-0000-4000-a000-000000000001',
  domain: 'growth' as const,
  kind: 'parallel_review',
  title: 'Parallel briefing insight — review recommended',
  emit: false,
  notify: false,
}

describe('normalizeDecisionPriority', () => {
  it('keeps the three words the database accepts', () => {
    for (const p of ALLOWED) expect(normalizeDecisionPriority(p)).toBe(p)
  })
  it('maps the other vocabularies callers use', () => {
    expect(normalizeDecisionPriority('high')).toBe('urgent')
    expect(normalizeDecisionPriority('critical')).toBe('urgent')
    expect(normalizeDecisionPriority('medium')).toBe('important')
    expect(normalizeDecisionPriority('low')).toBe('routine')
    expect(normalizeDecisionPriority('none')).toBe('routine')
    expect(normalizeDecisionPriority(' HIGH ')).toBe('urgent')
  })
  it('leaves an absent priority absent', () => {
    expect(normalizeDecisionPriority(null)).toBeNull()
    expect(normalizeDecisionPriority(undefined)).toBeNull()
    expect(normalizeDecisionPriority('')).toBeNull()
  })
  it('never returns a word outside the constraint', () => {
    for (const p of ['x', 'P1', 'normal', 'soon', '3']) expect(ALLOWED).toContain(normalizeDecisionPriority(p))
  })
})

describe('createDecision — priority reaches the database in a word it accepts', () => {
  beforeEach(() => { inserted.length = 0 })

  it("creates the decision the parallel orchestrator sends with priority 'medium'", async () => {
    const id = await createDecision({ ...base, priority: 'medium' })
    expect(id).toBe('decision-1')
    expect(inserted[0].priority).toBe('important')
  })

  it('writes a word the database accepts for every vocabulary seen in callers', async () => {
    for (const p of ['high', 'medium', 'low', 'critical', 'urgent', 'important', 'routine', 'none']) {
      inserted.length = 0
      const id = await createDecision({ ...base, priority: p })
      expect(id, 'priority ' + p).toBe('decision-1')
      expect(ALLOWED).toContain(inserted[0].priority)
    }
  })

  it('still leaves the column unset when no priority is given', async () => {
    await createDecision({ ...base })
    expect('priority' in inserted[0]).toBe(false)
  })
})
