import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { schemaDb, type SchemaDb } from '@/lib/testing/schema-db'
import { fakeEngine, type FakeRun } from '@/lib/durable/fake-engine'

/**
 * M24 — an approved plan is carried out ONCE, by the engine or by the request, however many times anything is started. The database and the engine
 * are stand-ins; the plan, the claim, the runner, the workflow and the report are the real ones. Nothing here can reach a model or change a shop.
 */
const h = vi.hoisted(() => ({
  db: null as unknown as SchemaDb, e: null as unknown as ReturnType<typeof import('@/lib/durable/fake-engine').fakeEngine>,
  did: [] as string[], act: null as null | (() => Promise<unknown>), read: null as null | (() => Promise<unknown>), attempt: 1,
}))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => h.db.from(t) } }))
vi.mock('@/lib/moat/recordEvent', () => ({ recordEvent: async (e: { event_type: string }) => { h.did.push('event:' + e.event_type) } }))
vi.mock('@/lib/aria/ask/action-executor', () => ({ executeAction: async (a: { type: string }) => { h.did.push('did:' + a.type); return h.act ? h.act() : { ok: true, affected_count: 1, rollback_available: true } } }))
vi.mock('@/lib/aria/radar/loss-detector', () => ({ detectLosses: async () => [] }))
vi.mock('@/lib/aria/revenue-snapshot', () => ({ getRevenueSnapshot: async () => { h.did.push('read'); return h.read ? h.read() : { revenue: 10, transaction_count: 1, provenance: {} } }, getRevenueForRange: async () => ({}), getRevenueComparison: async () => ({}) }))
vi.mock('workflow', () => ({ getStepMetadata: () => ({ attempt: h.attempt, maxAttempts: 3 }) }))
vi.mock('workflow/api', () => ({ start: (...a: [unknown, unknown[], never]) => h.e.api.start(...a), getRun: (id: string) => h.e.api.getRun(id) }))
vi.mock('workflow/runtime', () => ({ getWorld: () => h.e.runtime.getWorld() }))
import { startPlan } from './start-plan'
import { runPlanStep } from './run'
import { loadPlan } from './persist'
import { worksPlanWorkflow } from '@/workflows/works-plan'

const step = (i: number, type: string | null, data: Record<string, unknown> = {}, more: Record<string, unknown> = {}) => ({
  id: 's' + i, business_id: 'b', plan_id: 'p', step_index: i, title: 'Step ' + i, description: '', status: 'pending', kind: 'plan_step', action_type: type,
  action_data: data, domain: 'supply', requires_stepup: false, outcome_note: null, outcome_data: null, resolved_at: null, triggered_by: 'aria_works', ...more })
const STOCK = { product_name: 'Oat milk', adjust_type: 'set', quantity: 4 }
const row = (i: number) => h.db.tables.aria_autopilot_actions[i - 1]
const plan = () => h.db.tables.aria_plans[0]
const count = (w: string) => h.did.filter(x => x === w).length
/** The engine really runs the workflow, as the queue would. */
const engineRuns = () => { h.e.deliver = (r: FakeRun) => { h.e.begin(r); void (r.workflow as (...a: unknown[]) => Promise<unknown>)(...r.args).then(() => { r.status = 'completed' }) } }

beforeEach(() => {
  h.e = fakeEngine(); h.did = []; h.act = null; h.read = null; h.attempt = 1
  h.db = schemaDb({
    aria_plans: [{ id: 'p', business_id: 'b', conversation_id: null, request: 'Sort the oat milk', title: 'Oat milk', status: 'approved', unplannable_reason: null, report: null, created_at: '2026-12-26T00:00:00Z', approved_at: '2026-12-26T00:01:00Z', approved_by: 'u', completed_at: null }],
    aria_autopilot_actions: [step(1, 'read_revenue_day', { date: '2026-12-25' }), step(2, 'adjust_stock', STOCK), step(3, 'create_promotion', {}, { requires_stepup: true }), step(4, null)],
  })
  vi.stubEnv('ARIA_DURABLE', 'local')
  for (const k of ['log', 'warn', 'error'] as const) vi.spyOn(console, k).mockImplementation(() => {})
})
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks() })

