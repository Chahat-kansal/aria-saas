import { describe, it, expect, beforeAll } from 'vitest'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

// BUILD-MEM-1 (17 Dec 2026) — docs/aria/RUN-BUILD-MEM-1.md.
//
// A cold `next build` (no build cache) was OOM-killed on Vercel's 16 GB machine in the
// "Linting and checking validity of types" stage. Measured in an 8 GB workspace at a 3 GB heap
// ceiling: the MAIN process was still holding the webpack compile's memory (2,411–4,768 MB)
// while the lint and type-check workers ran beside it. With `experimental.webpackBuildWorker`
// the compile runs in a worker that exits first, and main sat at 113 MB in the same stage.
//
// Next 14 only turns that worker on by itself when the config has NO custom `webpack` function
// (next/dist/build/index.js: `webpackBuildWorker || webpackBuildWorker === undefined &&
// !config.webpack`). This config has one, so the flag has to be explicit — and nothing fails
// loudly if it is dropped: warm-cache builds keep passing and the next cold build dies.
//
// ⚠ These tests load the REAL exported config object, not the file's text. A commented-out
// line, or the key under the wrong parent, passes a grep and changes nothing.

type NextConfigShape = {
  webpack?: unknown
  experimental?: { webpackBuildWorker?: boolean }
  typescript?: { ignoreBuildErrors?: boolean }
  eslint?: { ignoreDuringBuilds?: boolean }
}

let cfg: NextConfigShape

beforeAll(async () => {
  // next.config.mjs exports the plain object when SENTRY_AUTH_TOKEN is absent and the
  // Sentry-wrapped one when it is present. Pin the plain path so this reads the same anywhere.
  delete process.env.SENTRY_AUTH_TOKEN
  const mod = (await import(pathToFileURL(join(process.cwd(), 'next.config.mjs')).href)) as {
    default: NextConfigShape | ((phase: string, ctx: unknown) => Promise<NextConfigShape>)
  }
  // WF-PHASE0 (19 Dec 2026) — CHANGED, not removed: next.config.mjs is now wrapped by
  // withWorkflow(), which exports an async config FUNCTION, as Next allows. Next calls it with the
  // build phase and uses what it returns, so that returned object is what these tests must read.
  // Reading the function itself would see no `webpack`/`typescript` keys and go red falsely.
  // 'phase-production-server' resolves the config without starting the workflow route builder.
  cfg =
    typeof mod.default === 'function'
      ? await mod.default('phase-production-server', { defaultConfig: {} })
      : mod.default
})

describe('BUILD-MEM-1 — the build fits in memory without a gate being switched off', () => {
  it('the webpack compile runs in a build worker (the predicate Next 14.2 itself applies)', () => {
    const flag = cfg.experimental?.webpackBuildWorker
    const useBuildWorker = flag || (flag === undefined && !cfg.webpack)
    expect(useBuildWorker).toBe(true)
  })

  it('the custom webpack function is still there — which is WHY the flag must be explicit', () => {
    // If this ever goes false the flag above becomes optional, not wrong. Recorded so the next
    // reader knows the first test is not decoration while this one holds.
    expect(typeof cfg.webpack).toBe('function')
    expect(cfg.experimental?.webpackBuildWorker).toBe(true)
  })

  it('`next build` still type-checks and lints — the memory was not bought by skipping them', () => {
    // Setting either of these to true also makes the OOM disappear, by removing the stage that
    // ran out of memory. That is a gate removed, not a build fixed.
    expect(cfg.typescript?.ignoreBuildErrors).toBe(false)
    expect(cfg.eslint?.ignoreDuringBuilds).toBe(false)
  })
})
