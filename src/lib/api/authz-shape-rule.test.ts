import { describe, it, expect } from 'vitest'
import fs from 'fs'
import path from 'path'
import {
  findAuthzShapeViolations, findBareBusinessOAuthState, findOAuthStateSinks,
} from './authz-shape-rule'

// FIX-SECURITY-LEFTOVERS-1 P7 — rails for the OAuth-state and caller-supplied-business_id bug classes
// (predicates and their limits: src/lib/api/authz-shape-rule.ts). Fixtures prove each predicate can
// go red; the tree scans prove the real routes are clean and that the scan actually saw something.
//
// MUTATION CHECKS (recorded in docs/aria/RUN-FIX-SECURITY-LEFTOVERS-1.md P7): put a bare business id
// back as a real route's OAuth state, or delete a real route's ownership check next to one of the
// three shapes → the matching tree test goes red.

const ROOT = process.cwd()
const API = path.join(ROOT, 'src', 'app', 'api')
function walk(d: string): string[] {
  return fs.readdirSync(d, { withFileTypes: true }).flatMap(e =>
    e.isDirectory() ? walk(path.join(d, e.name)) : e.name === 'route.ts' ? [path.join(d, e.name)] : [])
}
const ROUTES = walk(API).map(f => ({ rel: path.relative(ROOT, f).split(path.sep).join('/'), src: fs.readFileSync(f, 'utf8') }))

// Each entry is a handler that carries a shape with no recognised guard AND is safe for a reason the
// rail cannot see. The list can only shrink: a stale entry fails the last test below.
const SHAPE_ALLOW: Record<string, string> = {
  'src/app/api/recipes/ingredients/route.ts':
    'POST: `business_id ?? recipe.business_id` after verifyRecipeOwner(); RLS recipe_ingredients_owner ' +
    '(ALL, qual = owned business, with_check null → qual) rejects a foreign business_id on insert — ' +
    'verified live 20 Dec 2026. A same-owner mismatch is possible; binding it to recipe.business_id ' +
    'changes the route response and the route has no in-repo consumer → parked, see run log P7.',
}

describe('rail 1 — OAuth state is never a bare business id', () => {
  const oauth = (body: string) => `const redirect_uri = 'https://x/cb'\n${body}`
  it('flags a bare business id as state, in every sink form', () => {
    expect(findBareBusinessOAuthState(oauth(`url.searchParams.set('state', business_id)`))).toHaveLength(1)
    expect(findBareBusinessOAuthState(oauth(`const p = new URLSearchParams({\n  state: biz.id,\n})`))).toHaveLength(1)
    expect(findBareBusinessOAuthState(oauth(`const state = businessId\nconst p = new URLSearchParams({\n  state,\n})`))).toHaveLength(1)
    expect(findBareBusinessOAuthState(oauth('const u = base + `&state=${bid}`'))).toHaveLength(1)
    expect(findBareBusinessOAuthState(oauth(`const u = base + '&state=' + encodeURIComponent(business_id)`))).toHaveLength(1)
  })
  it('flags a business id salted only with the clock (the P6 shape)', () => {
    expect(findBareBusinessOAuthState(oauth('const state = `${bid}:${Date.now()}`\nupsert({\n  auth_state_token: state,\n})'))).toHaveLength(1)
  })
  it('accepts a signed, issued or random state', () => {
    expect(findBareBusinessOAuthState(oauth(`url.searchParams.set('state', signOAuthState(biz.id as string, user.id, 'meta'))`))).toEqual([])
    expect(findBareBusinessOAuthState(oauth(`const state = await issueOAuthState(business_id, KEY)\nurl.searchParams.set('state', state)`))).toEqual([])
    expect(findBareBusinessOAuthState(oauth("const state = `${bid}:${randomBytes(24).toString('hex')}`\nx({\n  auth_state_token: state,\n})"))).toEqual([])
  })
  it('ignores `state:` in a file that builds no OAuth URL, and commented-out code', () => {
    expect(findBareBusinessOAuthState(`return { state: business_id }`)).toEqual([])
    expect(findBareBusinessOAuthState(oauth(`// url.searchParams.set('state', business_id)`))).toEqual([])
  })

  it('scanned the real initiators (a guard that scanned nothing must not pass)', () => {
    const sinks = ROUTES.flatMap(r => findOAuthStateSinks(r.src).map(s => r.rel))
    // 11 initiators mint a state today (social ×4, integrations/connect, xero ×2, slack, square,
    // shopify, kounta, lightspeed-x); some have more than one sink.
    expect(new Set(sinks).size).toBeGreaterThanOrEqual(10)
  })
  it('no route under src/app/api builds an OAuth state from a bare business id', () => {
    const bad = ROUTES.flatMap(r => findBareBusinessOAuthState(r.src).map(s => `${r.rel}:${s.line}  ${s.expr.trim()}`))
    expect(bad).toEqual([])
  })
})

