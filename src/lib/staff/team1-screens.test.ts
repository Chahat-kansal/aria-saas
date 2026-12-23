import { readdirSync, readFileSync, existsSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * TEAM-1 P2/P3 — the screens' own rules.
 * MUTATION CHECKS (each red): rank by cost before "free"; drop the person check in documents/file; approve sheets the check did not call clean;
 * point a staff-app call at a route that is not there; put the reason chips back inside a <label>.
 */
const h = vi.hoisted(() => ({ bid: null as string | null, me: null as null | { staff_member_id: string }, doc: { id: 'd', business_id: 'b1', staff_id: 's1' }, updates: [] as unknown[], sheets: [] as Array<Record<string, unknown>> }))
const chain = (result: () => unknown, onIn?: (ids: string[]) => void): unknown => new Proxy({}, { get: (_t, k) => k === 'then' ? (ok: (v: unknown) => unknown) => Promise.resolve(result()).then(ok) : k === 'maybeSingle' ? async () => result() : (...a: unknown[]) => { if (k === 'in') onIn?.(a[1] as string[]); return chain(result, onIn) } })
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: () => chain(() => ({ data: h.doc, error: null }), ids => h.updates.push(ids)), storage: { from: () => ({ createSignedUrl: async (p: string) => ({ data: { signedUrl: 'https://files.test/' + p }, error: null }) }) } } }))
vi.mock('@/lib/supabase-server', () => ({ createServerSupabaseClient: () => ({ auth: { getUser: async () => ({ data: { user: { id: 'u' } } }) } }) }))
vi.mock('@/lib/auth/get-bid', () => ({ getBid: async () => h.bid }))
vi.mock('@/lib/staff/portal', () => ({ resolvePortalIdentity: async () => h.me }))
vi.mock('@/lib/staff/timesheet-check-load', () => ({ loadCheckedDays: async () => ({ sheets: h.sheets }) }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, f: unknown) => f }))

import { rankCandidates, type Candidate } from './cover'
import { publishedWords } from './published-words'
beforeEach(() => { h.bid = null; h.me = null; h.updates = [] })
const call = async (path: string, method: string, url: string, body?: unknown) => ((await import(path)) as Record<string, (r: Request) => Promise<Response>>)[method](new Request(url, { method, ...(body ? { body: JSON.stringify(body) } : {}) }))

describe('filling a gap', () => {
  const p = (id: string, m: Partial<Candidate>): Candidate => ({ id, name: id, first: id, mobile: null, busy: null, cost_cents: 20000, hours_week: 10, has_skill: null, over_38: false, ...m })
  it('free first, then skill, then not over 38 h, then price; an unknown price never looks cheapest', () => {
    expect(rankCandidates([p('busyCheap', { busy: 'on leave', cost_cents: 1 }), p('unknown', { cost_cents: null }), p('over', { over_38: true, cost_cents: 1 }), p('noSkill', { has_skill: false, cost_cents: 1 }), p('dear', { cost_cents: 30000 }), p('cheap', { cost_cents: 15000 })]).map(c => c.id))
      .toEqual(['cheap', 'dear', 'unknown', 'over', 'noSkill', 'busyCheap'])
  })
})

describe('what publishing did', () => {
  it('says who was told, who could not be reached and who lost a shift', () => {
    expect(publishedWords({ notified: 1, unchanged: 3, unreached: ['Ben'], removed: [{ name: 'Cat', day: 'Sat, 26 Dec' }] })).toBe('Published. 1 person told, 3 had no changes. Could not reach Ben: add a mobile or email. Tell Cat (Sat, 26 Dec): their shift is gone and only the app says so.')
    expect(publishedWords({ notified: 0 })).toBe('Published. 0 people told.')
  })
})

describe('a certificate photo', () => {
  const open = () => call('@/app/api/staff/documents/file/route', 'GET', 'http://x/api/staff/documents/file?id=d')
  it('opens for the owner and for the person, and for nobody else', async () => {
    h.bid = 'b1'; expect((await open()).status).toBe(307)
    h.bid = null; h.me = { staff_member_id: 's1' }; expect((await open()).headers.get('location')).toContain('staff-docs/b1/s1/d')
    h.me = { staff_member_id: 'someone-else' }; expect((await open()).status).toBe(404)
    h.bid = 'another-business'; expect((await open()).status).toBe(404)
  })
})

describe('approving the clean ones together', () => {
  it('takes only sheets that are clean now, whatever the page asked for', async () => {
    h.bid = 'b1'; h.sheets = [{ id: 'ok', clean: true, approved: false }, { id: 'late', clean: false, approved: false }, { id: 'done', clean: true, approved: true }]
    await call('@/app/api/staff/timesheets/review/route', 'POST', 'http://x', { week_start: '2026-12-21', ids: ['ok', 'late', 'done', 'other-business'] })
    expect(h.updates).toEqual([['ok']])
  })
})

describe('the staff app screens', () => {
  const SRC = join(__dirname, '..', '..')
  const walk = (d: string): string[] => readdirSync(d).flatMap(f => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : [p] })
  const files = [...walk(join(SRC, 'components/staff-app')), ...walk(join(SRC, 'app/staff/portal'))].filter(f => f.endsWith('.tsx')).map(f => readFileSync(f, 'utf8'))
  it('every save goes to a route that exists and answers that method', () => {
    const calls = files.flatMap(t => [...t.matchAll(/\bsend\('(\/api\/[^']+)', '(\w+)'/g)].map(m => [m[1], m[2]]))
    expect(calls.length).toBeGreaterThan(6)
    for (const [url, method] of calls) {
      const file = join(SRC, 'app', url, 'route.ts')
      expect(existsSync(file), url).toBe(true)
      expect(readFileSync(file, 'utf8'), url + ' ' + method).toMatch(new RegExp(`export const ${method}\\b`))
    }
  })
  it('no button sits inside a <label>: it would lose its own name to a screen reader', () => {
    for (const t of files) for (const m of t.matchAll(/<Label\b[\s\S]*?<\/Label>/g)) expect(m[0]).not.toMatch(/<button|<BreakPicker/)
  })
  // TEAM-2 changed what this asserts, on purpose. It was "never asks for a location or a camera" while neither existed. The owner may now
  // switch on a location check and a photo at the clock (both OFF by default; the person agrees to a notice once). What must still hold:
  // nothing ever WATCHES a location or opens a live camera, only the clock card asks at all, and there only behind the switch and the agreement.
  it('never watches a location or opens a live camera; only the clock card asks, behind the owner\'s switch and the person\'s agreement', () => {
    for (const t of files) expect(t).not.toMatch(/watchPosition|getUserMedia/)
    const asking = files.filter(t => /geolocation|capture=/.test(t))
    expect(asking).toHaveLength(1)
    const clock = asking[0]
    expect(clock).toContain("const on = checks.agreed && (checks.location || checks.photo)")
    expect(clock).toContain('const where = on && checks.location ? await whereNow() : undefined')
    expect(clock).toContain("if (checks.photo && checks.agreed && (action === 'in' || action === 'out') && cam.current)")
    expect(clock).toContain("const NO_CHECKS: Checks = { location: false, photo: false, agreed: true, notice: null }")
    // One read at the tap, never a cached position from earlier.
    expect(clock).toMatch(/getCurrentPosition\([\s\S]*maximumAge: 0/)
  })
})
