import { describe, it, expect, vi } from 'vitest'
import { runSandboxJob, validateJob, policyIsDenyAll, type SandboxHandle, type SandboxJob, type SandboxLogRow } from './runner'
import { estimateSandboxCost } from './cost'
import { clampVcpus, clampTimeout, isSafeFileName } from './config'

// BRAIN-7 PHASE 1 — the runner, with the SDK faked. These tests pin the four properties that make
// the sandbox "sealed": deny-all at creation, no persistence, no secrets in, guaranteed teardown —
// plus "inert unless switched on" and "every run is logged".

const BID = 'ff5055a0-c351-4ada-817a-1804961035f3'
const ON = { ARIA_SANDBOX: '1' }

function fakeSandbox(opts: {
  exitCodes?: number[]; files?: Record<string, Buffer>; policy?: unknown; stopThrows?: boolean; runThrows?: boolean
} = {}) {
  const calls = { create: [] as Record<string, unknown>[], writes: [] as { path: string; mode?: number }[], cmds: [] as Record<string, unknown>[], stops: 0 }
  let i = 0
  const handle: SandboxHandle = {
    name: 'sbx_test',
    networkPolicy: opts.policy,
    mkDir: async () => {},
    writeFiles: async (files) => { for (const f of files) calls.writes.push({ path: f.path, mode: f.mode }) },
    runCommand: async (p) => {
      calls.cmds.push(p as Record<string, unknown>)
      if (opts.runThrows) throw new Error('boom')
      const code = opts.exitCodes?.[i++] ?? 0
      return { exitCode: code, stdout: async () => 'out', stderr: async () => (code ? 'bad' : '') }
    },
    readFileToBuffer: async ({ path }) => {
      const name = path.split('/').pop() as string
      return opts.files?.[name] ?? null
    },
    stop: async () => {
      calls.stops++
      if (opts.stopThrows) throw new Error('stop exploded')
      return { activeCpuDurationMs: 1200 }
    },
  }
  const createSandbox = vi.fn(async (params: Record<string, unknown>) => { calls.create.push(params); return handle })
  return { calls, createSandbox }
}

function job(over: Partial<SandboxJob> = {}): SandboxJob {
  return {
    businessId: BID, kind: 'render',
    files: [{ name: 'ledger.json', content: '{}' }],
    commands: [{ cmd: 'node', args: ['-v'] }],
    outputs: ['a.pdf'],
    ...over,
  }
}

describe('runSandboxJob — inert by default', () => {
  it('does nothing and never creates a VM when ARIA_SANDBOX is not exactly "1"', async () => {
    for (const env of [{}, { ARIA_SANDBOX: '0' }, { ARIA_SANDBOX: 'true' }, { ARIA_SANDBOX: ' 1' }]) {
      const f = fakeSandbox()
      const log = vi.fn(async () => true)
      const r = await runSandboxJob(job(), { env, createSandbox: f.createSandbox, log })
      expect(r.status).toBe('disabled')
      expect(f.createSandbox).not.toHaveBeenCalled()
      expect(log).not.toHaveBeenCalled()
    }
  })
})

describe('runSandboxJob — sealed creation', () => {
  it('creates with deny-all, non-persistent, empty env, capped resources', async () => {
    const f = fakeSandbox({ files: { 'a.pdf': Buffer.from('%PDF-1.7') } })
    const r = await runSandboxJob(job({ vcpus: 64, timeoutMs: 99 * 60_000 }), { env: ON, createSandbox: f.createSandbox, log: async () => true })
    expect(r.status).toBe('ok')
    const p = f.calls.create[0]
    expect(p.networkPolicy).toBe('deny-all')
    expect(p.persistent).toBe(false)
    expect(p.env).toEqual({})
    expect(p.resources).toEqual({ vcpus: 4 })
    expect(p.timeout).toBe(10 * 60 * 1000)
    expect(p.runtime).toBe('node24')
    expect(p.source).toBeUndefined()
  })

  it('boots from the pre-baked snapshot when one is configured', async () => {
    const f = fakeSandbox({ files: { 'a.pdf': Buffer.from('x') } })
    await runSandboxJob(job(), { env: { ...ON, ARIA_SANDBOX_SNAPSHOT_ID: 'snap_abc' }, createSandbox: f.createSandbox, log: async () => true })
    expect(f.calls.create[0].source).toEqual({ type: 'snapshot', snapshotId: 'snap_abc' })
    expect(f.calls.create[0].runtime).toBeUndefined()
  })

  it('aborts before writing any input if the VM reports a non-deny-all policy', async () => {
    const f = fakeSandbox({ policy: 'allow-all' })
    const r = await runSandboxJob(job(), { env: ON, createSandbox: f.createSandbox, log: async () => true })
    expect(r.status).toBe('failed')
    expect(f.calls.writes).toHaveLength(0)
    expect(f.calls.stops).toBe(1)
  })

  it('inputs are written read-only under job/in', async () => {
    const f = fakeSandbox({ files: { 'a.pdf': Buffer.from('x') } })
    await runSandboxJob(job(), { env: ON, createSandbox: f.createSandbox, log: async () => true })
    expect(f.calls.writes).toEqual([{ path: '/vercel/sandbox/job/in/ledger.json', mode: 0o444 }])
  })

  it('refuses to pass a secret-looking env var into a command', async () => {
    const f = fakeSandbox()
    const r = await runSandboxJob(job({ commands: [{ cmd: 'node', env: { SUPABASE_SERVICE_ROLE_KEY: 'x' } }] }), { env: ON, createSandbox: f.createSandbox, log: async () => true })
    expect(r.status).toBe('failed')
    expect(r.error).toMatch(/Refusing to pass env var/)
    expect(f.calls.cmds).toHaveLength(0)
  })
})

