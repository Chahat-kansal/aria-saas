import { describe, it, expect } from 'vitest'
import { pickShiftOpener, shiftPhase } from './shift-opener'

const H = (h: number, m = 0) => h * 60 + m
const D = '/owner/sip/decisions'
const none = { low_stock: 0, decisions: 0, takings_today: null, sales_today: null }

describe('OTHER-AI-45 P6 — Aria speaks first on the shift clock', () => {
  it('phases on the venue wall clock', () => {
    expect([shiftPhase(H(7)), shiftPhase(H(12)), shiftPhase(H(15)), shiftPhase(H(20))]).toEqual(['pre_open', 'service', 'after_rush', 'close'])
  })
  it('pre-open: stock below par leads, one tap drafts the order ($0 skill)', () => {
    expect(pickShiftOpener(H(7), { ...none, low_stock: 3 }, D)).toMatchObject({ headline: '3 items below par', action: { kind: 'ask', value: '/order' } })
  })
  it('pre-open with nothing low: today\'s regulars', () => {
    expect(pickShiftOpener(H(7), none, D)?.action).toEqual({ label: 'Show regulars', kind: 'ask', value: '/regulars' })
  })
  it('during service Aria stays quiet unless a decision is waiting', () => {
    expect(pickShiftOpener(H(12), { ...none, low_stock: 5 }, D)).toBeNull()
    expect(pickShiftOpener(H(12), { ...none, decisions: 2 }, D)?.action).toEqual({ label: 'Open decisions', kind: 'link', value: D })
  })
  it('close: today\'s takings → /close; unknown takings → nothing (never $0)', () => {
    expect(pickShiftOpener(H(20), { ...none, takings_today: 1234.5, sales_today: 87 }, D)).toMatchObject({ headline: 'Today so far: $1234.50 from 87 sales', action: { value: '/close' } })
    expect(pickShiftOpener(H(20), none, D)).toBeNull()
  })
  it('an unreadable fact is never a claim', () => {
    expect(pickShiftOpener(H(15), { low_stock: null, decisions: null, takings_today: null, sales_today: null }, D)).toBeNull()
  })
})
