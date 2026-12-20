// FIX-ROUND-3A Phase 4 — proves the audit N6 timezone bug ("Council hasn't run today yet" at
// 12:13 pm AEDT) against the real shape of a production row, then proves the fix.
process.env.TZ = 'UTC'
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { venueDayRange, isVenueToday } from './council-day'

// The real row the writer produced (agent_council_sessions, Sip, read 20 Dec 2026):
// session_date '2026-12-19', created_at '2026-12-19 20:00:09+00' — i.e. 7:00 am AEDT on Sun 20 Dec.
const ROW = { session_date: '2026-12-19', created_at: '2026-12-19T20:00:09.075Z' }
const MEL = 'Australia/Melbourne'

describe('THE BUG — matching session_date to the UTC date', () => {
  const oldToday = (now: Date) => now.toISOString().split('T')[0]
  it('works at 9 am AEDT (UTC date still the 19th)…', () => {
    expect(oldToday(new Date('2026-12-19T22:00:00Z'))).toBe(ROW.session_date)
  })
  it('…and loses the plan at 12:13 pm AEDT (UTC date rolled to the 20th) — the audit screenshot', () => {
    expect(oldToday(new Date('2026-12-20T01:13:00Z'))).not.toBe(ROW.session_date)
  })
})

describe('THE FIX — was the session created during the venue’s today?', () => {
  it('12:13 pm AEDT Sun 20 Dec → the 7 am run is today’s', () => {
    const r = venueDayRange(MEL, new Date('2026-12-20T01:13:00Z'))
    expect(r.venueDate).toBe('2026-12-20')
    expect(isVenueToday(ROW.created_at, r)).toBe(true)
  })
  it('11:30 pm AEDT the same day → still today’s', () => {
    expect(isVenueToday(ROW.created_at, venueDayRange(MEL, new Date('2026-12-20T12:30:00Z')))).toBe(true)
  })
  it('next morning at 6 am AEDT (before the next run) → not today’s', () => {
    expect(isVenueToday(ROW.created_at, venueDayRange(MEL, new Date('2026-12-20T19:00:00Z')))).toBe(false)
  })
  it('venue day bounds are true instants (AEDT = UTC+11)', () => {
    const r = venueDayRange(MEL, new Date('2026-12-20T01:13:00Z'))
    expect(r.startIso).toBe('2026-12-19T13:00:00.000Z')
    expect(r.endIso).toBe('2026-12-20T13:00:00.000Z')
  })
})

describe('source rail — the readers no longer key on the UTC date', () => {
  const root = join(__dirname, '..', '..', '..')
  for (const f of ['src/app/api/agents/council/route.ts', 'src/lib/aria/ask/business-context.ts']) {
    it(f, () => {
      const s = readFileSync(join(root, f), 'utf8')
      const i = s.indexOf("from('agent_council_sessions')")
      const block = s.slice(i, i + 500)
      expect(block).not.toMatch(/\.eq\('session_date'/)
      expect(block).toMatch(/\.gte\('created_at'/)
    })
  }
})
