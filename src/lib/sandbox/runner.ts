// BRAIN-7 PHASE 1 — the sealed sandbox runner.
//
// One Vercel Sandbox per business per job. Network deny-all FROM CREATION (DNS included). No
// secrets in its env. No database credentials. Inputs go in as files; outputs come back as bytes;
// the server — never the sandbox — decides where they are stored. The VM is ALWAYS stopped, on
// success, failure, timeout or throw, and every run is logged with a cost estimate.
//
// INERT unless ARIA_SANDBOX=1 (see config.ts). Disabled → returns { status: 'disabled' } and
// never imports the SDK.
//
// Coded against the INSTALLED @vercel/sandbox 2.1.0 (Sandbox.create({ runtime, resources,
// timeout, networkPolicy, persistent, source, tags, env }), runCommand({ cmd, args, cwd, env,
// timeoutMs }), writeFiles, mkDir, readFileToBuffer, stop()). Docs read 19–20 Dec 2026 describe
// v5; differences are recorded in docs/aria/RUN-BRAIN-7.md.

import { randomUUID } from 'node:crypto'
import {
  JOB_DIR, JOB_IN_DIR, JOB_NETWORK_POLICY, JOB_OUT_DIR, MAX_COMMANDS, MAX_LOG_CHARS,
  MAX_OUTPUT_BYTES, MAX_OUTPUT_FILES, SANDBOX_RUNTIME, DEFAULT_COMMAND_TIMEOUT_MS,
  clampTimeout, clampVcpus, isSafeFileName, isSafeJobKind, isSandboxEnabled, isUuid,
  sandboxSnapshotId,
} from './config'
import { estimateSandboxCost, type SandboxCostEstimate } from './cost'

// ── The slice of the SDK we use, structurally typed so tests can fake it ─────────────────────────

export interface SandboxCommandResult {
  exitCode: number
  stdout(): Promise<string>
  stderr(): Promise<string>
}

export interface SandboxHandle {
  name?: string
  networkPolicy?: unknown
  mkDir(path: string): Promise<void>
  writeFiles(files: { path: string; content: string | Uint8Array; mode?: number }[]): Promise<void>
  runCommand(params: {
    cmd: string; args?: string[]; cwd?: string; env?: Record<string, string>; sudo?: boolean; timeoutMs?: number
  }): Promise<SandboxCommandResult>
  readFileToBuffer(file: { path: string }): Promise<Buffer | null>
  stop(): Promise<unknown>
}

export type CreateSandboxFn = (params: Record<string, unknown>) => Promise<SandboxHandle>

/** The real SDK, imported lazily so a disabled runtime never loads it. */
export const defaultCreateSandbox: CreateSandboxFn = async (params) => {
  const mod = await import('@vercel/sandbox')
  // The SDK's create() takes a union param type; ours is the subset documented above.
  return (await mod.Sandbox.create(params as never)) as unknown as SandboxHandle
}

// ── Job description ───────────────────────────────────────────────────────────────────────────────

export interface SandboxInputFile {
  /** Bare file name; lands at /vercel/sandbox/job/in/<name> (or job/<name> when atJobRoot). */
  name: string
  content: string | Uint8Array
  /** Default 0o444 — inputs are read-only to the job. */
  mode?: number
  /** Scripts the server wrote (e.g. render.cjs) go at job root, beside in/ and out/. */
  atJobRoot?: boolean
}

export interface SandboxCommand {
  cmd: string
  args?: string[]
  env?: Record<string, string>
  timeoutMs?: number
}

export interface SandboxJob {
  businessId: string
  /** e.g. 'render' — becomes the log key `sandbox:<kind>`. */
  kind: string
  files: SandboxInputFile[]
  commands: SandboxCommand[]
  /** Bare names expected in /vercel/sandbox/job/out. Missing ones are reported, not invented. */
  outputs: string[]
  vcpus?: number
  timeoutMs?: number
}

export interface SandboxOutputFile {
  name: string
  bytes: Buffer
}

export interface SandboxCommandRecord {
  cmd: string
  exitCode: number | null
  stdout: string
  stderr: string
  ms: number
}

export type SandboxRunStatus = 'ok' | 'failed' | 'disabled' | 'rejected'

export interface SandboxRunResult {
  runId: string
  status: SandboxRunStatus
  error?: string
  outputs: SandboxOutputFile[]
  missingOutputs: string[]
  commands: SandboxCommandRecord[]
  /** A VM was actually created (false when create itself failed — nothing to stop, cost unknown). */
  created: boolean
  stopped: boolean
  wallMs: number
  cost: SandboxCostEstimate | null
}