describe('runSandboxJob — guaranteed teardown', () => {
  it('stops on success', async () => {
    const f = fakeSandbox({ files: { 'a.pdf': Buffer.from('x') } })
    const r = await runSandboxJob(job(), { env: ON, createSandbox: f.createSandbox, log: async () => true })
    expect(f.calls.stops).toBe(1); expect(r.stopped).toBe(true); expect(r.created).toBe(true)
  })
  it('stops when a command exits non-zero, and later commands do not run', async () => {
    const f = fakeSandbox({ exitCodes: [2, 0] })
    const r = await runSandboxJob(job({ commands: [{ cmd: 'a' }, { cmd: 'b' }] }), { env: ON, createSandbox: f.createSandbox, log: async () => true })
    expect(r.status).toBe('failed'); expect(f.calls.cmds).toHaveLength(1); expect(f.calls.stops).toBe(1)
  })
  it('stops when the SDK throws mid-job', async () => {
    const f = fakeSandbox({ runThrows: true })
    const r = await runSandboxJob(job(), { env: ON, createSandbox: f.createSandbox, log: async () => true })
    expect(r.status).toBe('failed'); expect(r.error).toBe('boom'); expect(f.calls.stops).toBe(1)
  })
  it('a failed stop is reported, never hidden as success', async () => {
    const f = fakeSandbox({ files: { 'a.pdf': Buffer.from('x') }, stopThrows: true })
    const r = await runSandboxJob(job(), { env: ON, createSandbox: f.createSandbox, log: async () => true })
    expect(r.status).toBe('failed'); expect(r.stopped).toBe(false); expect(r.error).toMatch(/stop failed/)
  })
  it('missing outputs are reported, not invented', async () => {
    const f = fakeSandbox({})
    const r = await runSandboxJob(job(), { env: ON, createSandbox: f.createSandbox, log: async () => true })
    expect(r.status).toBe('failed'); expect(r.missingOutputs).toEqual(['a.pdf']); expect(r.outputs).toHaveLength(0)
  })
})

describe('runSandboxJob — every run logged with a cost', () => {
  it('logs success with an upper-bound cents figure and the measured CPU flag', async () => {
    const f = fakeSandbox({ files: { 'a.pdf': Buffer.from('x') } })
    const rows: SandboxLogRow[] = []
    let t = 0
    await runSandboxJob(job(), { env: ON, createSandbox: f.createSandbox, log: async (r) => { rows.push(r); return true }, now: () => (t += 1000) })
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ agent_key: 'sandbox:render', provider: 'other', role: 'document', model_id: 'vercel-sandbox', success: true, business_id: BID })
    expect(rows[0].cost_usd_cents).toBeGreaterThanOrEqual(1)
    expect(rows[0].response_summary).toContain('"cpuMeasured":true')
  })
  it('logs a create failure with cost unknown (null), not zero', async () => {
    const rows: SandboxLogRow[] = []
    const r = await runSandboxJob(job(), { env: ON, createSandbox: async () => { throw new Error('402 quota') }, log: async (x) => { rows.push(x); return true } })
    expect(r.status).toBe('failed')
    expect(rows[0].success).toBe(false)
    expect(rows[0].cost_usd_cents).toBeNull()
    expect(r.created).toBe(false); expect(r.stopped).toBe(false)
  })
  it('rejects unsafe jobs without creating a VM', async () => {
    const f = fakeSandbox()
    for (const bad of [job({ businessId: 'nope' }), job({ outputs: ['../etc/passwd'] }), job({ files: [{ name: '.env', content: '' }] }), job({ kind: 'Bad Kind' }), job({ commands: [] })]) {
      const r = await runSandboxJob(bad, { env: ON, createSandbox: f.createSandbox, log: async () => true })
      expect(r.status).toBe('rejected')
    }
    expect(f.createSandbox).not.toHaveBeenCalled()
  })
})

describe('helpers', () => {
  it('policyIsDenyAll reads both string and object readback forms', () => {
    expect(policyIsDenyAll('deny-all')).toBe(true)
    expect(policyIsDenyAll({ mode: 'deny-all' })).toBe(true)
    expect(policyIsDenyAll('allow-all')).toBe(false)
    expect(policyIsDenyAll(undefined)).toBeUndefined()
  })
  it('validateJob accepts a sane job', () => { expect(validateJob(job())).toBeNull() })
  it('clamps', () => {
    expect(clampVcpus(3)).toBe(2); expect(clampVcpus(1)).toBe(1); expect(clampVcpus(undefined)).toBe(2); expect(clampVcpus(100)).toBe(4)
    expect(clampTimeout(1)).toBe(30_000)
    expect(isSafeFileName('page.pdf')).toBe(true); expect(isSafeFileName('a/b')).toBe(false); expect(isSafeFileName('..x')).toBe(false)
  })
  it('cost: Vercel docs example — 5 min, 2 vCPU, 10% util ≈ $0.0092', () => {
    const c = estimateSandboxCost({ vcpus: 2, wallMs: 5 * 60_000, activeCpuMs: 2 * 5 * 60_000 * 0.1 })
    expect(c.usd).toBeGreaterThan(0.0090); expect(c.usd).toBeLessThan(0.0094)
    expect(c.cpuMeasured).toBe(true)
  })
  it('cost: unreported CPU uses the 100%-busy upper bound', () => {
    const c = estimateSandboxCost({ vcpus: 2, wallMs: 60_000, activeCpuMs: null })
    expect(c.cpuMeasured).toBe(false)
    expect(c.breakdown.cpuUsd).toBeCloseTo((2 * 60_000 / 3_600_000) * 0.128, 8)
  })
})
