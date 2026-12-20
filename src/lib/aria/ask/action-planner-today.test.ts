import { describe, it, expect, vi } from 'vitest'

/**
 * FIX-ROSTER-TZ P4 — the planner is told the VENUE's date. At 07:00 AEDT Monday 21 Dec 2026 the UTC date
 * is still Sunday 20 Dec; the planner used to be told "Today's date: 2026-12-20", so "from today" and
 * "next Tuesday" were resolved a day early. Mutation: put back `new Date().toISOString().slice(0, 10)` →
 * this goes red.
 */
const sent: string[] = []
vi.mock('@/lib/ai/gateway', () => ({
  callModel: async (req: { userPrompt?: string }) => { sent.push(String(req.userPrompt ?? '')); return { raw: 'null', cost_cents: 0, tool_calls: [] } },
}))
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Melbourne' }))
vi.mock('@/lib/supabase-admin', () => {
  const q: Record<string, unknown> = {}
  for (const m of ['select', 'eq', 'order', 'limit', 'in', 'gte', 'lte']) q[m] = () => q
  q.then = (res: (v: unknown) => unknown) => res({ data: [], error: null })
  q.maybeSingle = async () => ({ data: null, error: null })
  return { supabaseAdmin: { from: () => q } }
})

const { planAction } = await import('./action-planner')

describe('planAction — today is the venue\'s date', () => {
  it('07:00 Melbourne Monday → the prompt says 2026-12-21', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-20T20:00:00Z'), toFake: ['Date'] })
    try {
      await planAction('Put 10% off coffee from today', 'b1').catch(() => null)
    } finally { vi.useRealTimers() }
    expect(sent.length).toBeGreaterThan(0)
    expect(sent[0]).toContain("Today's date: 2026-12-21")
    expect(sent[0]).not.toContain('2026-12-20')
  })
})