describe('M24 — the same plan started twice', () => {
  it('two taps at the same moment: one run, each step once, one report', async () => {
    engineRuns()
    const [a, b] = await Promise.all([startPlan('p', 'b', 'u'), startPlan('p', 'b', 'u')])
    const won = a.ok ? a : b, lost = a.ok ? b : a
    expect(lost).toEqual({ ok: false, reason: 'This plan is already running.' })
    expect(won).toMatchObject({ ok: true, finished: true })
    expect(h.e.runs).toHaveLength(1)
    expect([count('read'), count('did:adjust_stock'), count('event:job_completed')]).toEqual([1, 1, 1])
    expect(plan().status).toBe('reported')
  })
  it('the engine starts the same run a second time: nothing is done again', async () => {
    plan().status = 'running'
    await Promise.all([worksPlanWorkflow('p', 'b', 'u'), worksPlanWorkflow('p', 'b', 'u')])
    await worksPlanWorkflow('p', 'b', 'u')
    expect([count('did:adjust_stock'), count('event:job_completed')]).toEqual([1, 1])
  })
  it('one step delivered twice at the same moment is done once, by its own row', async () => {
    const s = (await loadPlan('p', 'b'))!.steps[1]
    const both = await Promise.all([runPlanStep(s, 'b', 'u'), runPlanStep(s, 'b', 'u')])
    expect(count('did:adjust_stock')).toBe(1)
    expect(both.map(o => o.result).sort()).toEqual(['ran', 'skipped'])
  })
  it('a plan nobody has claimed is not touched, even if the engine is told to run it', async () => {
    for (const status of ['proposed', 'approved', 'reported', 'abandoned']) {
      plan().status = status
      await worksPlanWorkflow('p', 'b', 'u')
      expect(plan().status).toBe(status)
    }
    expect(h.did).toEqual([])
  })
})

describe('M24 — which steps wait for a person did not change', () => {
  it('the promotion and the step Aria cannot do are left exactly as they were, by both ways of running', async () => {
    const before = [{ ...row(3) }, { ...row(4) }]
    for (const durable of ['local', 'off']) {
      vi.stubEnv('ARIA_DURABLE', durable); plan().status = 'approved'; h.e = fakeEngine(); engineRuns()
      const r = await startPlan('p', 'b', 'u')
      expect([row(3), row(4)]).toEqual(before)
      expect(r.ok && r.outcomes.slice(2).map(o => [o.result, o.note])).toEqual([
        ['skipped', expect.stringMatching(/^Left for you — .*Nothing was done to it\.$/)], ['skipped', 'Aria has no way to do this one — it needs a person.'],
      ])
    }
    expect(h.did.filter(d => d.startsWith('did:') && d !== 'did:adjust_stock')).toEqual([])
  })
  it('the engine and the request report the same plan in the same words', async () => {
    const said: string[] = []
    for (const durable of ['local', 'off']) {
      vi.stubEnv('ARIA_DURABLE', durable); h.e = fakeEngine(); engineRuns()
      Object.assign(plan(), { status: 'approved', report: null }); Object.assign(row(1), step(1, 'read_revenue_day', { date: '2026-12-25' })); Object.assign(row(2), step(2, 'adjust_stock', STOCK))
      const r = await startPlan('p', 'b', 'u')
      said.push(JSON.stringify(r.ok && r.outcomes.map(o => [o.step_index, o.result, o.note])) + plan().report)
    }
    expect(said[0]).toBe(said[1])
  })
})

