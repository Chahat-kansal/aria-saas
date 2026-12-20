import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { readsRawBody, stripComments } from './route-input-rule'
import grandfather from './route-input-grandfather.json'

// M21 ZOD-BOUNDARY — WALL 11. A route may not read a request body without a schema.
//
// This is a FULL-FILE sweep of every src/app/api/**/route.ts, run on every push (the pre-push
// hook runs the unit suite). A diff scan would miss a reintroduced line; this cannot.
//
// THE GRANDFATHER LIST CAN ONLY SHRINK. route-input-grandfather.json names the routes that read
// a raw body on the day the wall went up (698 of 1,212, 18 Dec 2026). Three things hold it down:
//   1. a route NOT on the list that reads a raw body fails the sweep        (no new offenders)
//   2. a route ON the list that no longer reads a raw body fails the sweep  (migrated => removed)
//   3. the list may not be longer than GRANDFATHER_CEILING                  (no quiet additions)
// When a batch is migrated: remove its routes from the JSON and lower the ceiling to the new length.
//
// MUTATION CHECK: add `const body = await req.json()` to any route that is not on the list
// (for example src/app/api/customers/route.ts) and "no new route reads a raw body" goes red.

// Lowered with each migrated batch: 698 (the day the wall went up) -> 685 (M21 phase 3) -> 591 (M21 batch 2) -> 458 (M21 batch 3) -> 451 (LIVE-REPAIR-3) -> 393 (M21 batch 4) -> 391 (LIVE-REPAIR-4) -> 257 (M21 batch 5, pos) -> 248 (LIVE-REPAIR-5) -> 221 (M21 batch 6, community) -> 206 (M21 batch 6, inventory) -> 188 (M21 batch 6, public/bookings/owner/staff/misc) -> 178 (M21 batch 6, integrations).
const GRANDFATHER_CEILING = 178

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
const raw = routes.filter(r => readsRawBody(fs.readFileSync(path.join(ROOT, r), 'utf8')))

describe('readsRawBody — the predicate', () => {
  it('catches a direct body read under every name the routes use', () => {
    expect(readsRawBody('const body = await req.json()')).toBe(true)
    expect(readsRawBody('const body = await request.json()')).toBe(true)
    expect(readsRawBody('const body = await _req.json().catch(() => ({}))')).toBe(true)
    expect(readsRawBody('const body = await req.clone().json()')).toBe(true)
  })

  it('does not mistake a fetch response, a JSON reply or the helper for a body read', () => {
    expect(readsRawBody('const data = await res.json()')).toBe(false)
    expect(readsRawBody('const data = await tokenRes.json()')).toBe(false)
    expect(readsRawBody('return NextResponse.json({ ok: true })')).toBe(false)
    expect(readsRawBody('const parsed = await validateBody(req, Body)')).toBe(false)
  })

  it('ignores a read that is only in a comment', () => {
    expect(readsRawBody('// const body = await req.json()\nconst x = 1')).toBe(false)
    expect(readsRawBody('/* await req.json() */ const x = 1')).toBe(false)
    expect(stripComments('a\n  // b\nc')).toBe('a\nc')
  })
})

describe('WALL 11 — no route reads a request body without a schema', () => {
  it('scanned the real route tree (a guard that scanned nothing must not pass)', () => {
    expect(routes.length).toBeGreaterThan(1000)
  })

  it('no new route reads a raw body', () => {
    const offenders = raw.filter(r => !listed.has(r))
    expect(offenders, 'read the body with validateBody()/validateOptionalBody() from @/lib/api/validate').toEqual([])
  })

  it('the grandfather list holds no migrated or deleted route (it can only shrink)', () => {
    const rawSet = new Set(raw)
    const stale = [...listed].filter(r => !rawSet.has(r))
    expect(stale, 'remove these from route-input-grandfather.json and lower GRANDFATHER_CEILING').toEqual([])
  })

  it('the grandfather list has not grown', () => {
    expect(listed.size).toBeLessThanOrEqual(GRANDFATHER_CEILING)
  })
})
