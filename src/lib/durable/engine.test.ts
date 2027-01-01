import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { WorkflowStartError } from 'workflow/errors'
import { fakeEngine, type FakeRun } from './fake-engine'

const h = vi.hoisted(() => ({ e: null as unknown as ReturnType<typeof import('./fake-engine').fakeEngine> }))
vi.mock('workflow/api', () => ({ start: (...a: [unknown, unknown[], never]) => h.e.api.start(...a), getRun: (id: string) => h.e.api.getRun(id) }))
vi.mock('workflow/runtime', () => ({ getWorld: () => h.e.runtime.getWorld() }))
import { engineOff, startDurable } from './engine'

const wf = { workflowId: 'workflow//./x//y' }
const go = (token = 't') => startDurable(wf, [], { token, keep: '1 hour', waitMs: 30 })
const lines: string[] = []

beforeEach(() => {
  h.e = fakeEngine(); lines.length = 0
  vi.stubEnv('ARIA_DURABLE', 'local')
  for (const k of ['log', 'warn', 'error'] as const) vi.spyOn(console, k).mockImplementation((m: string) => { lines.push(k + ' ' + m) })
})
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks() })

describe('M24 — the same job started twice is one run', () => {
  it('twice in a row, and ten at the same moment', async () => {
    expect((await go()).state).toBe('started')
    expect(await go()).toEqual({ state: 'duplicate', runId: 'wrun_1' })
    const ten = await Promise.all(Array.from({ length: 10 }, () => go('other')))
    expect(ten.filter(r => r.state === 'started')).toHaveLength(1)
    expect(ten.filter(r => r.state === 'duplicate')).toHaveLength(9)
    expect(h.e.runs).toHaveLength(2)
  })
})

describe('M24 — "do it the old way" is only said when the engine cannot also do it', () => {
  it('no engine here: nothing is started, and the log says so', async () => {
    vi.stubEnv('ARIA_DURABLE', ''); vi.stubEnv('VERCEL_DEPLOYMENT_ID', '')
    const r = await go()
    expect(r.state).toBe('unavailable')
    expect(h.e.runs).toHaveLength(0)
    expect(lines.join()).toMatch(/warn \[durable\] t: unavailable — .*VERCEL_DEPLOYMENT_ID.*Doing the work here instead/)
  })
  it('on Vercel it is on; ARIA_DURABLE=off turns it off there too', () => {
    expect(engineOff({ VERCEL_DEPLOYMENT_ID: 'dpl_1' })).toBeNull()
    expect(engineOff({ VERCEL_DEPLOYMENT_ID: 'dpl_1', ARIA_DURABLE: 'off' })).toMatch(/switched off/)
    expect(engineOff({ VERCEL: '1' })).toMatch(/system environment variables/)
  })
  it('refused outright', async () => {
    h.e.startError = () => new Error('401')
    expect((await go()).state).toBe('unavailable')
  })
  it('accepted, but nothing ever picks it up: the run is called off first, and a late delivery then does nothing', async () => {
    h.e.deliver = () => {}
    expect((await go()).state).toBe('unavailable')
    const run = h.e.runs[0]
    expect(run.status).toBe('cancelled')
    expect(h.e.begin(run)).toBe(false)
  })
  it('it broke before its first step', async () => {
    h.e.deliver = (r: FakeRun) => { r.status = 'failed' }
    expect((await go()).state).toBe('unavailable')
  })
  it('a run that says "running" but has begun no step is not taken for started', async () => {
    h.e.deliver = (r: FakeRun) => { r.status = 'running' }
    expect((await go()).state).toBe('unavailable')
    expect(h.e.runs[0].status).toBe('cancelled')
  })
})

describe('M24 — when we cannot tell, we say we cannot tell', () => {
  it('it begins at the very moment we give up', async () => {
    h.e.deliver = () => {}
    const getRun = h.e.api.getRun
    h.e.api.getRun = (id: string) => ({ ...getRun(id), get status() { return getRun(id).status }, cancel: async () => { h.e.begin(h.e.runs[0]); await getRun(id).cancel() } }) as never
    const r = await go()
    expect(r).toMatchObject({ state: 'unknown', runId: 'wrun_1' })
    expect(lines.some(l => l.startsWith('error'))).toBe(true)
  })
  it('its record cannot be read', async () => {
    h.e.deliver = () => { h.e.readError = () => new Error('down') }
    expect((await go()).state).toBe('unknown')
  })
  it('the start was never confirmed, and the engine does not know the run: it could still appear', async () => {
    h.e.startError = () => new WorkflowStartError('wrun_lost', 'queue', new Error('timeout'))
    expect(await go()).toMatchObject({ state: 'unknown', runId: 'wrun_lost' })
  })
  it('the start was never confirmed, but the run is there and could be called off', async () => {
    h.e.runs.push({ id: 'wrun_x', workflow: wf, args: [], status: 'pending', steps: 0 })
    h.e.startError = () => new WorkflowStartError('wrun_x', 'admission', new Error('timeout'))
    expect((await go()).state).toBe('unavailable')
    expect(h.e.runs[0].status).toBe('cancelled')
  })
})
