// FIX-SWEEP-B (20 Dec 2026) — "Council is deliberating..." must always reach a final state.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { briefingCardState, shouldAutoGenerate } from './briefing-card-state'

const base = { loading: false, hasBriefing: false, error: null as string | null, posScore: null as number | null }

describe('briefingCardState', () => {
  it('loading only while the first reads are in flight', () => {
    expect(briefingCardState({ ...base, loading: true })).toBe('loading')
  })
  it('a briefing always wins', () => {
    expect(briefingCardState({ ...base, hasBriefing: true, posScore: 0, error: 'x' })).toBe('briefing')
  })
  it('no sales in 30 days → honest not-enough-data end state, even if the read failed', () => {
    expect(briefingCardState({ ...base, posScore: 0 })).toBe('no_data')
    expect(briefingCardState({ ...base, posScore: 0, error: 'timed out' })).toBe('no_data')
  })
  it('a failed/timed-out read is an error state, not a spinner', () => {
    expect(briefingCardState({ ...base, error: 'Loading your briefing took too long.', posScore: 40 })).toBe('error')
  })
  it('unknown data quality leaves the existing generate path', () => {
    expect(briefingCardState({ ...base })).toBe('empty')
  })
})

describe('shouldAutoGenerate', () => {
  it('only from empty, only once', () => {
    expect(shouldAutoGenerate('empty', false)).toBe(true)
    expect(shouldAutoGenerate('empty', true)).toBe(false)
    expect(shouldAutoGenerate('no_data', false)).toBe(false)
    expect(shouldAutoGenerate('error', false)).toBe(false)
  })
})

describe('AriaBriefingCard uses it', () => {
  const s = readFileSync(join(__dirname, 'AriaBriefingCard.tsx'), 'utf8')
  it('the read is bounded and its failure kept', () => {
    expect(s).toMatch(/loadJson<BriefingResponse>\(url, \{ timeoutMs:/)
    const loader = s.slice(s.indexOf('const loadBriefing = useCallback'), s.indexOf('}, [businessId])', s.indexOf('const loadBriefing = useCallback')))
    expect(loader).toContain('setLoadError(')
    expect(loader).not.toMatch(/catch \{ \/\* silent \*\/ \}/)
  })
  it('skeleton only in the loading state; auto-generation gated', () => {
    expect(s).toContain("if (cardState === 'loading') return <LoadingSkeleton />")
    expect(s).toContain('shouldAutoGenerate(cardState, autoTriggered.current)')
    expect(s).toContain('Not enough data yet for a council briefing')
  })
})
