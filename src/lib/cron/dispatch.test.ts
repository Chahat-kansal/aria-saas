import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeEngine, type FakeRun } from '@/lib/durable/fake-engine'

/** M24 — one hour's jobs run once, by the engine or by the dispatcher. The jobs here are pretend ones wearing the names of real ones. */
const h = vi.hoisted(() => ({
  e: null as unknown as ReturnType<typeof import('@/lib/durable/fake-engine').fakeEngine>, did: [] as string[], auth: [] as Array<string | null>,
  jobs: {} as Record<string, () => Promise<Response>>,
}))
vi.mock('workflow/api', () => ({ start: (...a: [unknown, unknown[], never]) => h.e.api.start(...a), getRun: (id: string) => h.e.api.getRun(id) }))
vi.mock('workflow/runtime', () => ({ getWorld: () => h.e.runtime.getWorld() }))
vi.mock('./job-loaders', () => ({ JOB_LOADERS: new Proxy({}, { get: (_t, name: string) => h.jobs[name] && (async () => ({ GET: h.jobs[name] })) }) }))
import { NextRequest } from 'next/server'
import { CRON_WORKFLOW, runDispatcher, type CronJob } from './dispatch'
import { cronDispatchWorkflow } from '@/workflows/cron-dispatch'

const job = (name: string, more: Partial<CronJob> = {}): CronJob => {
  const fn = async (req: NextRequest) => { h.did.push(name); h.auth.push(req.headers.get('authorization')); return Response.json({ ok: true }) }
  h.jobs[name] = fn as never
  return { name, fn, ...more }
}
const call = () => new Request('https://x/api/cron/dispatch/h09', { headers: { authorization: 'Bearer s' } })
const engineRuns = () => { h.e.deliver = (r: FakeRun) => { h.e.begin(r); void cronDispatchWorkflow(...r.args as [string, string, string[]]) } }
const settle = () => new Promise(r => setTimeout(r, 15))

beforeEach(() => {
  h.e = fakeEngine(); h.did = []; h.auth = []; h.jobs = {}
  vi.useFakeTimers({ now: new Date('2026-12-26T09:00:12Z'), toFake: ['Date'] })
  vi.stubEnv('CRON_SECRET', 's'); vi.stubEnv('ARIA_DURABLE', 'local')
  for (const k of ['log', 'warn', 'error'] as const) vi.spyOn(console, k).mockImplementation(() => {})
})
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); vi.restoreAllMocks() })
const jobs = () => [job('trial-warnings'), job('timed-prices'), job('weekly-report', { gate: () => false })]

describe('M24 — the same hour started twice', () => {
  it('Vercel delivers the cron twice: every job runs once', async () => {
    engineRuns(); const list = jobs()
    const [a, b] = await Promise.all([runDispatcher(call(), 'h09', list), runDispatcher(call(), 'h09', list)].map(async r => (await r).json()))
    await settle()
    expect([a.engine, b.engine].sort()).toEqual(['duplicate', 'started'])
    expect(a.run_id).toBe(b.run_id)
    expect(h.did).toEqual(['trial-warnings', 'timed-prices'])
    expect(h.auth).toEqual(['Bearer s', 'Bearer s'])
  })
  it('the next hour is another run, and so is another dispatcher', async () => {
    const list = jobs()
    await runDispatcher(call(), 'h09', list); await runDispatcher(call(), 'h10', list)
    vi.setSystemTime(new Date('2026-12-26T10:00:12Z')); await runDispatcher(call(), 'h09', list)
    expect([...h.e.tokens.keys()]).toEqual(['cron:h09:2026-12-26T09', 'cron:h10:2026-12-26T09', 'cron:h09:2026-12-26T10'])
  })
  it('the secret is not handed to the engine, and a job not due today is not either', async () => {
    await runDispatcher(call(), 'h09', jobs())
    expect(h.e.runs[0]).toMatchObject({ workflow: CRON_WORKFLOW, args: ['h09', '2026-12-26T09:00:12.000Z', ['trial-warnings', 'timed-prices']] })
  })
  it('without the secret nothing is started', async () => {
    expect((await runDispatcher(new Request('https://x'), 'h09', jobs())).status).toBe(401)
    expect(h.e.runs).toHaveLength(0)
  })
})

describe('M24 — without the engine', () => {
  it('the dispatcher runs them itself, as before', async () => {
    vi.stubEnv('ARIA_DURABLE', 'off')
    const list = [job('trial-warnings', { fn: async () => { throw new Error('boom') } }), job('timed-prices'), job('weekly-report', { gate: () => false })]
    const r = await (await runDispatcher(call(), 'h09', list)).json()
    expect(r.ran).toEqual([
      { job: 'trial-warnings', ok: false, error: 'boom', ms: expect.any(Number) }, { job: 'timed-prices', ok: true, status: 200, ms: expect.any(Number) }, { job: 'weekly-report', skipped: 'not scheduled today' },
    ])
    expect(h.did).toEqual(['timed-prices'])
  })
  it('we cannot tell whether the engine has them: only the harmless ones run here, and the rest are named in the log', async () => {
    h.e.deliver = () => { h.e.readError = () => new Error('down') }
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    let t = Date.now(); vi.spyOn(Date, 'now').mockImplementation(() => (t += 5_000))
    await runDispatcher(call(), 'h09', [job('trial-warnings'), job('rfm-daily')])
    expect(h.did).toEqual(['rfm-daily'])
    expect(err.mock.calls.flat().join()).toMatch(/NOT RUN HERE, look for wrun_1 in Vercel → Workflows: trial-warnings/)
  })
})

describe('M24 — inside the run', () => {
  const AT = '2026-12-26T09:00:12.000Z'
  it('one job going wrong does not stop the next, and it is on the record', async () => {
    job('trial-warnings'); h.jobs['trial-warnings'] = async () => { throw new Error('boom') }; job('timed-prices')
    const { ran } = await cronDispatchWorkflow('h09', AT, ['trial-warnings', 'no-such-job', 'timed-prices'])
    expect(ran.map(r => [r.job, r.ok, r.error])).toEqual([['trial-warnings', false, 'boom'], ['no-such-job', false, 'no such job: no-such-job'], ['timed-prices', true, undefined]])
  })
  it('a job that may be tried again asks for it on a failure answer; one that may not keeps the answer as it is', async () => {
    for (const j of ['rfm-daily', 'trial-warnings']) { job(j); h.jobs[j] = async () => new Response('', { status: 500 }) }
    const { ran } = await cronDispatchWorkflow('h09', AT, ['rfm-daily', 'trial-warnings'])
    expect(ran[0]).toEqual({ job: 'rfm-daily', ok: false, error: 'rfm-daily answered 500' })
    expect(ran[1]).toMatchObject({ job: 'trial-warnings', ok: false, status: 500 })
  })
  it('a job is not started when the next hour’s copy is nearly due', async () => {
    job('proactive-tick'); vi.setSystemTime(new Date('2026-12-26T09:46:00Z'))
    expect((await cronDispatchWorkflow('h09', AT, ['proactive-tick'])).ran[0].skipped).toMatch(/too late/)
    expect(h.did).toEqual([])
  })
})
