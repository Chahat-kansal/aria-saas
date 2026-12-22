import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  rows: [] as Array<Record<string, unknown>>, failUpdate: false, synth: vi.fn(), signals: [] as unknown[],
}))
vi.mock('@/lib/supabase-admin', () => ({
  supabaseAdmin: { from: () => {
    const f: Array<(r: Record<string, unknown>) => boolean> = []; let patch: Record<string, unknown> | null = null
    const q: Record<string, unknown> = {
      select: () => q, limit: () => q, order: () => q,
      eq: (c: string, v: unknown) => { f.push(r => r[c] === v); return q },
      in: (c: string, v: unknown[]) => { f.push(r => v.includes(r[c])); return q },
      gte: (c: string, v: string) => { f.push(r => String(r[c]) >= v); return q },
      update: (p: Record<string, unknown>) => { patch = p; return q },
    }
    const run = () => {
      if (patch && h.failUpdate) return { data: null, error: { message: 'down' } }
      const hit = h.rows.filter(r => f.every(x => x(r)))
      if (patch) hit.forEach(r => Object.assign(r, patch))
      return { data: hit, error: null }
    }
    q.maybeSingle = async () => { const r = run(); return { data: r.data?.[0] ?? null, error: r.error } }
    q.then = (ok: (v: unknown) => unknown) => Promise.resolve(run()).then(ok)
    return q
  } },
}))
vi.mock('./anomaly-synth', () => ({ synthesizeFromSignals: h.synth }))
vi.mock('./intelligence/alerts', () => ({ checkConditionAlerts: async () => 0 }))
vi.mock('./signal-engine', () => ({ computeAllSignalsForBusiness: async () => h.signals }))
vi.mock('./signal-store', () => ({ persistSignals: async () => {} }))

import { answerInsight } from './answer-insight'
import { foldInsights } from './insight-copies'
import { runSignalsForBusiness } from './signal-runner'

const T = 'Optimise Inventory System Configuration'
const row = (id: string, status = 'pending', business_id = 'b1', title = T) =>
  ({ id, business_id, status, title, source: 'signal_engine', created_at: new Date(Date.now() - 86_400_000).toISOString(), payload: { triggering_signals: ['dead_stock'] } })
beforeEach(() => { h.failUpdate = false; h.synth.mockReset(); h.signals = [{ signal_type: 'dead_stock', severity: 'alert' }]; h.rows = [row('1'), row('2'), row('3', 'pending', 'b1', 'optimise inventory  system configuration'), row('4', 'pending', 'b1', 'Another idea'), row('9', 'pending', 'b2')] })

describe('approving an idea', () => {
  it('answers every waiting copy once, and touches nothing else', async () => {
    expect((await answerInsight('b1', '1', 'approved')).ok).toBe(true)
    expect(h.rows.map(r => r.status)).toEqual(['approved', 'expired', 'expired', 'pending', 'pending'])
  })
  it("another business's idea is not found", async () => {
    expect(await answerInsight('b1', '9', 'approved')).toMatchObject({ ok: false, status: 404 })
  })
  it('a failed save says so', async () => { h.failUpdate = true; expect((await answerInsight('b1', '1', 'approved')).ok).toBe(false) })
  it('copies show as one card', () => { expect(foldInsights(h.rows.slice(0, 4)).map(r => [r.id, r.copies])).toEqual([['1', 3], ['4', 1]]) })
})

describe('an answered idea does not come back the next night', () => {
  for (const [status, severity, raised] of [['pending', 'alert', 0], ['approved', 'alert', 0], ['ignored', 'alert', 0], ['expired', 'alert', 1], ['approved', 'critical', 1], ['pending', 'critical', 0]] as const)
    it(`${status} + ${severity} → ${raised ? 'raised' : 'held'}`, async () => {
      h.rows = [row('1', status)]; h.signals = [{ signal_type: 'dead_stock', severity }]
      await runSignalsForBusiness('b1')
      expect(h.synth).toHaveBeenCalledTimes(raised)
    })
})

describe('timesheet approval is read back', () => {
  const src = readFileSync(join(__dirname, '../../app/api/pos/timesheets/route.ts'), 'utf8')
  it('the list asks for the approved column it is drawn from', () => expect(/select\('id, business_id[^']*\bapproved\b/.test(src)).toBe(true))
})