export interface SandboxLogRow {
  business_id: string | null
  agent_key: string
  role: 'document'
  provider: 'other'
  model_id: string
  latency_ms: number
  cost_usd_cents: number | null
  success: boolean
  error_message: string | null
  request_summary: string
  response_summary: string
}

export interface SandboxRunnerDeps {
  createSandbox?: CreateSandboxFn
  /** Defaults to logAICallSafe (aria_ai_calls). Injected in tests. */
  log?: (row: SandboxLogRow) => Promise<boolean>
  env?: Record<string, string | undefined>
  now?: () => number
}

/** Env keys that must never be handed to the VM, whatever a caller passes. */
const SECRETISH = /(KEY|TOKEN|SECRET|PASSWORD|PASS|CREDENTIAL|SUPABASE|DATABASE|DB_URL|OIDC|AUTH|COOKIE|STRIPE|ANTHROPIC|OPENAI|GEMINI)/i

function clip(s: string): string {
  return s.length > MAX_LOG_CHARS ? s.slice(0, MAX_LOG_CHARS) + '…[truncated]' : s
}

function cleanEnv(env: Record<string, string> | undefined): Record<string, string> | undefined {
  if (!env) return undefined
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(env)) {
    if (SECRETISH.test(k)) throw new Error('Refusing to pass env var ' + k + ' into the sandbox')
    out[k] = String(v)
  }
  return out
}

/** Readback of the policy, when the SDK reports one. Undefined = not reported (cannot check). */
export function policyIsDenyAll(policy: unknown): boolean | undefined {
  if (policy === undefined || policy === null) return undefined
  if (policy === 'deny-all') return true
  if (typeof policy === 'object' && (policy as { mode?: unknown }).mode === 'deny-all') return true
  return false
}

export function validateJob(job: SandboxJob): string | null {
  if (!isUuid(job.businessId)) return 'businessId must be a uuid'
  if (!isSafeJobKind(job.kind)) return 'kind must match ^[a-z][a-z0-9_-]{0,39}$'
  if (!Array.isArray(job.commands) || job.commands.length === 0) return 'at least one command is required'
  if (job.commands.length > MAX_COMMANDS) return 'too many commands (max ' + MAX_COMMANDS + ')'
  if (!Array.isArray(job.outputs) || job.outputs.length > MAX_OUTPUT_FILES) return 'outputs must be a list of at most ' + MAX_OUTPUT_FILES
  for (const f of job.files ?? []) if (!isSafeFileName(f.name)) return 'unsafe input file name: ' + String(f.name)
  for (const o of job.outputs) if (!isSafeFileName(o)) return 'unsafe output file name: ' + String(o)
  for (const c of job.commands) if (typeof c.cmd !== 'string' || !c.cmd) return 'command must be a non-empty string'
  return null
}

async function defaultLog(row: SandboxLogRow): Promise<boolean> {
  const { logAICallSafe } = await import('@/lib/aria/log-ai-call')
  return logAICallSafe(row)
}

/**
 * Run one sealed job. Never throws for job failures — returns status 'failed' with the reason and
 * whatever it learned. Throws only if the caller's own log function throws (it should not).
 */
