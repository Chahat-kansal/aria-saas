import { describe, it, expect, vi, beforeEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { execSync } from 'node:child_process'

/**
 * FIX-SWEEP-A PHASE 5 — propose-only is enforced inside the executor itself, and Works checks it too.
 *
 * ASK-QUALITY-2 P6 put the propose-only check in front of executeAction on the two Ask execute paths.
 * Works (`lib/aria/works/run.ts`) called executeAction with only its capability table between it and a
 * price change, and the executor had no check of its own. Now: the chokepoint refuses, logs the
 * refusal, and writes nothing; Works skips the step before calling it.
 */

const h = vi.hoisted(() => ({ writes: [] as Array<{ table: string; op: string; payload: unknown }> }))
function chain(table: string) {
  const c: Record<string, unknown> = new Proxy({}, {
    get(_t, prop: string) {
      if (prop === 'then') return (res: (v: unknown) => unknown) => Promise.resolve({ data: null, error: null }).then(res)
      if (prop === 'maybeSingle') return async () => ({ data: null, error: null })
      return (...args: unknown[]) => {
        if (['update', 'insert', 'upsert', 'delete'].includes(prop)) h.writes.push({ table, op: prop, payload: args[0] })
        return c
      }
    },
  })
  return c
}
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => chain(t) } }))
vi.mock('@/lib/inventory/outlet-stock', () => ({ resolveOutletId: async () => 'o1', adjustOutletStock: async () => 0, setOutletStock: async () => ({}) }))
vi.mock('@/lib/aria/hypothesis/outcome-learning', () => ({ onActionExecuted: async () => undefined }))

const { executeAction } = await import('./action-executor')

const act = (type: string) => ({
  type, payload: { category: 'Coffee', price_change_type: 'increase_pct', price_change_value: 5 }, title: 't', description: 'd',
  preview: [], affected_count: 0, estimated_impact: '', reversible: true, risk: 'low', requires_confirmation: true,
}) as never

beforeEach(() => { h.writes.length = 0 })

describe('executeAction refuses propose-only types', () => {
  for (const type of ['bulk_price_update', 'create_roster']) {
    it(type + ' is refused, logged as a refusal, and changes nothing', async () => {
      const r = await executeAction(act(type), 'b1', 'u1')
      expect(r.ok).toBe(false)
      expect(r.error).toMatch(/needs your review/)
      const changed = h.writes.filter(w => w.table !== 'aria_action_log')
      expect(changed).toEqual([])
      const log = h.writes.find(w => w.table === 'aria_action_log')
      expect(JSON.stringify(log?.payload)).toContain('propose_only')
    })
  }
})

describe('Works never hands a propose-only step to the executor', () => {
  it('run.ts checks isProposeOnly before executeAction', () => {
    const src = readFileSync(join(__dirname, '..', 'works', 'run.ts'), 'utf8')
    const guard = src.indexOf('isProposeOnly({ type: cap.id })')
    expect(guard).toBeGreaterThan(-1)
    expect(guard).toBeLessThan(src.indexOf('await executeAction('))
  })
})

describe('the runner behind the chokepoint is test-only', () => {
  it('no production file imports runAction', () => {
    const out = execSync(`grep -rlE "import[^;]*\\brunAction\\b[^;]*from '[^']*action-executor'" ${join(process.cwd(), 'src')} || true`).toString()
    const prod = out.split('\n').filter(Boolean).filter(f => !/\.test\.tsx?$/.test(f))
    expect(prod).toEqual([])
  })
})
