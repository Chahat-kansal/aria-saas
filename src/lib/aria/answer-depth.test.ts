import { describe, it, expect } from 'vitest'
import { parseAnswerDepth, modelForDepth, thinkingForDepth } from './answer-depth'
import { buildAskRequest } from './attach-accept'

describe('PARITY-2A P5 · Quick / Think it through — the main loop', () => {
  it('Quick (and any client that sends nothing) changes NOTHING', () => {
    expect(parseAnswerDepth(undefined)).toBe('quick')
    expect(parseAnswerDepth('deep')).toBe('quick')
    for (const m of ['haiku', 'sonnet', 'opus'] as const) {
      expect(modelForDepth(m, 'quick', false)).toBe(m)
      expect(modelForDepth(m, undefined, false)).toBe(m)
    }
    expect(thinkingForDepth(false, 'quick', 'sonnet')).toBe(false)
    expect(thinkingForDepth(true, 'quick', 'sonnet')).toBe(true)
  })
  it('Think lifts Haiku to Sonnet and turns on the existing thinking path', () => {
    expect(modelForDepth('haiku', 'think', false)).toBe('sonnet')
    expect(thinkingForDepth(false, 'think', 'sonnet')).toBe(true)
  })
  it('⚠️ the monthly Sonnet budget still caps it: exhausted → stays Haiku, no thinking', () => {
    expect(modelForDepth('haiku', 'think', true)).toBe('haiku')
    expect(thinkingForDepth(false, 'think', 'haiku')).toBe(false)
  })
  it('no new model: Think never produces Opus', () => {
    expect(modelForDepth('sonnet', 'think', false)).toBe('sonnet')
  })
  it('rides on a file turn too', () => {
    const r = buildAskRequest({ message: 'x', depth: 'think' }, [new Blob(['a']) as Blob & { name?: string }])
    expect((r.body as FormData).get('depth')).toBe('think')
  })
})
