import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
// @ts-expect-error — Next ships this without types; it is the very matcher Next uses for middleware paths.
import { pathToRegexp } from 'next/dist/compiled/path-to-regexp'

/** M24 PHASE 0 — the engine is wired into the build the one way that works on this stack, and nothing stands in front of it. */
const read = (p: string) => readFileSync(p, 'utf8')
const cfg = read('next.config.mjs')

describe('M24 — the engine in the build', () => {
  it('the package is pinned to one exact version, the same in both files', () => {
    const v = JSON.parse(read('package.json')).dependencies.workflow
    expect(v).toMatch(/^5\.\d+\.\d+$/)
    expect(JSON.parse(read('package-lock.json')).packages['node_modules/workflow'].version).toBe(v)
  })
  it('it wraps the config inside Sentry’s wrap, with and without Sentry', () => {
    expect(cfg).toMatch(/const workflowConfig = withWorkflow\(nextConfig\)/)
    expect(cfg).toMatch(/export default process\.env\.SENTRY_AUTH_TOKEN\s+\? withSentryConfig\(withDurable, sentryOptions\)\s+: withDurable/)
  })
  it('what it needs kept out of the bundle is named where Next 14 reads it', () => {
    const list = cfg.slice(cfg.indexOf('serverComponentsExternalPackages: ['), cfg.indexOf('serverSourceMaps'))
    for (const p of ['@vercel/oidc', '@vercel/cli-auth', '@napi-rs/keyring']) expect(list).toContain(`'${p}'`)
  })
  it('the route the queue calls carries the browser that prints the reports', () => {
    expect(cfg).toContain("'/.well-known/workflow/v1/flow': ['./node_modules/@sparticuz/chromium/bin/**']")
  })
  it('the middleware does not run on the engine’s routes', () => {
    const src = read('src/middleware.ts')
    const matcher = [...src.slice(src.indexOf('matcher: [')).matchAll(/^\s+'([^']+)'/gm)].map(m => m[1])
    expect(matcher.length).toBeGreaterThan(15)
    const hits = (path: string) => matcher.filter(m => pathToRegexp(m).test(path))
    expect(hits('/dashboard/x')).not.toEqual([])
    expect(hits('/.well-known/workflow/v1/flow')).toEqual([])
  })
  it('what the compiler writes is not kept in git', () => {
    expect(read('.gitignore')).toMatch(/^\/\.swc$/m)
  })
})
