import { describe, it, expect } from 'vitest'
import { welcomeCopy } from './ax-welcome-copy'

describe('welcomeCopy — FIX-HONESTY-1: never claim a connection that does not exist', () => {
  it('setup stage: no "Connected", no "stood out", no takings claim', () => {
    const c = welcomeCopy('setup', 'A$0.00')
    expect(c.pill).not.toMatch(/connected/i)
    expect(c.tagline).not.toMatch(/Connected to your till/)
    expect(c.tagline).not.toMatch(/Takings today/)
    expect(c.headlineEm).not.toBeNull()
    expect(c.headlineEm).not.toMatch(/stood out/)
  })
  it('trading stage keeps the measured takings line', () => {
    const c = welcomeCopy('trading', 'A$1,204.50')
    expect(c.pill).toBe('Connected')
    expect(c.tagline).toBe('Takings today A$1,204.50. Connected to your till, stock and people.')
    expect(c.headlineEm).toBeNull()
  })
  it('an older payload with no stage behaves as before', () => {
    expect(welcomeCopy(null, null).tagline).toBe('Nothing through the till yet today. Connected to your till, stock and people.')
  })
})
