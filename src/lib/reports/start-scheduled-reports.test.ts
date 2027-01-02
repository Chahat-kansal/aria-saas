import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeEngine } from '@/lib/durable/fake-engine'

const h = vi.hoisted(() => ({ e: null as unknown as ReturnType<typeof import('@/lib/durable/fake-engine').fakeEngine>, here: 0 }))
vi.mock('workflow/api', () => ({ start: (...a: [unknown, unknown[], never]) => h.e.api.start(...a), getRun: (id: string) => h.e.api.getRun(id) }))
vi.mock('workflow/runtime', () => ({ getWorld: () => h.e.runtime.getWorld() }))
vi.mock('@/lib/reports/send-scheduled-reports', () => ({ runSendScheduledReports: async () => { h.here++; return { ok: true, sent: 1, total: 1 } } }))
import { startScheduledReports } from './start-scheduled-reports'
import { scheduledReportsWorkflow } from '@/workflows/scheduled-reports'

const AT = new Date('2026-12-26T20:00:05Z')
beforeEach(() => { h.e = fakeEngine(); h.here = 0; vi.stubEnv('ARIA_DURABLE', 'local'); for (const k of ['log', 'warn', 'error'] as const) vi.spyOn(console, k).mockImplementation(() => {}) })
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks() })

describe('M24 — who sends the daily reports', () => {
  it('the engine, once, when the cron is delivered twice in the hour', async () => {
    expect(await startScheduledReports(AT)).toEqual({ ok: true, started: true, duplicate: false, run_id: 'wrun_1' })
    expect(await startScheduledReports(new Date('2026-12-26T20:41:00Z'))).toEqual({ ok: true, started: true, duplicate: true, run_id: 'wrun_1' })
    expect(h.e.runs).toHaveLength(1)
    expect(h.e.runs[0].workflow).toBe(scheduledReportsWorkflow)
    expect(h.here).toBe(0)
  })
  it('this request, exactly as before, when there is no engine', async () => {
    vi.stubEnv('ARIA_DURABLE', 'off')
    expect(await startScheduledReports(AT)).toEqual({ ok: true, sent: 1, total: 1 })
    expect(h.here).toBe(1)
  })
  it('the run does the work through the one implementation', async () => {
    expect(await scheduledReportsWorkflow()).toEqual({ sent: 1, total: 1 })
    expect(h.here).toBe(1)
  })
})
