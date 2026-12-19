import { describe, it, expect, vi } from 'vitest'
import { bootstrapScript, verifyScript, buildSandboxImage, FONT_URLS, type BuildHandle } from './image-recipe'

// BRAIN-7 PHASE 2 — the recipe. A test cannot prove dnf has these packages (that needs a real VM,
// see scripts/sandbox-build-image.ts); it pins what the recipe promises and that a failed
// bootstrap can never produce a snapshot.

function fake(exit: Record<string, number>, stdout: Record<string, string>) {
  const calls = { create: [] as Record<string, unknown>[], snap: 0, stop: 0, cmds: [] as string[] }
  const h: BuildHandle = {
    mkDir: async () => {},
    writeFiles: async () => {},
    runCommand: async (p) => {
      const s = String(p.args?.[0]).split('/').pop() as string
      calls.cmds.push(s)
      return { exitCode: exit[s] ?? 0, stdout: async () => stdout[s] ?? '', stderr: async () => '' }
    },
    readFileToBuffer: async () => null,
    stop: async () => { calls.stop++ },
    snapshot: async () => { calls.snap++; return { snapshotId: 'snap_new' } },
  }
  return { calls, createSandbox: vi.fn(async (p: Record<string, unknown>) => { calls.create.push(p); return h }) }
}

describe('bootstrap / verify scripts', () => {
  it('bakes every tool the artifact engine needs', () => {
    const s = bootstrapScript()
    for (const needle of ['chrome-headless-shell', 'pptxgenjs', 'docx', 'exceljs', 'echarts', 'typst', 'pandas', 'matplotlib', 'fc-cache', 'set -euo pipefail', 'BOOTSTRAP_OK']) {
      expect(s).toContain(needle)
    }
    for (const f of Object.keys(FONT_URLS)) expect(s).toContain(f)
  })
  it('verify fails loudly on missing chrome libs, fonts and imports', () => {
    const v = verifyScript()
    // Mutation M3 (drop the ldd call) first FAILED TO FAIL against a looser needle; pinned exactly now.
    for (const needle of [`ldd "$CHROME" | grep 'not found'`, 'fc-list', 'Fraunces', 'Noto Sans', 'renderToSVGString', 'import pandas', 'VERIFY_OK']) {
      expect(v).toContain(needle)
    }
  })
})

describe('buildSandboxImage', () => {
  it('snapshots (never-expiring) only after both scripts print their OK marker', async () => {
    const f = fake({}, { 'bootstrap.sh': '...BOOTSTRAP_OK', 'verify.sh': 'VERIFY_OK' })
    const r = await buildSandboxImage({ createSandbox: f.createSandbox })
    expect(r).toMatchObject({ ok: true, snapshotId: 'snap_new' })
    expect(f.calls.snap).toBe(1)
    expect(f.calls.create[0]).toMatchObject({ persistent: false, runtime: 'node24', env: {} })
  })
  it('a failed bootstrap never snapshots and always stops', async () => {
    const f = fake({ 'bootstrap.sh': 1 }, {})
    const r = await buildSandboxImage({ createSandbox: f.createSandbox })
    expect(r.ok).toBe(false); expect(f.calls.snap).toBe(0); expect(f.calls.stop).toBe(1)
    expect(f.calls.cmds).toEqual(['bootstrap.sh'])
  })
  it('exit 0 without the marker is still a failure (verify printed nothing)', async () => {
    const f = fake({}, { 'bootstrap.sh': 'BOOTSTRAP_OK', 'verify.sh': 'chrome: 131' })
    const r = await buildSandboxImage({ createSandbox: f.createSandbox })
    expect(r.ok).toBe(false); expect(f.calls.snap).toBe(0); expect(f.calls.stop).toBe(1)
  })
})
