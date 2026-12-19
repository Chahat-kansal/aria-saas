// BRAIN-7 — sealed sandbox runtime: switches, limits and paths.
//
// Facts below were read live from vercel.com/docs on 19–20 Dec 2026 (see docs/aria/RUN-BRAIN-7.md
// for every page and its last_updated date). The installed SDK is @vercel/sandbox 2.1.0 — the docs
// describe v5, which removed `runtime` in favour of `image`. This code targets what is INSTALLED.
//
// INERT BY DEFAULT. Nothing here creates a sandbox unless ARIA_SANDBOX=1. Production is unchanged
// until the founder switches it on.

/** The one switch. Anything other than the exact string '1' is OFF. */
export function isSandboxEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return env.ARIA_SANDBOX === '1'
}

/**
 * Pre-baked snapshot to boot from (built by scripts/sandbox-build-image.ts). Unset means the
 * runner boots the bare runtime — fine for the smoke test of plumbing, but the render path will
 * then fail honestly because Chromium is absent.
 */
export function sandboxSnapshotId(env: Record<string, string | undefined> = process.env): string | null {
  const v = (env.ARIA_SANDBOX_SNAPSHOT_ID ?? '').trim()
  return v.startsWith('snap_') ? v : null
}

/**
 * Network policy for every job sandbox. Docs (firewall, last_updated 2026-12-02): "The `deny-all`
 * policy blocks outbound network traffic, including DNS." Outbound is ALLOWED by default, so this
 * value is mandatory and is set at creation, so the sandbox never runs without it.
 */
export const JOB_NETWORK_POLICY = 'deny-all' as const

/** The legacy runtime the installed SDK v2 boots: Amazon Linux 2023, dnf, sudo, /vercel/sandbox. */
export const SANDBOX_RUNTIME = 'node24' as const

// Resource caps. Docs (pricing, last_updated 2026-12-16): 1 or an even number of vCPUs, 2 GB per
// vCPU; Pro max 8 vCPU; default session timeout 5 min.
export const DEFAULT_VCPUS = 2
export const MAX_VCPUS = 4
export const DEFAULT_TIMEOUT_MS = 3 * 60 * 1000
export const MAX_TIMEOUT_MS = 10 * 60 * 1000
export const DEFAULT_COMMAND_TIMEOUT_MS = 90 * 1000
export const MAX_COMMANDS = 8
/** Per-output copy-out cap; the private `reports` bucket's own file_size_limit is 50 MB (read live). */
export const MAX_OUTPUT_BYTES = 25 * 1024 * 1024
export const MAX_OUTPUT_FILES = 40
/** Captured stdout/stderr per command, for the run record. Never business data by design. */
export const MAX_LOG_CHARS = 4000

/** Inside the VM. Writes default to /vercel/sandbox (SDK writeFiles doc comment). */
export const SANDBOX_ROOT = '/vercel/sandbox'
export const JOB_DIR = SANDBOX_ROOT + '/job'
export const JOB_IN_DIR = JOB_DIR + '/in'
export const JOB_OUT_DIR = JOB_DIR + '/out'
/** Where the image recipe installs the toolchain (node_modules, browsers, manifest). */
export const KIT_DIR = SANDBOX_ROOT + '/aria-kit'

export function clampVcpus(n: number | undefined): number {
  const v = Math.floor(Number(n) || DEFAULT_VCPUS)
  if (v <= 1) return 1
  const even = v % 2 === 0 ? v : v - 1
  return Math.min(MAX_VCPUS, Math.max(2, even))
}

export function clampTimeout(ms: number | undefined): number {
  const v = Math.floor(Number(ms) || DEFAULT_TIMEOUT_MS)
  return Math.min(MAX_TIMEOUT_MS, Math.max(30_000, v))
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export function isUuid(v: unknown): v is string {
  return typeof v === 'string' && UUID_RE.test(v)
}

/** A bare file name the job may produce or receive: no slashes, no dot-dot, no hidden files. */
const SAFE_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/
export function isSafeFileName(v: unknown): v is string {
  return typeof v === 'string' && SAFE_NAME_RE.test(v) && !v.includes('..')
}

/** Job kind becomes part of a log key and a tag; keep it boring. */
const KIND_RE = /^[a-z][a-z0-9_-]{0,39}$/
export function isSafeJobKind(v: unknown): v is string {
  return typeof v === 'string' && KIND_RE.test(v)
}
