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
