// BRAIN-7 — what a sandbox run cost, estimated honestly (RULE 11 spirit; GROUNDING-TEETH).
//
// Rates read live 19 Dec 2026 from vercel.com/docs/sandbox/pricing (last_updated 2026-12-16), Pro,
// default region iad1. They are a dated external fact, not a constant of nature — re-read before
// relying on them.
//   Active CPU            $0.128 per hour (summed across vCPUs; I/O wait does not count)
//   Provisioned memory    $0.0212 per GB-hour, 2 GB per vCPU, billed in 1-minute minimum increments
//   Creations             $0.60 per 1M
// Pro usage is charged against the team's $20/month credit first. Hobby gets 5 CPU-hours and
// 420 GB-hours included, then creation pauses.

export const SANDBOX_PRICING = {
  readOn: '2026-12-19',
  source: 'https://vercel.com/docs/sandbox/pricing',
  region: 'iad1',
  activeCpuUsdPerHour: 0.128,
  memoryUsdPerGbHour: 0.0212,
  creationUsd: 0.6 / 1_000_000,
  gbPerVcpu: 2,
} as const

export interface SandboxCostInput {
  vcpus: number
  /** Wall-clock time the VM was provisioned (create → stop). */
  wallMs: number
  /** Active CPU the platform reported at stop. Undefined = not reported. */
  activeCpuMs?: number | null
}

export interface SandboxCostEstimate {
  usd: number
  /** Upper bound in whole cents, for aria_ai_calls.cost_usd_cents (an integer column). */
  centsCeil: number
  /** False when the platform did not report active CPU and the 100%-busy upper bound was used. */
  cpuMeasured: boolean
  breakdown: { cpuUsd: number; memoryUsd: number; creationUsd: number }
}

/**
 * Estimate one run. When active CPU is unreported the CPU term uses the worst case (every vCPU busy
 * for the whole wall time), so the figure is an UPPER bound and says so — never a guess dressed as
 * a measurement, and never zero.
 */
export function estimateSandboxCost(input: SandboxCostInput): SandboxCostEstimate {
  const vcpus = Math.max(1, Number(input.vcpus) || 1)
  const wallMs = Math.max(0, Number(input.wallMs) || 0)
  const measured = typeof input.activeCpuMs === 'number' && Number.isFinite(input.activeCpuMs) && input.activeCpuMs >= 0
  const cpuMs = measured ? (input.activeCpuMs as number) : vcpus * wallMs
  const cpuUsd = (cpuMs / 3_600_000) * SANDBOX_PRICING.activeCpuUsdPerHour
  // Memory is billed in 1-minute minimum increments.
  const billedMinutes = Math.max(1, Math.ceil(wallMs / 60_000))
  const memoryUsd = vcpus * SANDBOX_PRICING.gbPerVcpu * (billedMinutes / 60) * SANDBOX_PRICING.memoryUsdPerGbHour
  const creationUsd = SANDBOX_PRICING.creationUsd
  const usd = cpuUsd + memoryUsd + creationUsd
  return {
    usd,
    centsCeil: Math.max(1, Math.ceil(usd * 100)),
    cpuMeasured: measured,
    breakdown: { cpuUsd, memoryUsd, creationUsd },
  }
}