describe('rail 2 — caller-supplied business_id shapes carry an ownership check', () => {
  const handler = (body: string) => `async function _GET(req: Request) {\n${body}\n}\nexport const GET = withErrorCapture('x', _GET)`
  it('flags each shape when the handler has no guard', () => {
    expect(findAuthzShapeViolations(handler(`const bid = searchParams.get('business_id') ?? await getBid(supabase, user.id)`)).map(v => v.shape)).toEqual(['supplied_or_getbid'])
    expect(findAuthzShapeViolations(handler(`const business_id = body.business_id ?? await getBid(supabase, user.id)`)).map(v => v.shape)).toEqual(['supplied_or_getbid'])
    expect(findAuthzShapeViolations(handler(`await db.from('businesses').select('id').eq(business_id ? 'id' : 'user_id', business_id ?? user.id)`)).map(v => v.shape)).toEqual(['id_or_user_id_ternary'])
    expect(findAuthzShapeViolations(handler(`insert({ business_id: business_id ?? rec.business_id })`)).map(v => v.shape)).toEqual(['supplied_or_record_bid'])
  })
  it('accepts each shape when the same handler checks ownership', () => {
    const guard = `if (requestedBid && !(await userCanUseBusiness(user.id, requestedBid))) return nf()`
    expect(findAuthzShapeViolations(handler(`${guard}\nconst bid = requestedBid ?? await getBid(supabase, user.id)`))).toEqual([])
    expect(findAuthzShapeViolations(handler(`${guard}\n.eq(business_id ? 'id' : 'user_id', business_id ?? user.id)`))).toEqual([])
  })
  it("a guard in ANOTHER handler does not count", () => {
    const src = `async function _POST(req) {\n  await userCanUseBusiness(user.id, b)\n}\nasync function _GET(req) {\n  const bid = requestedBid ?? await getBid(s, u)\n}`
    expect(findAuthzShapeViolations(src)).toHaveLength(1)
  })
  it('ignores a commented-out shape', () => {
    expect(findAuthzShapeViolations(handler(`// const bid = body.business_id ?? await getBid(s, u)`))).toEqual([])
  })

  it('scanned the real routes and found the shapes (a guard that scanned nothing must not pass)', () => {
    const shaped = ROUTES.filter(r => /\?\?\s*(await\s+)?getBid\(|\?\s*'id'\s*:\s*'user_id'/.test(r.src))
    expect(shaped.length).toBeGreaterThanOrEqual(10)
  })
  it('no route under src/app/api carries one of the three shapes without an ownership check', () => {
    const bad = ROUTES.filter(r => !(r.rel in SHAPE_ALLOW))
      .flatMap(r => findAuthzShapeViolations(r.src).map(v => `${r.rel}:${v.line}  ${v.shape}`))
    expect(bad).toEqual([])
  })
  it('the allowlist holds no stale entry (it can only shrink)', () => {
    for (const rel of Object.keys(SHAPE_ALLOW)) {
      const r = ROUTES.find(x => x.rel === rel)
      expect(r, `${rel} no longer exists — remove it from SHAPE_ALLOW`).toBeDefined()
      expect(findAuthzShapeViolations(r!.src).length, `${rel} no longer matches — remove it from SHAPE_ALLOW`).toBeGreaterThan(0)
    }
  })
})
