import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { readsRawForm } from './route-input-rule'
import grandfather from './route-form-grandfather.json'

// M21 B6 — WALL 11c. A route may not read a multipart body without a schema.
//
// Same shape as WALL 11 / 11b: a full-file sweep of every src/app/api/**/route.ts on every push, and a
// grandfather list that CAN ONLY SHRINK (no new offenders · no migrated route left listed · no growth).
// A migrated route reads validateForm() / parseForm() from @/lib/api/validate and keeps calling
// `form.get('k')` on the `form` they return.
//
// MUTATION CHECK: put `const form = await req.formData()` back into src/app/api/upload/route.ts and
// "no new route reads a raw multipart body" goes red.

// 29 routes read req.formData() on 21 Dec 2026; 24 moved the same day (M21 batch 6). Lowered with each batch.
const FORM_CEILING = 5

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
const raw = routes.filter(r => readsRawForm(fs.readFileSync(path.join(ROOT, r), 'utf8')))

describe('readsRawForm — the predicate', () => {
  it('catches a direct multipart read under every name the routes use', () => {
    expect(readsRawForm('const form = await req.formData()')).toBe(true)
    expect(readsRawForm('const fd = await request.formData().catch(() => null)')).toBe(true)
    expect(readsRawForm('try { form = await req.formData() } catch {}')).toBe(true)
  })

  it('does not count the helpers or a comment', () => {
    expect(readsRawForm('const fp = await validateForm(req, RouteForm)')).toBe(false)
    expect(readsRawForm('const fp = await parseForm(req, RouteForm)')).toBe(false)
    expect(readsRawForm('// const form = await req.formData()\nconst x = 1')).toBe(false)
  })
})

describe('WALL 11c — no route reads a multipart body without a schema', () => {
  it('scanned the real route tree', () => {
    expect(routes.length).toBeGreaterThan(1000)
  })

  it('no new route reads a raw multipart body', () => {
    const offenders = raw.filter(r => !listed.has(r))
    expect(offenders, 'read the form with validateForm()/parseForm() from @/lib/api/validate').toEqual([])
  })

  it('the grandfather list holds no migrated or deleted route (it can only shrink)', () => {
    const rawSet = new Set(raw)
    const stale = [...listed].filter(r => !rawSet.has(r))
    expect(stale, 'remove these from route-form-grandfather.json and lower FORM_CEILING').toEqual([])
  })

  it('the grandfather list has not grown', () => {
    expect(listed.size).toBeLessThanOrEqual(FORM_CEILING)
  })
})
