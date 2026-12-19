import { describe, it, expect } from 'vitest'
import { storedTurnExtras } from './stored-turn-extras'

describe('PARITY-2A P1 · storedTurnExtras — the one reader both surfaces restore through', () => {
  it('returns the stored chart and up to three chips', () => {
    const m = { blocks: [{ type: 'kpi_row', items: [] }], followups: ['a', 'b', 'c', 'd'] }
    expect(storedTurnExtras(m)).toEqual({ blocks: [{ type: 'kpi_row', items: [] }], followups: ['a', 'b', 'c'] })
  })
  it('an answer stored before Phase 1 gets nothing invented', () => {
    expect(storedTurnExtras({})).toEqual({})
  })
  it('drops junk rather than handing it to a renderer', () => {
    expect(storedTurnExtras({ blocks: [null, 'x', { nope: 1 }], followups: [1, '', ' '] })).toEqual({})
  })
})
