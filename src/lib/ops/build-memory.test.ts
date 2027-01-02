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
  // next.config.mjs exports a function since M24 (the workflow engine wraps it), and Sentry's wrap of
  // that when SENTRY_AUTH_TOKEN is present. Pin the path without Sentry so this reads the same anywhere,
  // and ask as the running server does: only a build phase compiles the workflows.
  delete process.env.SENTRY_AUTH_TOKEN
  const mod = (await import(pathToFileURL(join(process.cwd(), 'next.config.mjs')).href)) as {
    default: (phase: string, ctx: object) => Promise<NextConfigShape>
  }
  cfg = await mod.default('phase-production-server', {})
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

describe('BUILD-MEM-3 — a build does not pack webpack\'s cache to disk, dev still does', () => {
  const run = (dev: boolean) => (cfg as unknown as { webpack: (c: object, o: object) => { cache: { type: string } } })
    .webpack({ cache: { type: 'filesystem' }, resolve: { alias: {} }, module: { rules: [] } }, { dev, isServer: true }).cache.type
  it('build: memory, dev: filesystem', () => { expect(run(false)).toBe('memory'); expect(run(true)).toBe('filesystem') })
})