describe('M24 — when the engine is not there, or cannot be asked', () => {
  it('no engine: this request does it all, as before', async () => {
    vi.stubEnv('ARIA_DURABLE', 'off')
    expect(await startPlan('p', 'b', 'u')).toMatchObject({ ok: true, finished: true, report: { ok: true } })
    expect(h.e.runs).toHaveLength(0)
    expect([count('did:adjust_stock'), plan().status]).toEqual([1, 'reported'])
  })
  it('we cannot tell whether it has the plan: this request goes ahead, and even if the engine did too, each step is done once', async () => {
    h.e.deliver = (r: FakeRun) => { h.e.begin(r); void (r.workflow as (...a: unknown[]) => Promise<unknown>)(...r.args); h.e.readError = () => new Error('down') }
    vi.spyOn(Date, 'now').mockImplementation((() => { let t = 1.8e12; return () => (t += 5_000) })())
    const r = await startPlan('p', 'b', 'u')
    expect(r).toMatchObject({ ok: true, finished: true })
    expect(count('did:adjust_stock')).toBe(1)
    expect(plan().status).toBe('reported')
  })
  it('still going when our time is up: it says so, with what is done so far, and the step in hand is not called a failure', async () => {
    engineRuns(); let done = (_: unknown) => {}
    h.act = () => new Promise(r => { done = r })
    const r = await startPlan('p', 'b', 'u', 0)
    expect(r).toMatchObject({ ok: true, finished: false, run_id: 'wrun_1' })
    await new Promise(x => setTimeout(x, 5))
    const later = await loadPlan('p', 'b')
    expect(later!.plan.status).toBe('running')
    const { outcomesFromRows } = await import('./run'); const { rehydratePlan } = await import('./plan-shape')
    expect(outcomesFromRows(later!).map(o => o.step_index)).toEqual([1, 3, 4])
    expect(rehydratePlan(later!.plan, later!.steps).outcomes.map(o => o.step_index)).toEqual([1, 3])
    done({ ok: true, affected_count: 1 })
    await new Promise(x => setTimeout(x, 20))
    expect(plan().status).toBe('reported')
  })
})

describe('M24 — a step that goes wrong', () => {
  it('stopped half way: it is not done again, and the report does not claim to know', async () => {
    plan().status = 'running'
    Object.assign(row(2), { outcome_note: 'Aria started this step and did not hear back, so it may or may not have gone through. Check before doing it again.', outcome_data: { started: true }, resolved_at: '2026-12-26T00:02:00Z' })
    await worksPlanWorkflow('p', 'b', 'u')
    expect(count('did:adjust_stock')).toBe(0)
    expect(plan().report).toMatch(/1 of 4 steps did not go through/)
    expect(plan().report).toMatch(/2\. Step 2 — NOT KNOWN IF IT WENT THROUGH\n +Aria started this step and did not hear back/)
  })
  it('looking something up may be tried again; its failure is written down only on the last try', async () => {
    const s = (await loadPlan('p', 'b'))!.steps[0]
    h.read = async () => { throw new Error('timeout') }
    await expect(runPlanStep(s, 'b', 'u', true)).rejects.toThrow('timeout')
    expect(row(1).resolved_at).toBeNull()
    expect(await runPlanStep(s, 'b', 'u', false)).toMatchObject({ result: 'failed', note: 'It did not go through: timeout' })
  })
  it('changing something is never handed back to be tried again', async () => {
    const s = (await loadPlan('p', 'b'))!.steps[1]
    h.act = async () => { throw new Error('timeout') }
    expect(await runPlanStep(s, 'b', 'u', true)).toMatchObject({ result: 'failed' })
    const src = (await import('node:fs')).readFileSync('src/workflows/works-plan.ts', 'utf8')
    expect(src).toMatch(/^change\.maxRetries = 0$/m)
    expect(src).toMatch(/s\.reads \? lookUp\(.*\) : change\(/)
  })
  it('if the step cannot be claimed it is not done', async () => {
    const s = (await loadPlan('p', 'b'))!.steps[1]
    h.db.fail['aria_autopilot_actions:update'] = 'down'
    expect((await runPlanStep(s, 'b', 'u')).note).toMatch(/could not be claimed, so it was not done/)
    expect(count('did:adjust_stock')).toBe(0)
  })
})
