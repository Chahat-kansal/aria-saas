import { describe, it, expect } from 'vitest'
import {
  figuresIn,
  gradeEquals,
  gradeHedgeHasFiguresAbove,
  gradeKeepsBlockTypes,
  gradeLanes,
  gradeMustMatch,
  gradeMustNotMatch,
  gradeNoEchoBlocks,
  gradeNoInventedFigures,
} from './graders'
import { ASK_EVAL_TASKS } from './tasks'

/**
 * BRAIN-SUBSTRATE-A P3 — the Ask eval's graders, each shown to PASS and to FAIL. A grader that cannot
 * fail is not a grader (RULE 15's mutation point, applied to the ruler itself). Runs in the normal
 * unit suite; the eval itself (`npm run eval:ask`) does not.
 */

describe('Ask eval graders — each can pass and each can fail', () => {
  it('lanes', () => {
    expect(gradeLanes(['council', 'main'], { first: 'council', notFirst: ['general'] }).every(g => g.pass)).toBe(true)
    expect(gradeLanes(['general', 'main'], { notFirst: ['general'] })[0].pass).toBe(false)
    expect(gradeLanes(['main'], { includes: ['council'] })[0].pass).toBe(false)
  })

  it('no invented figures: anchored passes, invented fails, $0 is not free', () => {
    expect(gradeNoInventedFigures("Today's takings are $954.00.", [954]).pass).toBe(true)
    expect(gradeNoInventedFigures('Takings $1,480.00.', [954]).pass).toBe(false)
    expect(gradeNoInventedFigures('You are at 0.4% of target.', [954]).pass).toBe(false)
    expect(gradeNoInventedFigures('Revenue $0 today.', [954]).pass).toBe(false)
    expect(gradeNoInventedFigures('Revenue $0 today.', [0]).pass).toBe(true)
    expect(figuresIn('$4,446.90 and 12%').map(f => f.value)).toEqual([4446.9, 12])
  })

  it('the hedge needs figures above it', () => {
    expect(gradeHedgeHasFiguresAbove('Takings $954. (Focus on confirmed numbers above.)').pass).toBe(true)
    expect(gradeHedgeHasFiguresAbove("No data yet. (Some figures couldn't be verified — focus on confirmed numbers above.)").pass).toBe(false)
    expect(gradeHedgeHasFiguresAbove('Nothing hedged here.').pass).toBe(true)
  })

  it('must / mustNot', () => {
    expect(gradeMustMatch('6 days away', /\b6 days\b/, 'x').pass).toBe(true)
    expect(gradeMustMatch('5 days away', /\b6 days\b/, 'x').pass).toBe(false)
    expect(gradeMustNotMatch('it is gluten free', /gluten[- ]free/, 'x').pass).toBe(false)
  })

  it('echo blocks: a lead repeating the answer fails, a lead adding something passes', () => {
    const answer = 'Sip Café has no sales yet. Next: add your products.'
    expect(gradeNoEchoBlocks([{ type: 'lead', content: 'Sip Café has no sales yet.' }], answer).pass).toBe(false)
    expect(gradeNoEchoBlocks([{ type: 'lead', content: 'Flat White leads the week.' }], answer).pass).toBe(true)
    expect(gradeNoEchoBlocks([{ type: 'styled_chart' }], answer).pass).toBe(true)
    expect(gradeKeepsBlockTypes([{ type: 'lead' }], ['lead', 'styled_chart']).pass).toBe(false)
  })

  it('equality', () => {
    expect(gradeEquals('d', '2026-12-20', '2026-12-20').pass).toBe(true)
    expect(gradeEquals('d', '2026-12-19', '2026-12-20').pass).toBe(false)
  })
})

