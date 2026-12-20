import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { readsRawQuery } from './route-input-rule'
import grandfather from './route-query-grandfather.json'

// M21 B6 — WALL 11b. A route may not read its query string without a schema.
//
// Same shape as WALL 11 (route-input-rule.test.ts): a FULL-FILE sweep of every src/app/api/**/route.ts
// on every push, and a grandfather list that CAN ONLY SHRINK:
//   1. a route NOT on the list that reads a raw query string fails     (no new offenders)
//   2. a route ON the list that no longer reads one fails              (migrated => removed)
//   3. the list may not be longer than QUERY_CEILING                   (no quiet additions)
// A migrated route reads `validateQuery(req, Schema)` from @/lib/api/validate and keeps calling
// `searchParams.get('k')` on the `params` it returns.
//
// MUTATION CHECK: add `const { searchParams } = new URL(req.url)` to a route that is not on the list
// (for example src/app/api/customers/route.ts) and "no new route reads a raw query string" goes red.

// Lowered with each migrated batch: 437 (the day the wall went up, M21 batch 6) -> 392 (M21 batch 6, aria) -> 323 (M21 batch 6, pos) -> 200 (M21 batch 6, other directories).
const QUERY_CEILING = 200

const ROOT = path.resolve(__dirname, '../../..')
const API = path.join(ROOT, 'src/app/api')

function walk(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) walk(p, out)
    else if (e.name === 'route.ts') out.push(p)
  }
  return out
}

const routes = walk(API).map(f => path.relative(ROOT, f).split(path.sep).join('/'))
const listed = new Set<string>(grandfather as string[])
const raw = routes.filter(r => readsRawQuery(fs.readFileSync(path.join(ROOT, r), 'utf8')))

describe('readsRawQuery — the predicate', () => {
  it('catches every raw query form the routes use', () => {
    expect(readsRawQuery("const { searchParams } = new URL(req.url)")).toBe(true)
    expect(readsRawQuery("const { searchParams, pathname } = new URL(request.url)")).toBe(true)
    expect(readsRawQuery("const id = new URL(req.url).searchParams.get('id')")).toBe(true)
    expect(readsRawQuery("const id = req.nextUrl.searchParams.get('id')")).toBe(true)
    expect(readsRawQuery("const { searchParams } = req.nextUrl")).toBe(true)
    expect(readsRawQuery("const url = new URL(req.url)\nconst id = url.searchParams.get('id')")).toBe(true)
    expect(readsRawQuery("const u = new URL(_req.url)\nfor (const [k] of u.searchParams) {}")).toBe(true)
  })

  it('does not count an outbound URL being built, a migrated read, or a comment', () => {
    expect(readsRawQuery("const url = new URL('https://x.test')\nurl.searchParams.set('a', '1')")).toBe(false)
    expect(readsRawQuery("const url = new URL(req.url)\nurl.searchParams.set('state', s)\nreturn url.origin")).toBe(false)
    expect(readsRawQuery("const qp = validateQuery(req, Q)\nif ('error' in qp) return qp.error\nconst searchParams = qp.params")).toBe(false)
    expect(readsRawQuery("// const { searchParams } = new URL(req.url)\nconst x = 1")).toBe(false)
  })
})

describe('WALL 11b — no route reads a query string without a schema', () => {
  it('scanned the real route tree (a guard that scanned nothing must not pass)', () => {
    expect(routes.length).toBeGreaterThan(1000)
    expect(raw.length).toBeGreaterThan(0)
  })

  it('no new route reads a raw query string', () => {
    const offenders = raw.filter(r => !listed.has(r))
    expect(offenders, 'read the query with validateQuery() from @/lib/api/validate').toEqual([])
  })

  it('the grandfather list holds no migrated or deleted route (it can only shrink)', () => {
    const rawSet = new Set(raw)
    const stale = [...listed].filter(r => !rawSet.has(r))
    expect(stale, 'remove these from route-query-grandfather.json and lower QUERY_CEILING').toEqual([])
  })

  it('the grandfather list has not grown', () => {
    expect(listed.size).toBeLessThanOrEqual(QUERY_CEILING)
  })
})
