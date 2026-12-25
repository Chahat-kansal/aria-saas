import { describe, it, expect } from 'vitest'
import { finishedPartOf } from './cut-json'

const FULL = JSON.stringify({ summary: 'Quiet "Tuesday", {ok}', recommendations: [{ title: 'A', evidence: ['x', 'y'] }, { title: 'B, [b]', evidence: [] }], observations: [{ title: 'C' }] })

describe('finishedPartOf', () => {
  it('cut at every possible character: always whole items, never a half-written one', () => {
    const want = JSON.parse(FULL)
    for (let n = 1; n < FULL.length; n++) {
      const got = finishedPartOf(FULL.slice(0, n)) as typeof want | null
      if (!got) continue
      if (got.summary !== undefined) expect(got.summary).toBe(want.summary)
      ;(got.recommendations ?? []).forEach((r: unknown, i: number) => expect(r).toEqual(want.recommendations[i]))
      ;(got.observations ?? []).forEach((r: unknown, i: number) => expect(r).toEqual(want.observations[i]))
    }
  })
  it('keeps the first item when the second is cut, inside a code fence too', () => {
    const cut = '```json\n' + FULL.slice(0, FULL.indexOf('B, [b]') + 3)
    expect(finishedPartOf(cut)?.recommendations).toEqual([{ title: 'A', evidence: ['x', 'y'] }])
  })
  it('leaves complete JSON and plain words alone', () => {
    expect(finishedPartOf(FULL)).toBeNull()
    expect(finishedPartOf('Sorry, I cannot do that.')).toBeNull()
  })
})
