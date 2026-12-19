import { describe, it, expect } from 'vitest'
import { planRegenerate, visibleTurns, versionPosition, type VersionedTurn } from './answer-versions'

const U = (text: string): VersionedTurn => ({ role: 'user', text })
const A = (text: string, extra: Partial<VersionedTurn> = {}): VersionedTurn => ({ role: 'aria', text, ...extra })

describe('PARITY-2A P3 · planRegenerate — any answer, both kept', () => {
  it('the LAST answer: regenerate branch, question not duplicated, old answer kept as version 1', () => {
    const turns = [U('q1'), A('a1'), U('q2'), A('a2')]
    const p = planRegenerate(turns, 3)!
    expect(p.branch).toEqual({ regenerate: true })
    expect(p.question).toBe('q2')
    expect(p.keep.map(t => t.text)).toEqual(['q1', 'a1'])     // ask() re-adds q2 — once
    expect(p.alts).toEqual([{ answer: A('a2', { streaming: false }), tail: [] }])
  })

  it('an EARLIER answer: edit branch at its question, and what followed it is kept with it', () => {
    const turns = [U('q1'), A('a1'), U('q2'), A('a2')]
    const p = planRegenerate(turns, 1)!
    expect(p.branch).toEqual({ editLiveIndex: 0 })
    expect(p.keep).toEqual([])
    expect(p.alts[0]!.tail.map(t => t.text)).toEqual(['q2', 'a2'])
  })

  it('regenerating twice keeps BOTH earlier versions, oldest first', () => {
    const once = planRegenerate([U('q'), A('one')], 1)!
    const turns = [U('q'), A('two', { alts: once.alts })]
    expect(planRegenerate(turns, 1)!.alts.map(a => a.answer.text)).toEqual(['one', 'two'])
  })

  it('a system note with no question before it cannot be "asked again"', () => {
    expect(planRegenerate([U('q'), A('a'), A('Action cancelled.')], 2)).toBeNull()
    expect(planRegenerate([U('q'), A('…', { streaming: true })], 1)).toBeNull()
  })
})

describe('PARITY-2A P3 · visibleTurns / versionPosition', () => {
  const alts = [{ answer: A('old'), tail: [U('later q'), A('later a')] }]
  const turns = [U('q'), A('new', { alts, showAlt: null }), U('q3'), A('a3')]

  it('the latest version shows everything, nothing read-only', () => {
    expect(visibleTurns(turns).every(d => !d.readOnly)).toBe(true)
    expect(versionPosition(turns[1]!)).toEqual({ pos: 2, n: 2 })
  })

  it('an older version shows ITS answer and ITS branch, read-only, and hides what follows now', () => {
    const shown = [...turns]; shown[1] = { ...turns[1]!, showAlt: 0 }
    const v = visibleTurns(shown)
    expect(v.map(d => d.t.text)).toEqual(['q', 'old', 'later q', 'later a'])
    expect(v.slice(1).every(d => d.readOnly)).toBe(true)
    expect(versionPosition(v[1]!.t)).toEqual({ pos: 1, n: 2 })
  })
})