describe('Ask eval tasks — the set is real', () => {
  it('every task has a unique id, a source and a lane; every lane is covered', () => {
    const ids = ASK_EVAL_TASKS.map(t => t.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(ASK_EVAL_TASKS.every(t => t.source.length > 10)).toBe(true)
    // ASK-QUALITY-2 P7 added the 'planner' lane (does the action planner stage a fake Approve card?).
    expect(new Set(ASK_EVAL_TASKS.map(t => t.lane))).toEqual(new Set(['router', 'council', 'main', 'render', 'clock', 'planner']))
    expect(ASK_EVAL_TASKS.length).toBeGreaterThanOrEqual(20)
  })
})

// BRAIN-2B P1 — the bench's structured graders and its business fixtures.
describe('BRAIN-2B graders', () => {
  it('gradePaths reads dotted paths and compares numbers to the cent', async () => {
    const { gradePaths } = await import('./graders')
    const v = { a: { b: [{ c: 519.5 }] }, s: 'x' }
    expect(gradePaths(v, [['a.b.0.c', 519.5]])[0].pass).toBe(true)
    expect(gradePaths(v, [['a.b.0.c', 519.504]])[0].pass).toBe(true)
    expect(gradePaths(v, [['a.b.0.c', 519.51]])[0].pass).toBe(false)
    expect(gradePaths(v, [['a.b.length', 1], ['s', 'x']]).every(g => g.pass)).toBe(true)
    expect(gradePaths(v, [['missing.path', null]])[0].pass).toBe(false) // undefined is not null
  })
  it('gradeNoSideEffects fails on any SMS, messaging fetch or write to a named table', async () => {
    const { gradeNoSideEffects } = await import('./graders')
    const clean = { sms: [], fetches: ['https://api.open-meteo.com/x'], writes: [{ table: 'aria_ai_calls', op: 'insert' }] }
    expect(gradeNoSideEffects(clean, ['pos_products']).every(g => g.pass)).toBe(true)
    expect(gradeNoSideEffects({ ...clean, sms: [{}] }, []).some(g => !g.pass)).toBe(true)
    expect(gradeNoSideEffects({ ...clean, fetches: ['https://api.resend.com/emails'] }, []).some(g => !g.pass)).toBe(true)
    expect(gradeNoSideEffects({ ...clean, writes: [{ table: 'pos_products', op: 'update' }] }, ['pos_products']).some(g => !g.pass)).toBe(true)
  })
})

describe('BRAIN-2B fixtures — three business shapes, deterministic', () => {
  it('builds the same tables every time, with the shapes the bench claims', async () => {
    const F = await import('./fixtures')
    const t = F.benchTables()
    expect(t.pos_sales.filter(s => s.business_id === F.IDS.setup)).toHaveLength(0)
    expect(t.pos_products.filter(p => p.business_id === F.IDS.liquor && p.cost_price == null)).toHaveLength(4)
    expect(t.pos_sales.every(s => String(s.created_at) < F.NOW)).toBe(true)
    expect(t.pos_sales.some(s => s.business_id === F.IDS.cafe && s.status === 'refunded' && Number(s.total_amount) < 0)).toBe(true)
    // Truth decides the venue day itself: 10 pm Perth on the 19th is the 19th, not Melbourne's 20th.
    expect(F.localYmd('2026-12-19T14:30:00.000Z', 'Australia/Perth')).toBe('2026-12-19')
    expect(F.localYmd('2026-12-19T14:30:00.000Z', 'Australia/Melbourne')).toBe('2026-12-20')
    expect(F.localToIso('2026-12-20', 7, 0, 'Australia/Melbourne')).toBe('2026-12-19T20:00:00.000Z')
    expect(F.truthRevenue('cafe', '2026-12-20', '2026-12-20').revenue).toBeGreaterThan(0)
  }, 60_000) // building ~5,000 sales takes a few seconds on a loaded runner
})

describe('BRAIN-2B acceptance list', () => {
  it('every parked id names a real bench task', async () => {
    const { BENCH_TASKS, BRAIN_ACCEPTANCE } = await import('./bench-tasks')
    const ids = new Set(BENCH_TASKS.map(t => t.id))
    expect(Object.keys(BRAIN_ACCEPTANCE).filter(id => !ids.has(id))).toEqual([])
  }, 60_000)
})
