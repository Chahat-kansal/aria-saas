import { describe, it, expect, vi, beforeEach } from 'vitest'
import { makeTestDb, type TestDb } from '@/lib/aria/proactive/test-db'
import { ageNote, freshness, needsCheck, pickFor, related, sameMemory, toCheck, weightOf } from './fade'

// M35 — memories lose weight, get asked about, and link. Nothing is deleted without the owner.
const h = vi.hoisted(() => ({ db: null as unknown as TestDb }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => h.db.from(t) } }))
vi.mock('@/lib/auth/cron', () => ({ verifyCronAuth: () => null }))
const NOW = Date.parse('2027-01-02T00:00:00Z'), ago = (d: number) => new Date(NOW - d * 86_400_000).toISOString()
const m = (id: string, content: string, x: object = {}) => ({ id, kind: 'fact', content, topic: null, importance: 6, created_at: ago(10), source_type: 'conversation', owner_edited_at: null, last_referenced_at: null, reference_count: 0, ...x })

describe('fading', () => {
  it('halves with age, never reaches nothing, and starts again when the owner says it is true', () => {
    expect(freshness(m('a', 'x', { created_at: ago(365) }), NOW)).toBeCloseTo(0.5)
    expect(freshness(m('a', 'x', { created_at: ago(9000) }), NOW)).toBe(0.2)
    expect(freshness(m('a', 'x', { created_at: ago(900), owner_edited_at: ago(0) }), NOW)).toBe(1)
  })
  it('use slows it; being sent along without use does not', () => {
    const old = { created_at: ago(400), last_referenced_at: ago(1) }
    expect(freshness(m('a', 'x', { ...old, reference_count: 3 }), NOW)).toBeGreaterThan(0.95)
    expect(freshness(m('a', 'x', old), NOW)).toBeLessThan(0.5)
  })
  it('a rule the owner set and a pattern the nightly job checks do not fade and are not asked about', () => {
    for (const kind of ['house_rule', 'pattern']) { const r = m('a', 'x', { kind, created_at: ago(3000) }); expect(freshness(r, NOW)).toBe(1); expect(needsCheck(r, NOW)).toBe(false) }
  })
  it('asks about three at most, the most important first; an answer takes it off the list', () => {
    const all = [1, 2, 3, 4].map(i => m('m' + i, 'x', { importance: i, created_at: ago(500) }))
    expect(toCheck(all, NOW).map(x => x.id)).toEqual(['m4', 'm3', 'm2'])
    expect(toCheck([{ ...all[0], owner_edited_at: ago(1) }], NOW)).toEqual([])
    expect(ageNote(all[0], NOW)).toBe(' (not checked since August 2025)'); expect(ageNote(m('n', 'x'), NOW)).toBe('')
  })
})

describe('links and recall', () => {
  const rows = [m('milk', 'Fonterra delivers milk on Mondays'), m('late', 'Fonterra was late twice in winter', { importance: 2, created_at: ago(700) }), ...Array.from({ length: 20 }, (_, i) => m('x' + i, 'Note number ' + i + ' regarding rent', { importance: 7 }))]
  it('two about one supplier link; the rest do not link to them', () => { expect(related(rows).milk).toEqual(['late']) })
  it('a question brings the match, then what is linked to it, even when that one is old and small', () => {
    const r = pickFor(rows, 'When do we get our milk?', 5, NOW)
    expect(r.picked.map(x => x.id)).toContain('milk'); expect(r.picked.map(x => x.id)).toContain('late')
    expect(r.picked).toHaveLength(5); expect(r.about.map(x => x.id)).toEqual(['milk'])
  })
  it('an old one yields to a fresh one of the same importance', () => { expect(weightOf(rows[1], NOW)).toBeLessThan(weightOf(m('n', 'x', { importance: 2 }), NOW)) })
})

describe('the clean-up job', () => {
  beforeEach(() => { h.db = makeTestDb({ cron_logs: [], aria_outcomes: [], aria_business_memory: [] }) })
  it('deletes nothing, however old and small; a twin is kept as replaced, and the owner’s words win', async () => {
    const row = (id: string, content: string, x: object = {}) => ({ ...m(id, content, x), business_id: 'b1', is_active: true, deleted_at: null, superseded_by: null })
    h.db.tables.aria_business_memory = [row('old', 'Small thing', { importance: 1, created_at: ago(900) }), row('a', 'The margin target is 20%', { importance: 9 }), row('b', 'margin target is 20%', { importance: 5, source_type: 'manual' }), row('c', 'The margin target is 30%')]
    const { GET } = await import('@/app/api/cron/memory-consolidate/route')
    expect(await (await GET(new Request('http://x'))).json()).toMatchObject({ ok: true, expired: 0, deleted: 0, merged: 1, errors: 0 })
    const by = Object.fromEntries(h.db.tables.aria_business_memory.map(r => [r.id, r]))
    expect(h.db.tables.aria_business_memory.every(r => r.deleted_at === null)).toBe(true)
    expect(by.old.is_active).toBe(true); expect(by.c.is_active).toBe(true); expect(by.b.is_active).toBe(true)
    expect(by.a).toMatchObject({ is_active: false, superseded_by: 'b' })
  })
  it('one word can change everything, so those are not twins', () => {
    const s = (a: string, b: string) => sameMemory(m('1', a), m('2', b))
    expect(s('We open on Mondays', 'We do not open on Mondays')).toBe(false); expect(s('Tuesday is the busiest day', 'Thursday is the busiest day')).toBe(false); expect(s('We add 1.5 hours', 'We add 5.1 hours')).toBe(false); expect(s('We open at 7', 'we open at 7.')).toBe(true)
  })
})
