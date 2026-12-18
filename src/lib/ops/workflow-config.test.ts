import { describe, it, expect, beforeAll } from 'vitest'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

// WF-PHASE0 (19 Dec 2026) — docs/aria/RUN-WF-PHASE0.md.
//
// withWorkflow() (Vercel Workflows) now wraps next.config.mjs. RULE 0: it must ADD its loader and
// keep everything the config already did. These tests load the REAL resolved config (the object
// Next receives) and run its webpack function against a blank webpack config, so they prove
// composition by behaviour, not by reading the file's text.

type WebpackLike = {
  resolve: { alias: Record<string, unknown> }
  module: { rules: Array<{ test?: RegExp; loader?: string; type?: string; include?: RegExp }> }
  externals?: unknown
}
type Resolved = {
  webpack: (config: WebpackLike, ctx: { isServer: boolean }) => WebpackLike
  experimental: {
    serverComponentsExternalPackages: string[]
    outputFileTracingIncludes: Record<string, string[]>
    webpackBuildWorker?: boolean
  }
  generateBuildId?: unknown
  headers?: unknown
  redirects?: unknown
}

let cfg: Resolved

beforeAll(async () => {
  delete process.env.SENTRY_AUTH_TOKEN
  const mod = (await import(pathToFileURL(join(process.cwd(), 'next.config.mjs')).href)) as {
    default: (phase: string, ctx: unknown) => Promise<Resolved>
  }
  expect(typeof mod.default).toBe('function') // withWorkflow is actually applied
  cfg = await mod.default('phase-production-server', { defaultConfig: {} })
})

const blank = (): WebpackLike => ({ resolve: { alias: {} }, module: { rules: [] } })

describe('WF-PHASE0 — withWorkflow composes with the existing config', () => {
  it('client webpack: existing aliases + .mjs ESM rule survive, and the workflow loader is added', () => {
    const out = cfg.webpack(blank(), { isServer: false })
    expect(out.resolve.alias['sharp$']).toBe(false)
    expect(out.resolve.alias['onnxruntime-node$']).toBe(false)
    expect(out.module.rules.some((r) => r.type === 'javascript/esm')).toBe(true)
    expect(out.module.rules.some((r) => typeof r.loader === 'string' && r.loader.includes('@workflow'))).toBe(true)
  })

  it('server webpack: the onnxruntime alias survives and the workflow loader is added', () => {
    const out = cfg.webpack(blank(), { isServer: true })
    expect(out.resolve.alias['onnxruntime-node$']).toBe(false)
    expect(out.module.rules.some((r) => typeof r.loader === 'string' && r.loader.includes('@workflow'))).toBe(true)
  })

  it('every pre-existing server external package is kept; the Next 14 copies of the SDK externals are added', () => {
    const ext = cfg.experimental.serverComponentsExternalPackages
    for (const p of ['mongoose', 'remotion', '@remotion/bundler', '@remotion/renderer', '@remotion/vercel',
      '@vercel/sandbox', '@sparticuz/chromium', 'puppeteer-core', 'sharp']) expect(ext).toContain(p)
    for (const p of ['@vercel/oidc', '@vercel/cli-auth', '@napi-rs/keyring']) expect(ext).toContain(p)
  })

  it('existing file-tracing includes are kept and the workflow flow route is added (Next <15 → experimental)', () => {
    const inc = cfg.experimental.outputFileTracingIncludes
    expect(inc['/api/reels/render']).toEqual(['./src/remotion/**/*'])
    expect(inc['/api/aria/deliverable-pdf']).toEqual(['./node_modules/@sparticuz/chromium/bin/**'])
    expect(inc['/.well-known/workflow/v1/flow']?.length).toBeGreaterThan(0)
  })

  it('build id, headers and redirects are still configured', () => {
    expect(typeof cfg.generateBuildId).toBe('function')
    expect(typeof cfg.headers).toBe('function')
    expect(typeof cfg.redirects).toBe('function')
  })
})