export async function runSandboxJob(job: SandboxJob, deps: SandboxRunnerDeps = {}): Promise<SandboxRunResult> {
  const env = deps.env ?? process.env
  const now = deps.now ?? Date.now
  const runId = randomUUID()
  const base: SandboxRunResult = {
    runId, status: 'disabled', outputs: [], missingOutputs: [], commands: [], created: false, stopped: false, wallMs: 0, cost: null,
  }

  if (!isSandboxEnabled(env)) return base

  const invalid = validateJob(job)
  if (invalid) return { ...base, status: 'rejected', error: invalid }

  const createSandbox = deps.createSandbox ?? defaultCreateSandbox
  const log = deps.log ?? defaultLog
  const vcpus = clampVcpus(job.vcpus)
  const timeout = clampTimeout(job.timeoutMs)
  const snapshotId = sandboxSnapshotId(env)

  const params: Record<string, unknown> = {
    // Mandatory: outbound is allowed by default. Set AT CREATION so the job never runs without it.
    networkPolicy: JOB_NETWORK_POLICY,
    // v2 default is persistent (auto-snapshot on stop). A job VM must leave nothing behind.
    persistent: false,
    resources: { vcpus },
    timeout,
    // No secrets, no DB credentials — the VM gets an empty base environment.
    env: {},
    tags: { aria: 'brain-7', kind: job.kind, business: job.businessId },
  }
  if (snapshotId) params.source = { type: 'snapshot', snapshotId }
  else params.runtime = SANDBOX_RUNTIME

  const started = now()
  const result: SandboxRunResult = { ...base, status: 'failed' }
  let sandbox: SandboxHandle | null = null
  let stopInfo: unknown = null
  const deadline = started + timeout

  try {
    sandbox = await createSandbox(params)
    result.created = true

    const deny = policyIsDenyAll(sandbox.networkPolicy)
    if (deny === false) throw new Error('Sandbox reported a network policy other than deny-all; aborting before any input is written')

    await sandbox.mkDir(JOB_DIR)
    await sandbox.mkDir(JOB_IN_DIR)
    await sandbox.mkDir(JOB_OUT_DIR)
    if (job.files.length) {
      await sandbox.writeFiles(job.files.map((f) => ({
        path: (f.atJobRoot ? JOB_DIR : JOB_IN_DIR) + '/' + f.name,
        content: f.content,
        mode: f.mode ?? 0o444,
      })))
    }

    for (const c of job.commands) {
      const remaining = deadline - now()
      if (remaining <= 1000) throw new Error('Job ran out of time before command: ' + c.cmd)
      const t0 = now()
      const res = await sandbox.runCommand({
        cmd: c.cmd,
        args: c.args ?? [],
        cwd: JOB_DIR,
        env: cleanEnv(c.env),
        timeoutMs: Math.min(c.timeoutMs ?? DEFAULT_COMMAND_TIMEOUT_MS, remaining - 500),
      })
      const [out, err] = await Promise.all([res.stdout().catch(() => ''), res.stderr().catch(() => '')])
      result.commands.push({ cmd: c.cmd, exitCode: res.exitCode, stdout: clip(out), stderr: clip(err), ms: now() - t0 })
      if (res.exitCode !== 0) throw new Error('Command failed (' + c.cmd + ', exit ' + res.exitCode + ')')
    }

    for (const name of job.outputs) {
      const buf = await sandbox.readFileToBuffer({ path: JOB_OUT_DIR + '/' + name })
      if (!buf) { result.missingOutputs.push(name); continue }
      if (buf.length > MAX_OUTPUT_BYTES) throw new Error('Output ' + name + ' exceeds ' + MAX_OUTPUT_BYTES + ' bytes')
      result.outputs.push({ name, bytes: Buffer.from(buf) })
    }

    result.status = result.missingOutputs.length ? 'failed' : 'ok'
    if (result.missingOutputs.length) result.error = 'Missing outputs: ' + result.missingOutputs.join(', ')
  } catch (e) {
    result.status = 'failed'
    result.error = (e as Error).message
  } finally {
    // GUARANTEED TEARDOWN. stop() is documented as safe to call more than once.
    if (sandbox) {
      try {
        stopInfo = await sandbox.stop()
        result.stopped = true
      } catch (e) {
        result.stopped = false
        result.error = (result.error ? result.error + '; ' : '') + 'stop failed: ' + (e as Error).message
        if (result.status === 'ok') result.status = 'failed'
      }
    }
  }

  result.wallMs = now() - started
  if (sandbox) {
    const activeCpuMs = (stopInfo && typeof stopInfo === 'object')
      ? (stopInfo as { activeCpuDurationMs?: unknown }).activeCpuDurationMs
      : undefined
    result.cost = estimateSandboxCost({
      vcpus,
      wallMs: result.wallMs,
      activeCpuMs: typeof activeCpuMs === 'number' ? activeCpuMs : null,
    })
  }

  // EVERY run is logged — including ones that failed to create a VM (cost unknown → null).
  await log({
    business_id: job.businessId,
    agent_key: 'sandbox:' + job.kind,
    role: 'document',
    provider: 'other',
    model_id: 'vercel-sandbox',
    latency_ms: result.wallMs,
    cost_usd_cents: result.cost ? result.cost.centsCeil : null,
    success: result.status === 'ok',
    error_message: result.error ?? null,
    request_summary: clip(JSON.stringify({
      runId, kind: job.kind, vcpus, timeoutMs: timeout, snapshot: snapshotId ?? SANDBOX_RUNTIME,
      network: JOB_NETWORK_POLICY, inputs: job.files.map((f) => f.name), commands: job.commands.map((c) => c.cmd),
    })),
    response_summary: clip(JSON.stringify({
      status: result.status, created: result.created, stopped: result.stopped, outputs: result.outputs.map((o) => ({ name: o.name, bytes: o.bytes.length })),
      missing: result.missingOutputs,
      cost: result.cost
        ? { usdEstimate: Number(result.cost.usd.toFixed(6)), centsIsUpperBound: true, cpuMeasured: result.cost.cpuMeasured }
        : 'unknown',
    })),
  }).catch(() => false)

  return result
}
