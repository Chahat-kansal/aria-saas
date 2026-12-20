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
  // FIX-ROUND-3A P6 — CHANGED. This used to pin "an older payload with no stage behaves as before"
  // (the trading copy, "Connected to your till…"). Phone audit 2 (N13): stage is null while the
  // context is LOADING, so every owner — a setup business included — saw "Connected to your till,
  // stock and people" flash before the real copy. Unknown now claims no connection at all.
  it('an unknown stage (loading / unreadable) claims no connection', () => {
    expect(welcomeCopy(null, null).tagline).not.toMatch(/Connected/)
    expect(welcomeCopy(undefined, null).pill).not.toMatch(/Connected/)
    expect(welcomeCopy(null, 'A$12.00').tagline).toBe('Takings today A$12.00.')
  })
})
